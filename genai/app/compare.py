"""Compare two versions of a contract.

Plain code finds the differences, so none can be missed or made up. The model
only explains what each one means.
"""

import logging
import re
from collections import Counter
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Literal

from pydantic import BaseModel, Field

from app.guard import SAFETY, fence
from app.kinds import KINDS, LANGUAGES, KindName, Language, Risk, Side
from app.llm import Usage, ask_json
from app.parsing import Page, UnreadableDocument

logger = logging.getLogger(__name__)

MAX_CLAUSES = 400
HEADING_WORDS = 10
SIMILAR = 0.5  # below this, two clauses count as one removed and one added
SIMILAR_SAME_NUMBER = 0.25  # a rewritten clause usually keeps its number
EXPLAIN_BATCH = 15

# After clause 99, only one digit may follow the point, because 120.50 is more likely an amount.
NUMBERED = re.compile(
    r"^\s*(?:(?:section|article|clause|schedule|annex)\s+\w+\b"
    r"|\d{1,2}(?:\.\d{1,2})+\.?\s+\S|\d{3}\.\d\.?\s+\S|\d{1,3}\.\s+[A-Z])",
    re.IGNORECASE,
)
HEADING = re.compile(
    r"^\s*(?:\d{1,2}\.?\s+\S|\d{3}\.\s+\S|(?:section|article|schedule|annex|appendix|exhibit|part)\s+\w+\b)",
    re.IGNORECASE,
)
PAGE_NUMBER = re.compile(r"^\s*(?:page\s+)?\d+(?:\s*(?:of|/)\s*\d+)?\s*$", re.IGNORECASE)


@dataclass
class ClauseText:
    text: str
    page: int | None
    quote: str  # the part on its first page, which the viewer can highlight


def _lines(pages: list[Page]) -> list[tuple[int | None, str]]:
    """Every line with its page, minus page numbers and running headers."""
    seen = Counter(line for page in pages for line in {raw.strip() for raw in page.text.splitlines()} if line)
    repeated = {line for line, count in seen.items() if len(pages) >= 3 and count == len(pages)}
    return [
        (page.number, line)
        for page in pages
        for line in page.text.splitlines()
        if line.strip() not in repeated and not PAGE_NUMBER.match(line)
    ]


def split_clauses(pages: list[Page]) -> list[ClauseText]:
    lines = _lines(pages)
    numbered = sum(bool(NUMBERED.match(line)) for _, line in lines) >= 3
    groups: list[list[tuple[int | None, str]]] = [[]]
    ended = False
    for page, line in lines:
        # Contracts without numbering are split at blank lines or finished sentences.
        starts = bool(NUMBERED.match(line)) if numbered else (ended or not line.strip())
        if starts and groups[-1]:
            groups.append([])
        if line.strip():
            groups[-1].append((page, line.strip()))
            ended = line.rstrip().endswith((".", ";", ":"))
    return [
        ClauseText(
            text=" ".join(line for _, line in group),
            page=group[0][0],
            quote="\n".join(line for page, line in group if page == group[0][0]),
        )
        for group in groups
        if group
    ]


def is_heading(clause: ClauseText) -> bool:
    short = len(clause.text.split()) <= HEADING_WORDS and not clause.text.endswith(".")
    return short and bool(HEADING.match(clause.text))


def headings(clauses: list[ClauseText]) -> list[str | None]:
    """The heading that each clause comes under, such as "7. Liability"."""
    current, found = None, []
    for clause in clauses:
        if is_heading(clause):
            current = clause.text
        found.append(current)
    return found


def _words(clause: ClauseText) -> list[str]:
    """The clause without its number, so renumbering alone is not a change."""
    return re.sub(r"^\s*\d+(?:\.\d+)*\.?\s+", "", clause.text).split()


def _number(clause: ClauseText) -> str | None:
    match = re.match(r"\s*(\d+(?:\.\d+)*)", clause.text)
    return match[1] if match else None


