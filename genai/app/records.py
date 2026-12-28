"""Save and look up clauses and deadlines.

Every lookup takes a list of documents or a user. The backend decides which ones
the visitor may see, and these queries never look outside them.
"""

import re
from datetime import UTC, date, datetime

from sqlalchemy import ColumnElement, Row, and_, delete, func, or_, select

from app.compare import headings, split_clauses
from app.dates import add_months, parse_date
from app.db import Clause, Contract, Deadline, session
from app.parsing import Page
from app.privacy import Mask

MOST_FOUND = 50


def save_contract(
    pages: list[Page],
    *,
    document_id: str,
    chat_id: str,
    user_id: str,
    file_name: str,
    position: int,
    hidden: dict[str, str] | None = None,
) -> None:
    clauses = split_clauses(pages)
    # PostgreSQL text can't hold a zero byte, which some PDFs contain.
    clean = lambda text: text.replace("\0", "")
    with session() as db, db.begin():
        db.execute(delete(Contract).where(Contract.document_id == document_id))
        db.add(
            Contract(
                document_id=document_id,
                chat_id=chat_id,
                user_id=user_id,
                file_name=file_name,
                position=position,
                hidden={placeholder: clean(value) for placeholder, value in (hidden or {}).items()},
                clauses=[
                    Clause(
                        position=n,
                        heading=heading and clean(heading),
                        page=clause.page,
                        text=clean(clause.text),
                        quote=clean(clause.quote),
                    )
                    for n, (clause, heading) in enumerate(zip(clauses, headings(clauses), strict=True))
                ],
            )
        )


def save_outline(document_id: str, outline: dict) -> bool:
    """Replace a contract's deadlines. False when the contract is gone, or was never saved."""
    with session() as db, db.begin():
        contract = db.get(Contract, document_id)
        if not contract:
            return False
        contract.kind, contract.summary = outline["kind"], outline["summary"]
        contract.dated_at = datetime.now(UTC).replace(tzinfo=None)
        contract.deadlines = [
            Deadline(
                kind=event["kind"],
                title=event["title"],
                due=parse_date(event["date"]),
                every_months=event["every_months"],
                working=event["working"],
                page=event["page"],
                quote=event["quote"],
            )
            for event in outline["events"]
        ]
        return True


def delete_contracts(field: str, value: str) -> None:
    with session() as db, db.begin():
        db.execute(delete(Contract).where(getattr(Contract, field) == value))


def mask_of(field: str, value: str) -> Mask:
    """The personal details to hide when these contracts are sent anywhere. `field` is chat_id or document_id."""
    query = (
        select(Contract.hidden).where(getattr(Contract, field) == value).order_by(Contract.position.desc())
    )
    with session() as db:
        known: dict[str, str] = {}
        for hidden in db.scalars(query):
            known |= hidden or {}
    return Mask(known)


DATED = (
    Deadline.title,
    Deadline.due,
    Deadline.every_months,
    Deadline.working,
    Deadline.page,
    Deadline.quote,
)


def user_deadlines(user_id: str) -> list[dict]:
    """The dates of a user's contracts. Two versions of one contract would list every
    date twice, so only the last version whose dates were read counts."""
    newest = (
        select(
            Contract.document_id,
            func.row_number()
            .over(partition_by=Contract.chat_id, order_by=Contract.position.desc())
            .label("age"),
        )
        .where(Contract.user_id == user_id, Contract.dated_at.is_not(None))
        .subquery()
    )
    query = (
        select(Contract.chat_id, Contract.document_id, Contract.file_name, Deadline.kind, *DATED)
        .join(newest, and_(newest.c.document_id == Contract.document_id, newest.c.age == 1))
        .outerjoin(Deadline, Deadline.document_id == Contract.document_id)
        .order_by(Contract.document_id, Deadline.due, Deadline.id)
    )
    found: dict[str, dict] = {}
    with session() as db:
        for row in db.execute(query):
            about = {"chat_id": row.chat_id, "document_id": row.document_id, "file_name": row.file_name}
            entry = found.setdefault(row.document_id, {**about, "events": []})
            if row.due:
                entry["events"].append(as_event(row))
    return list(found.values())


