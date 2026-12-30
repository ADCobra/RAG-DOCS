"""Review one contract against the checklist for its kind."""

import logging
import re
from collections.abc import Callable
from threading import Lock

from pydantic import BaseModel, Field

from app.guard import SAFETY, fence
from app.kinds import CHECKLIST, KINDS, LANGUAGES, SIGNS, Clause, KindName, Language, Risk, Side
from app.linked import find_links
from app.llm import Saved, Usage, ask_all
from app.parsing import Page, UnreadableDocument
from app.quotes import locate_all

logger = logging.getLogger(__name__)


class DraftFinding(BaseModel):
    clause: Clause
    risk: Risk
    title: str = Field(description="What the clause does, in at most 10 plain words")
    quote: str = Field(description="The key sentence, copied word for word from one page, at most 60 words")
    why: str = Field(description="What it means for my side, in one or two plain sentences")
    suggestion: str = Field(description="What to ask for, in one sentence. Empty when the risk is low")
    wording: str = Field(
        default="",
        description="A fairer clause to use instead of the quote, ready to paste into the contract. "
        "Empty when the risk is low",
    )


class DraftReview(BaseModel):
    findings: list[DraftFinding]


PROMPT = """You review contracts for {side}. "My side" below means that party.
Go through the contract text and report every clause that falls under this checklist:
{checklist}

Rate the risk to my side:
- high: unusual and one-sided, or could cost my side a lot
- medium: worth negotiating
- low: fair and common. Report these too, so that I can see they were checked

Report separate problems separately, even when they fall under the same checklist entry.
Quote exactly. A quote that is not word for word in the contract will be thrown away.
Suggested wording must be realistic: something the other side could accept.
{language}
{safety}
"""

BATCH = 40_000  # characters per request, about 15 pages
LONGEST = 400_000


def batches(pages: list[Page]) -> list[str]:
    """Labelled page text, grouped so that each request stays a manageable size."""
    pieces = [
        f"<<page {page.number}>>\n{page.text[start : start + BATCH]}"
        if page.number
        else page.text[start : start + BATCH]
        for page in pages
        for start in range(0, max(len(page.text), 1), BATCH)
    ]
    groups = [""]
    for piece in pieces:
        if groups[-1] and len(groups[-1]) + len(piece) > BATCH:
            groups.append("")
        groups[-1] += piece + "\n"
    return groups


class Progress:
    """Counts the finished requests of a review. The rules are checked in a thread of their own, hence the lock."""

    def __init__(self, tell: Callable[[int, int, int], None] = lambda done, total, found: None):
        self.tell, self.done, self.total, self.found, self.lock = tell, 0, 0, 0, Lock()

    def expect(self, requests: int) -> None:
        with self.lock:
            self.total += requests
            self.tell(self.done, self.total, self.found)

    def finished(self, found: int = 0) -> None:
        with self.lock:
            self.done += 1
            self.found += found
            self.tell(self.done, self.total, self.found)


def check_length(pages: list[Page]) -> None:
    if sum(len(page.text) for page in pages) > LONGEST:
        raise UnreadableDocument("is too long to review (the limit is about 150 pages)")


def _speaks_of(clause: Clause, pages: list[Page]) -> bool:
    """Whether the contract uses the words of a clause, even though the AI reported nothing about it."""
    sign = SIGNS.get(clause)
    return bool(sign) and any(re.search(sign, page.text, re.IGNORECASE) for page in pages)


def review(
    pages: list[Page],
    side: Side,
    usage: Usage,
    kind: KindName = "services",
    language: Language = "en",
    read_together: bool = True,
    progress: Progress | None = None,
    saved: Saved | None = None,
) -> dict:
    """Check every clause, part by part, and then how the clauses affect each other."""
    check_length(pages)
    chosen = KINDS[kind]
    checklist = "\n".join(f"- {key}: {CHECKLIST[key][1]}" for key in chosen.checks)
    prompt = PROMPT.format(
        side=chosen.side(side), checklist=checklist, language=LANGUAGES[language], safety=SAFETY
    )
    system = {"role": "system", "content": prompt}
    parts = [[system, {"role": "user", "content": fence(text)}] for text in batches(pages)]
    progress = progress or Progress()
    progress.expect(len(parts) + read_together)
    findings, mentioned, rejected = [], set(), 0
    for draft in ask_all(
        DraftReview, parts, usage, lambda reply: progress.finished(len(reply.findings)), saved
    ):
        for finding in draft.findings:
            # The AI saw something about this, so it can't be called missing, even if the quote is wrong.
            mentioned.add(finding.clause)
            places = locate_all(finding.quote, pages)
            if not places:
                rejected += 1
                logger.warning("Dropped a finding whose quote is not in the document: %r", finding.quote)
                continue
            first, *others = [{"page": page, "quote": exact} for page, exact in places]
            findings.append(
                {
                    **finding.model_dump(),
                    "label": CHECKLIST[finding.clause][0],
                    **first,
                    **({"also": others} if others else {}),
                }
            )
    if read_together:
        try:
            links, dropped = find_links(pages, findings, side, usage, kind, language)
            findings += links
            rejected += dropped
        except Exception:
            # The clause-by-clause review is still worth having. The user is told what is missing.
            logger.exception("Could not read the clauses together")
            read_together = False
        progress.finished()
    order = {"high": 0, "medium": 1, "low": 2}
    findings.sort(key=lambda f: (order[f["risk"]], f["page"] or 0))
    missing = [
        {"label": CHECKLIST[key][0], "why": chosen.expected.get(key)}
        for key in chosen.checks
        if key not in mentioned and not _speaks_of(key, pages)
    ]
    missing.sort(key=lambda entry: entry["why"] is None)
    return {
        "kind": kind,
        "findings": findings,
        "missing": missing,
        "rejected": rejected,
        "read_together": read_together,
    }
