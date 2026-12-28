"""Find risks that only appear when clauses in different places are read together.

A long contract is reviewed in parts, so no request sees both the fee on page 2
and the rule on page 40 that charges it for every site. This makes one more
request that looks across the whole contract. When the contract is too long for
that, plain code picks the clauses that others can depend on: amounts, dates,
definitions, limits, exceptions and cross-references. A risk only counts when it
quotes at least two different clauses that are really there.
"""

import re
from typing import Literal

from pydantic import BaseModel, Field

from app.compare import ClauseText, headings, is_heading, split_clauses
from app.guard import SAFETY, fence
from app.kinds import KINDS, LANGUAGES, KindName, Language, Side
from app.llm import Usage, ask_json
from app.parsing import Page
from app.quotes import compact, locate

LIMIT = 40_000  # characters in the request, about 15 pages
LONG_CLAUSE = 1_500
MOST = 10


class DraftLink(BaseModel):
    risk: Literal["high", "medium"]
    title: str = Field(description="What the clauses do together, in at most 12 plain words")
    quotes: list[str] = Field(
        description="The key sentence of each clause involved, two or three of them, copied word for word"
    )
    why: str = Field(
        description="What one clause does to the other, and what that means for my side, in two or three plain sentences"
    )
    suggestion: str = Field(description="What to ask for, in one sentence")
    wording: str = Field(default="", description="A fairer clause that solves it, ready to paste in")


class DraftLinks(BaseModel):
    links: list[DraftLink]


PROMPT = """You review contracts for {side}. "My side" below means that party.
Every clause has already been checked on its own. Now find the risks that only appear when two or three clauses are read together. For example:
- a fee, a limit or a deadline that a clause somewhere else makes bigger, shorter or endless
- a right that another clause takes away, or makes too costly to use
- a definition that changes what a promise is worth
- clauses that contradict each other, so nobody can tell which one counts

Leave out anything that is already clear from one of the clauses alone, and clauses that are fair together.
An empty list is a good answer when nothing combines badly.
Quote one key sentence from each clause, exactly. A quote that is not word for word in the contract will be thrown away.
Only use numbers that are in the contract.
{language}
{safety}
"""

# What makes a clause worth reading next to others: (weight, patterns).
SIGNALS = [
    # Money
    (3, [r"[£$€₹]\s?\d", r"\b\d[\d,.]*\s*(pounds?|dollars?|euros?|rupees?|lakhs?|crores?|usd|gbp|eur|inr)\b"]),
    # Definitions
    (3, [r"[\"\u201c][^\"\u201d]{2,60}[\"\u201d]\s*(\)|means\b|includes?\b|has the meaning|refers to)"]),
    (2, [r"\d\s*(%|per ?cent\b)"]),
    # Words that change what another clause does
    (2, [r"\b(notwithstanding|subject to|except|unless|despite|regardless|whether or not|for any reason)\b",
         r"\b(prevails?|precedence|instead of|in place of|deemed|treated as|counts? as|sole discretion)\b",
         r"\b(separately|for each|remainder|rest of|remaining|only (if|when|once|while)|do(es)? not (apply|count))\b"]),
    (1, [r"\b(at any time|without (notice|limit|consent)|no limit|excluded|exclusions?|waives?|forfeits?)\b",
         r"\b(acknowledges?|takes? effect|in advance|not refundable|binding|final)\b"]),
    # Time limits and references to other clauses
    (1, [r"\b\d+\s*(\([^)]*\)\s*)?(working |business |calendar )?(hours?|days?|weeks?|months?|years?)\b"]),
    (1, [r"\b(clauses?|sections?|articles?|schedules?|annex|appendix|exhibits?|paragraphs?) \(?[\dA-Z]"]),
    # The subjects that contracts argue about
    (1, [r"\b(terminat\w*|end(s|ed)? this|renew\w*|liab\w*|indemnif\w*|penalt\w*|interest|notices?|exclusiv\w*)\b",
         r"\b(charg\w*|fees?|rent|salary|deposit|refund\w*|transfer\w*|assign\w*)\b"]),
]  # fmt: skip
SIGNALS = [(weight, re.compile("|".join(patterns), re.IGNORECASE)) for weight, patterns in SIGNALS]
REFERENCE = re.compile(r"\b(?:clause|section|article|paragraph)s? (\d+(?:\.\d+)*)", re.IGNORECASE)
NUMBER = re.compile(r"\s*(\d+(?:\.\d+)*)")


