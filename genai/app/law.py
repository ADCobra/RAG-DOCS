"""Check a contract against Indian law.

The AI may only rely on the sections in law.json, which samples/law.py copies
word for word from the government's India Code. It has to quote both the clause
and the words of the section that decide it, and plain code checks that each
quote is really there. So it can misjudge how a section applies, but it can't
make up a law.
"""

import json
import logging
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from app.guard import SAFETY, fence
from app.kinds import KINDS, LANGUAGES, KindName, Language, Side
from app.llm import Usage, ask_all
from app.parsing import Page
from app.quotes import locate
from app.review import batches, check_length

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Section:
    act: str
    section: str
    title: str
    text: str
    note: str
    kinds: tuple[str, ...]
    url: str
    since: str | None = None  # year and month, when it only applies from then on


@lru_cache
def library() -> tuple[str, dict[str, Section]]:
    """The day the texts were copied, and the sections by name."""
    data = json.loads((Path(__file__).parent / "law.json").read_text())
    sections = {
        name: Section(**{k: v for k, v in entry.items() if k != "from"}, since=entry.get("from"))
        for name, entry in data["sections"].items()
    }
    return data["checked_on"], sections


class DraftPoint(BaseModel):
    section: str = Field(description="The name in front of the section you rely on, such as contract-27")
    quote: str = Field(description="The key sentence of the clause, copied word for word from the contract")
    law_quote: str = Field(description="The words of the section that decide it, copied word for word")
    effect: Literal["conflicts", "limits", "follows"] = Field(
        description="conflicts: the section makes the clause void or forbids it. limits: the clause only holds "
        "in part, or only if something else is done. follows: the clause does what the section asks for"
    )
    title: str = Field(description="What the clause does, in at most 10 plain words")
    why: str = Field(
        description="What the section means for this clause and my side, in one to three plain sentences"
    )


class DraftPoints(BaseModel):
    points: list[DraftPoint]


PROMPT = """You compare a contract with Indian law, for {side}. "My side" below means that party.
Use only the sections below. Never rely on a law, a rule or a court decision that is not in them.
Report a clause only when one of these sections really decides something about it. Most clauses are not touched by any of them, and an empty list is a good answer.
Read the notes: they say how courts read a section and whom it protects. If it depends on a fact that the contract doesn't show, say so.
Do not call a clause void when the section only limits it.
Quote exactly, both times. A quote that is not word for word in its source will be thrown away.
{language}
{safety}

Sections:
{sections}
"""

# "This agreement is governed by the laws of England and Wales."
GOVERNED = re.compile(
    r"\bgovern(?:ed|ing)\b.{0,120}?\blaws?\s+(?:of|in(?:\s+force\s+in)?)\s+(?:the\s+)?"
    r"((?:[A-Z][\w.&'\u2019-]*)(?:,?\s+(?:(?:and|of)\s+(?:the\s+)?)?[A-Z][\w.&'\u2019-]*){0,5})",
    re.DOTALL,
)
INDIAN = re.compile(r"\bindian?\b", re.IGNORECASE)


def foreign_law(pages: list[Page]) -> dict | None:
    """The clause that chooses another country's law, if there is one."""
    for page in pages:
        for match in GOVERNED.finditer(page.text):
            sentence = page.text[max(match.start() - 100, 0) : match.end() + 100]
            if not INDIAN.search(sentence):
                quote = " ".join(match[0].split())
                return {"law": " ".join(match[1].split()).rstrip(".,"), "page": page.number, "quote": quote}
    return None


def check_law(
    pages: list[Page], side: Side, usage: Usage, kind: KindName = "services", language: Language = "en"
) -> dict:
    check_length(pages)
    checked_on, every = library()
    sections = {name: section for name, section in every.items() if kind in section.kinds}
    listed = "\n\n".join(
        f"[{name}] {s.act}, section {s.section}: {s.title}\n{s.text}\nNote: {s.note or 'none'}"
        for name, s in sections.items()
    )
    prompt = PROMPT.format(
        side=KINDS[kind].side(side), language=LANGUAGES[language], safety=SAFETY, sections=listed
    )
    parts = [
        [{"role": "system", "content": prompt}, {"role": "user", "content": fence(text)}]
        for text in batches(pages)
    ]
    points, seen, rejected = [], set(), 0
    for draft in (point for reply in ask_all(DraftPoints, parts, usage) for point in reply.points):
        section = sections.get(draft.section.strip("[] "))
        found = locate(draft.quote, pages)
        proof = section and locate(draft.law_quote, [Page(section.text)])
        if not found or not proof:
            rejected += 1
            logger.warning("Dropped a point of law. Section: %r. Clause: %r", draft.section, draft.quote)
            continue
        page, quote = found
        if (section.url, quote) in seen:
            continue
        seen.add((section.url, quote))
        points.append(
            {
                "effect": draft.effect,
                "title": draft.title,
                "why": draft.why,
                "page": page,
                "quote": quote,
                "act": section.act,
                "section": section.section,
                "heading": section.title,
                "law_quote": proof[1],
                "note": section.note,
                "url": section.url,
                "since": section.since,
            }
        )
    order = {"conflicts": 0, "limits": 1, "follows": 2}
    points.sort(key=lambda point: (order[point["effect"]], point["page"] or 0))
    return {
        "kind": kind,
        "points": points,
        "sections": [f"{s.act}, section {s.section}" for s in sections.values()],
        "rejected": rejected,
        "checked_on": checked_on,
        "foreign_law": foreign_law(pages),
    }