def _pair(old: list[ClauseText], new: list[ClauseText]) -> list[tuple[int | None, int | None]]:
    old_words, new_words = [_words(c) for c in old], [_words(c) for c in new]
    pairs, free_old, free_new = [], set(range(len(old))), set(range(len(new)))

    def match(i: int, j: int) -> None:
        pairs.append((i, j))
        free_old.discard(i)
        free_new.discard(j)

    # Equal clauses in the same order go first, so that deleting one copy of a
    # repeated sentence doesn't look like the other copy moved.
    old_keys, new_keys = [tuple(w) for w in old_words], [tuple(w) for w in new_words]
    for i, j, size in SequenceMatcher(None, old_keys, new_keys, autojunk=False).get_matching_blocks():
        for step in range(size):
            match(i + step, j + step)
    elsewhere: dict[tuple, list[int]] = {}
    for j in sorted(free_new):
        elsewhere.setdefault(new_keys[j], []).append(j)
    for i in sorted(free_old):
        if places := elsewhere.get(old_keys[i]):
            match(i, places.pop(0))

    scored = []
    for i in free_old:
        for j in free_new:
            matcher = SequenceMatcher(None, old_words[i], new_words[j], autojunk=False)
            same_number = _number(old[i]) is not None and _number(old[i]) == _number(new[j])
            needed = SIMILAR_SAME_NUMBER if same_number else SIMILAR
            if matcher.quick_ratio() >= needed and (ratio := matcher.ratio()) >= needed:
                scored.append((-ratio, abs(i - j), i, j))
    for _, _, i, j in sorted(scored):
        if i in free_old and j in free_new:
            match(i, j)

    pairs += [(i, None) for i in free_old] + [(None, j) for j in free_new]
    # In the order of the new version, with removed clauses where they used to be.
    return sorted(pairs, key=lambda p: (p[1] if p[1] is not None else p[0], p[1] is None))


def _moved(pairs: list[tuple[int | None, int | None]], new: list[ClauseText]) -> set[int]:
    """Which matched clauses changed place, by their position in the new version.

    The most text that is still in its old order counts as having stayed, and
    whatever is left moved around it. Adding a clause or renumbering moves nothing.
    """
    matched = sorted((j, i) for i, j in pairs if i is not None and j is not None)
    totals: list[int] = []
    before: list[int | None] = []
    for n, (j, i) in enumerate(matched):
        total, source = max(((totals[m], m) for m in range(n) if matched[m][1] < i), default=(0, None))
        totals.append(total + len(new[j].text.split()))
        before.append(source)
    stayed = set()
    n = max(range(len(totals)), key=totals.__getitem__, default=None)
    while n is not None:
        stayed.add(matched[n][0])
        n = before[n]
    return {j for j, _ in matched} - stayed


def word_diff(old: list[str], new: list[str]) -> list[dict]:
    parts = []
    for op, a, b, c, d in SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if op == "equal":
            parts.append({"op": "same", "text": " ".join(old[a:b])})
            continue
        if b > a:
            parts.append({"op": "removed", "text": " ".join(old[a:b])})
        if d > c:
            parts.append({"op": "added", "text": " ".join(new[c:d])})
    return parts


def _blocks(moves: list[tuple[int, int]], new: list[ClauseText]) -> list[list[tuple[int, int]]]:
    """Clauses that moved together, which count as one change."""
    blocks: list[list[tuple[int, int]]] = []
    for i, j in moves:
        if blocks and blocks[-1][-1] == (i - 1, j - 1):
            blocks[-1].append((i, j))
        else:
            blocks.append([(i, j)])
    # A heading alone says nothing that could matter in a new place.
    return [block for block in blocks if not all(is_heading(new[j]) for _, j in block)]