def _split_long(clause: ClauseText) -> list[ClauseText]:
    """A very long clause in pieces of whole sentences, so that all of it doesn't have to go in."""
    if len(clause.text) <= LONG_CLAUSE:
        return [clause]
    pieces = [""]
    for sentence in re.split(r"(?<=[.;:])\s+", clause.text):
        if pieces[-1] and len(pieces[-1]) + len(sentence) > LONG_CLAUSE:
            pieces.append("")
        pieces[-1] = f"{pieces[-1]} {sentence}".strip()
    return [ClauseText(piece, clause.page, clause.quote) for piece in pieces]


def key_clauses(pages: list[Page], findings: list[dict], limit: int = LIMIT) -> str:
    """The clauses that others can depend on, in order, with their page and heading."""
    whole = split_clauses(pages)
    clauses = [
        (piece, heading)
        for clause, heading in zip(whole, headings(whole), strict=True)
        for piece in _split_long(clause)
    ]
    cited = [(compact(f["quote"]), 2 if f["risk"] == "low" else 4) for f in findings]
    referenced = {number for clause in whole for number in REFERENCE.findall(clause.text)}

    ranked, seen = [], set()
    for position, (clause, _) in enumerate(clauses):
        text = compact(clause.text)
        if text in seen or is_heading(clause):
            continue
        seen.add(text)
        score = sum(weight for weight, signal in SIGNALS if signal.search(clause.text))
        score += max((weight for quote, weight in cited if quote in text), default=0)
        if (number := NUMBER.match(clause.text)) and number[1] in referenced:
            score += 1
        # Among equals the shorter clause wins, so no part of the contract is favoured.
        ranked.append((-score, len(clause.text), position))

    chosen, shown, room = set(), set(), limit
    for _, length, position in sorted(ranked):
        clause, heading = clauses[position]
        labels = {clause.page, heading} - shown  # each page and heading is written once
        cost = length + 1 + sum(len(str(label)) + 12 for label in labels)
        if cost <= room:
            chosen.add(position)
            shown |= labels
            room -= cost

    lines, page, under = [], object(), None
    for position in sorted(chosen):
        clause, heading = clauses[position]
        if clause.page != page:
            page = clause.page
            lines.append(f"<<page {page}>>" if page else "")
        if heading and heading != under:
            lines.append(f"[{heading}]")
        under = heading
        lines.append(clause.text)
    return "\n".join(lines).strip()


def _whole(pages: list[Page]) -> str:
    return "\n".join(f"<<page {p.number}>>\n{p.text}" if p.number else p.text for p in pages)


def find_links(
    pages: list[Page],
    findings: list[dict],
    side: Side,
    usage: Usage,
    kind: KindName = "services",
    language: Language = "en",
) -> tuple[list[dict], int]:
    """Risks that need more than one clause, and how many were dropped because a quote wasn't real."""
    text = _whole(pages)
    if len(text) > LIMIT:
        text = key_clauses(pages, findings)
    known = "\n".join(f"- {f['title']}" for f in findings if f["risk"] != "low")
    prompt = PROMPT.format(side=KINDS[kind].side(side), language=LANGUAGES[language], safety=SAFETY)
    messages = [
        {"role": "system", "content": prompt},
        # The titles come from the contract too, so they stay inside the fence.
        {"role": "user", "content": fence(f"Already reported:\n{known or '- nothing'}\n\nContract:\n{text}")},
    ]
    clauses = [compact(clause.text) for clause in split_clauses(pages)]

    def clause_of(quote: str):
        """Which clause a quote is in. A quote across two clauses counts as its own."""
        wanted = compact(quote)
        return next((n for n, clause in enumerate(clauses) if wanted in clause), wanted)

    links, rejected = [], 0
    for draft in ask_json(DraftLinks, messages, usage).links[:MOST]:
        places = {}
        for quote in draft.quotes:
            if found := locate(quote, pages):
                places.setdefault(clause_of(found[1]), {"page": found[0], "quote": found[1]})
        if len(places) < 2:
            rejected += 1
            continue
        first, *others = sorted(places.values(), key=lambda place: place["page"] or 0)
        links.append(
            {
                **draft.model_dump(exclude={"quotes"}),
                "clause": "linked",
                "label": "Read together",
                **first,
                "also": others,
            }
        )
    return links, rejected
