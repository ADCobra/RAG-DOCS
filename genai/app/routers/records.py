"""Clauses and deadlines from the SQL database. No AI is used here."""

from fastapi import APIRouter

from app import records

router = APIRouter()


@router.get("/deadlines")
def deadlines(user_id: str) -> dict:
    """The dates of a user's contracts, newest version of each only."""
    return {"contracts": records.user_deadlines(user_id)}


@router.get("/clauses")
def clauses(user_id: str, words: str, limit: int = records.MOST_FOUND) -> dict:
    """The clauses that contain the words, in all of a user's contracts."""
    return {"clauses": records.find_clauses("user_id", user_id, words, min(limit, records.MOST_FOUND))}


@router.get("/documents/{document_id}/clauses")
def document_clauses(document_id: str, start: int = 0, limit: int = 100) -> dict:
    """A contract's clauses in order, a page at a time."""
    return {"clauses": records.read_clauses("document_id", document_id, start=start, limit=min(limit, 200))}