def as_event(deadline: Deadline | Row) -> dict:
    return {
        "kind": deadline.kind,
        "title": deadline.title,
        "date": deadline.due.isoformat(),
        "every_months": deadline.every_months,
        "working": deadline.working,
        "page": deadline.page,
        "quote": deadline.quote,
    }


def next_date(due: date, every_months: int, today: date) -> date | None:
    """The next time something is due, or None when it has passed for good."""
    if due >= today or not every_months:
        return due if due >= today else None
    behind = (today.year - due.year) * 12 + today.month - due.month
    times = max(behind // every_months, 0)
    while (day := add_months(due, times * every_months)) < today:
        times += 1
    return day


def chat_deadlines(chat_id: str, today: date) -> list[dict]:
    """Every dated event of the contracts in one chat, with the next time it is due."""
    query = (
        select(Contract.file_name, Deadline)
        .join(Deadline, Deadline.document_id == Contract.document_id)
        .where(Contract.chat_id == chat_id)
        .order_by(Contract.position, Deadline.due)
    )
    with session() as db:
        return [
            as_event(deadline)
            | {
                "document_id": deadline.document_id,
                "file_name": file_name,
                "next": (day := next_date(deadline.due, deadline.every_months, today)) and day.isoformat(),
            }
            for file_name, deadline in db.execute(query)
        ]


def _matches(words: str, postgres: bool) -> tuple[ColumnElement[bool], ColumnElement]:
    """What counts as a match, and how good it is."""
    # PostgreSQL has no Hindi word forms and splits Hindi at its vowel signs, so those searches compare text.
    if postgres and words.isascii():
        query = func.websearch_to_tsquery("english", words)
        text = func.to_tsvector("english", Clause.text)
        return text.op("@@")(query), func.ts_rank(text, query).desc()
    terms = [re.sub(r"([%_\\])", r"\\\1", term) for term in words.replace('"', " ").split()]
    every = and_(bool(terms), *(Clause.text.ilike(f"%{term}%", escape="\\") for term in terms))
    return every, func.length(Clause.text)


def find_clauses(field: str, value: str, words: str, limit: int = MOST_FOUND) -> list[dict]:
    """Clauses that contain the words, best first. `field` is user_id, chat_id or document_id."""
    if not words.strip():
        return []
    with session() as db:
        match, order = _matches(words, db.get_bind().dialect.name == "postgresql")
        query = (
            select(Clause, Contract)
            .join(Contract, Contract.document_id == Clause.document_id)
            .where(getattr(Contract, field) == value, match)
            .order_by(order, Clause.id)
            .limit(limit)
        )
        return [as_clause(clause, contract) for clause, contract in db.execute(query)]


def read_clauses(
    field: str, value: str, numbers: list[str] | None = None, *, start: int = 0, limit: int = 100
) -> list[dict]:
    """Clauses in the order of the contract: all of them, or those with these numbers, such as 7 or 7.2."""
    query = (
        select(Clause, Contract)
        .join(Contract, Contract.document_id == Clause.document_id)
        .where(getattr(Contract, field) == value)
        .order_by(Contract.position, Clause.position)
    )
    if numbers:
        # "7" also means 7.1 and 7.2, but not 70 or 17.
        numbered = [
            f"{prefix}{n.rstrip('.')}" for n in numbers for prefix in ("", "Clause ", "Section ", "Article ")
        ]
        query = query.where(or_(*(Clause.text.ilike(f"{n}{end}%") for n in numbered for end in (".", " "))))
    with session() as db:
        rows = db.execute(query.offset(start).limit(limit))
        return [as_clause(clause, contract) for clause, contract in rows]


def as_clause(clause: Clause, contract: Contract) -> dict:
    return {
        "chat_id": contract.chat_id,
        "document_id": contract.document_id,
        "file_name": contract.file_name,
        "heading": clause.heading,
        "page": clause.page,
        "text": clause.text,
        "quote": clause.quote,
    }
