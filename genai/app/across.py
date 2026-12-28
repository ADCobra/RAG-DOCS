"""Answer one question for each of the user's contracts, as rows of a table."""

import logging
from concurrent.futures import ThreadPoolExecutor

from pydantic import BaseModel, Field

from app import records
from app.guard import SAFETY, fence
from app.llm import Usage, ask_json
from app.parsing import Page
from app.quotes import locate
from app.retrieval import fuse, search

logger = logging.getLogger(__name__)

PASSAGES = 5
CANDIDATES = 15


class DraftRow(BaseModel):
    found: bool = Field(description="True only if the passages answer the question for this contract")
    answer: str = Field(
        description="At most 20 words, starting with Yes or No if that fits. Empty if not found"
    )
    quote: str = Field(description="The sentence that proves it, copied word for word. Empty if not found")


PROMPT = f"""Answer a question about one contract, using only the passages from it.
If they don't answer it, say so with found = false. Never guess.
{SAFETY}
"""


def _ask_one(question: str, document_id: str) -> tuple[dict, Usage]:
    usage = Usage()
    empty = {"document_id": document_id, "status": "not_found", "answer": "", "page": None, "quote": ""}
    try:
        usage.mask = records.mask_of("document_id", document_id)
        passages = search("document_id", document_id, question, CANDIDATES)
        order = fuse(question, [p["page_content"] for p in passages])[:PASSAGES]
        # Kept as pages, so that a quote can be traced back to where it came from.
        pages = [
            Page(passages[i]["page_content"], int(passages[i]["page"]) if "page" in passages[i] else None)
            for i in order
        ]
        if not pages:
            return empty, usage
        messages = [
            {"role": "system", "content": PROMPT},
            {
                "role": "user",
                "content": f"{fence('\n\n'.join(p.text for p in pages))}\n\nQuestion: {question}",
            },
        ]
        row = ask_json(DraftRow, messages, usage)
        found = locate(row.quote, pages) if row.found else None
        if not found:
            return empty, usage
        return empty | {"status": "found", "answer": row.answer, "page": found[0], "quote": found[1]}, usage
    except Exception:
        logger.exception("Could not search document %s", document_id)
        return empty | {"status": "failed"}, usage


def ask_across(question: str, document_ids: list[str], usage: Usage) -> list[dict]:
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(lambda document_id: _ask_one(question, document_id), document_ids))
    for _, spent in results:
        usage.merge(spent)
    return [row for row, _ in results]
