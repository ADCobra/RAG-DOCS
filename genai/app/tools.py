"""What the AI can do while it answers a question, and how each request is carried out.

The AI only fills in the arguments below. Which contracts are searched is decided
here, from the chat that the backend has already checked, so nothing in a
question or a document can make a tool look into someone else's files.
"""

import logging
from collections.abc import Callable
from datetime import date

from pydantic import BaseModel, Field, ValidationError

from app import records
from app.dates import show
from app.retrieval import retrieve

logger = logging.getLogger(__name__)

MOST_CLAUSES = 6


class search_contract(BaseModel):
    """Search the contract by meaning. The right tool for most questions."""

    query: str = Field(
        min_length=1,
        max_length=500,
        description="A self-contained search. Replace words like 'it' with what they refer to in the conversation",
    )


class find_exact_words(BaseModel):
    """Find the clauses that contain certain words, such as a name, an amount or a defined term."""

    words: str = Field(
        min_length=1, max_length=200, description="One to four words that the clause must contain"
    )


class read_clause(BaseModel):
    """Read a clause by its number, for example when another clause refers to it."""

    number: str = Field(pattern=r"^\d{1,3}(\.\d{1,3})*\.?$", description="Such as 7 or 7.2")


class list_deadlines(BaseModel):
    """List the contract's dates: start, end, renewals, notice deadlines and payments. The date sums are
    already done, so use this for every question about when something is due or ends."""


def _from_clauses(clauses: list[dict]) -> list[dict]:
    """In the form that search results have."""
    return [
        {
            "document_id": clause["document_id"],
            "file_name": clause["file_name"],
            "page_content": clause["text"],
            **({"page": clause["page"]} if clause["page"] else {}),
        }
        for clause in clauses
    ]


def _deadlines(chat_id: str) -> list[dict]:
    passages = []
    for event in records.chat_deadlines(chat_id, date.today()):
        note = f"{event['title']}: {show(date.fromisoformat(event['date']))}"
        if event["every_months"]:
            note += f", then every {event['every_months']} months"
        if event["next"] and event["next"] != event["date"]:
            note += f", next on {show(date.fromisoformat(event['next']))}"
        if not event["next"]:
            note += " (already past)"
        if event["working"]:
            note += f". Worked out as {event['working']}"
        passages.append(
            {
                "document_id": event["document_id"],
                "file_name": event["file_name"],
                "page_content": event["quote"] or note,
                "note": note,
                **({"page": event["page"]} if event["page"] else {}),
            }
        )
    return passages


# For each tool: its arguments, the kind of step the page shows, and the work.
TOOLS: dict[str, tuple[type[BaseModel], str, Callable[[str, BaseModel], list[dict]]]] = {
    "search_contract": (search_contract, "search", lambda chat, a: retrieve(chat, a.query)),
    "find_exact_words": (
        find_exact_words,
        "words",
        lambda chat, a: _from_clauses(records.find_clauses("chat_id", chat, a.words, MOST_CLAUSES)),
    ),
    "read_clause": (
        read_clause,
        "clause",
        lambda chat, a: _from_clauses(records.read_clauses("chat_id", chat, [a.number], limit=MOST_CLAUSES)),
    ),
    "list_deadlines": (list_deadlines, "dates", lambda chat, a: _deadlines(chat)),
}
SCHEMAS = [schema for schema, _, _ in TOOLS.values()]


class BadRequest(Exception):
    """The AI asked for something that doesn't exist. The message tells it what to change."""


def understand(name: str, arguments: dict) -> tuple[str, BaseModel]:
    """The kind of step and the checked arguments."""
    if name not in TOOLS:
        raise BadRequest(f"There is no tool called {name}.")
    schema, kind, _ = TOOLS[name]
    try:
        return kind, schema.model_validate(arguments)
    except ValidationError as error:
        problems = "; ".join(f"{e['loc'][0] if e['loc'] else name}: {e['msg']}" for e in error.errors())
        raise BadRequest(f"Those arguments don't work. {problems}") from error


def run(name: str, chat_id: str, arguments: BaseModel) -> list[dict]:
    """The passages a tool found."""
    return TOOLS[name][2](chat_id, arguments)