def find_changes(old_pages: list[Page], new_pages: list[Page]) -> tuple[list[dict], int]:
    """The changes, and how many clauses stayed the same."""
    old, new = split_clauses(old_pages), split_clauses(new_pages)
    if max(len(old), len(new)) > MAX_CLAUSES:
        raise UnreadableDocument("is too long to compare")

    old_words, new_words = [_words(c) for c in old], [_words(c) for c in new]
    old_headings, new_headings = headings(old), headings(new)
    pairs = _pair(old, new)
    moved = _moved(pairs, new)
    same = [(i, j) for i, j in pairs if None not in (i, j) and old_words[i] == new_words[j]]
    blocks = {block[0]: block for block in _blocks([pair for pair in same if pair[1] in moved], new)}

    def place(clauses: list[ClauseText], section: str | None) -> dict:
        """Where a change is, with the part on its first page as the quote."""
        page = clauses[0].page
        quote = "\n".join(clause.quote for clause in clauses if clause.page == page)
        return {"page": page, "quote": quote, "section": section}

    changes = []
    for i, j in pairs:
        if block := blocks.get((i, j)):
            text = " ".join(word for _, k in block for word in new_words[k])
            change = {
                "kind": "moved",
                "old": place([old[k] for k, _ in block], old_headings[i]),
                "new": place([new[k] for _, k in block], new_headings[j]),
                "words": [{"op": "same", "text": text}],
                "clauses": sum(not is_heading(new[k]) for _, k in block),
            }
        elif (i, j) in same:
            continue
        else:
            change = {
                "kind": "added" if i is None else "removed" if j is None else "changed",
                "old": None if i is None else place([old[i]], old_headings[i]),
                "new": None if j is None else place([new[j]], new_headings[j]),
                "words": word_diff([] if i is None else old_words[i], [] if j is None else new_words[j]),
            }
            if change["kind"] == "changed" and j in moved:
                change["moved"] = True
        changes.append({"id": len(changes) + 1, **change})
    return changes, len(same) - sum(len(block) for block in blocks.values())


class Explanation(BaseModel):
    id: int
    title: str = Field(description="What changed, in at most 10 plain words")
    effect: Literal["better", "worse", "neutral"] = Field(description="The effect on my side")
    risk: Risk = Field(description="How much the new wording matters to my side")
    why: str = Field(description="What it means in practice, in one or two plain sentences")


class Explanations(BaseModel):
    changes: list[Explanation]


PROMPT = """You compare two versions of a contract for {side}. "My side" below means that party.
Explain every numbered change. [-text-] was removed and [+text+] was added.
A moved clause sits in a new place. Say whether that changes what it applies to, or makes it easier to overlook.
{language}
{safety}
"""

MARKS = {"same": "{}", "removed": "[-{}-]", "added": "[+{}+]"}


def _describe(change: dict) -> str:
    if change["kind"] != "moved" and not change.get("moved"):
        return change["kind"]
    start, end = (change[side]["section"] or "another place" for side in ("old", "new"))
    words = "same words, moved" if change["kind"] == "moved" else "changed and moved"
    return f'{words} from "{start}" to "{end}"'


def explain(
    changes: list[dict], side: Side, usage: Usage, kind: KindName = "services", language: Language = "en"
) -> None:
    """Add a title, effect, risk and reason to each change, in place."""
    prompt = PROMPT.format(side=KINDS[kind].side(side), language=LANGUAGES[language], safety=SAFETY)
    for start in range(0, len(changes), EXPLAIN_BATCH):
        batch = changes[start : start + EXPLAIN_BATCH]
        text = "\n\n".join(
            f"Change {c['id']} ({_describe(c)}):\n"
            + " ".join(MARKS[w["op"]].format(w["text"]) for w in c["words"])
            for c in batch
        )
        messages = [
            {"role": "system", "content": prompt},
            {"role": "user", "content": fence(text)},
        ]
        try:
            notes = {note.id: note for note in ask_json(Explanations, messages, usage).changes}
        except Exception:
            # The differences are still right without the commentary.
            logger.exception("Could not explain changes")
            notes = {}
        for change in batch:
            if note := notes.get(change["id"]):
                change |= note.model_dump(exclude={"id"})


def compare(
    old_pages: list[Page],
    new_pages: list[Page],
    side: Side,
    usage: Usage,
    kind: KindName = "services",
    language: Language = "en",
) -> dict:
    changes, unchanged = find_changes(old_pages, new_pages)
    explain(changes, side, usage, kind, language)
    return {"changes": changes, "unchanged": unchanged}
