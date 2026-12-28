"""The SQL database that holds what a contract says: its clauses and its deadlines.

PostgreSQL when DATABASE_URL is set. Without it, a local SQLite file, so that
tests and a first look need nothing installed. Tables are made by Alembic; see
migrations/.
"""

from __future__ import annotations

import os
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import JSON, Engine, ForeignKey, Index, UniqueConstraint, create_engine, event, func
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship


def database_url() -> str:
    url = os.getenv("DATABASE_URL") or "sqlite:///fineprint.db"
    # Hosts hand out postgres:// or postgresql://, and SQLAlchemy needs the driver's name too.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url.removeprefix(prefix)
    return url


class Base(DeclarativeBase):
    pass


class Contract(Base):
    """One uploaded file. Its id, chat and owner are the ones in MongoDB."""

    __tablename__ = "contracts"
    __table_args__ = (Index("ix_contracts_user_chat", "user_id", "chat_id", "position"),)

    document_id: Mapped[str] = mapped_column(primary_key=True)
    chat_id: Mapped[str] = mapped_column(index=True)
    user_id: Mapped[str]
    file_name: Mapped[str]
    position: Mapped[int]  # 0 for the first version in a chat, 1 for the next
    kind: Mapped[str | None]
    summary: Mapped[str | None]
    hidden: Mapped[dict] = mapped_column(
        JSON, default=dict
    )  # personal details the AI never sees, by placeholder
    dated_at: Mapped[datetime | None]  # when its deadlines were read; empty until then
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    clauses: Mapped[list[Clause]] = relationship(cascade="all, delete-orphan", passive_deletes=True)
    deadlines: Mapped[list[Deadline]] = relationship(cascade="all, delete-orphan", passive_deletes=True)


class Clause(Base):
    # On PostgreSQL a GIN index on to_tsvector('english', text) makes word search fast. See migrations/.
    __tablename__ = "clauses"
    __table_args__ = (UniqueConstraint("document_id", "position"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("contracts.document_id", ondelete="CASCADE"))
    position: Mapped[int]
    heading: Mapped[str | None]
    page: Mapped[int | None]
    text: Mapped[str]
    quote: Mapped[str]  # the part on its first page, which the viewer can highlight


class Deadline(Base):
    __tablename__ = "deadlines"
    __table_args__ = (Index("ix_deadlines_document_due", "document_id", "due"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("contracts.document_id", ondelete="CASCADE"))
    kind: Mapped[str]
    title: Mapped[str]
    due: Mapped[date]
    every_months: Mapped[int]
    working: Mapped[str | None]
    page: Mapped[int | None]
    quote: Mapped[str]


@lru_cache
def engine() -> Engine:
    made = create_engine(database_url(), pool_pre_ping=True)
    if made.dialect.name == "sqlite":
        # SQLite ignores foreign keys unless asked, and then deleting a contract would leave its clauses.
        event.listen(made, "connect", lambda connection, _: connection.execute("PRAGMA foreign_keys=ON"))
    return made


def session() -> Session:
    return Session(engine())


def migrate() -> None:
    """What `alembic upgrade head` does, for the demo, the tests and the accuracy test."""
    command.upgrade(Config(Path(__file__).parent.parent / "alembic.ini"), "head")
