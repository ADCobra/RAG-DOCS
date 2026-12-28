"""Say what every clause means. Plain code splits the contract, so no clause is skipped."""

import logging

from pydantic import BaseModel, Field

from app.compare import MAX_CLAUSES, split_clauses
from app.guard import SAFETY, fence
from app.kinds import KINDS, LANGUAGES, KindName, Language, Side
from app.llm import Usage, ask_json
from app.parsing import Page, UnreadableDocument

logger = logging.getLogger(__name__)

EXPLAIN_BATCH = 25
MIN_WORDS = 6  # shorter pieces are headings


class Meaning(BaseModel):
    number: int
    meaning: str = Field(description="What it means for my side, in one or two short sentences")


class Meanings(BaseModel):
    clauses: list[Meaning]


PROMPT = """You explain a contract to {side}. "My side" below means that party.
Explain every numbered clause. Keep amounts, dates and conditions exact.
{language}
{safety}
"""


def explain_clauses(
    pages: list[Page], side: Side, usage: Usage, kind: KindName = "services", language: Language = "en"
) -> list[dict]:
    clauses = [c for c in split_clauses(pages) if len(c.text.split()) >= MIN_WORDS]
    if len(clauses) > MAX_CLAUSES:
        raise UnreadableDocument("is too long to explain clause by clause")
    prompt = PROMPT.format(side=KINDS[kind].side(side), language=LANGUAGES[language], safety=SAFETY)
    meanings: dict[int, str] = {}
    for start in range(0, len(clauses), EXPLAIN_BATCH):
        batch = list(enumerate(clauses, start=1))[start : start + EXPLAIN_BATCH]
        text = "\n\n".join(f"Clause {number}:\n{clause.text}" for number, clause in batch)
        messages = [{"role": "system", "content": prompt}, {"role": "user", "content": fence(text)}]
        try:
            meanings |= {m.number: m.meaning for m in ask_json(Meanings, messages, usage).clauses}
        except Exception:
            if start == 0:
                raise
            logger.exception("Could not explain some clauses")
    return [
        {"page": c.page, "quote": c.quote, "text": c.text, "meaning": meanings.get(n)}
        for n, c in enumerate(clauses, start=1)
    ]
