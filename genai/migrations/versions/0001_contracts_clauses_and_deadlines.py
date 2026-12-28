"""Contracts, clauses and deadlines"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "contracts",
        sa.Column("document_id", sa.String(), primary_key=True),
        sa.Column("chat_id", sa.String(), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("file_name", sa.String(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String()),
        sa.Column("summary", sa.String()),
        sa.Column("dated_at", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_contracts_chat_id", "contracts", ["chat_id"])
    # The timeline asks for one user's contracts, newest version of each chat first.
    op.create_index("ix_contracts_user_chat", "contracts", ["user_id", "chat_id", "position"])

    op.create_table(
        "clauses",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "document_id",
            sa.String(),
            sa.ForeignKey("contracts.document_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("heading", sa.String()),
        sa.Column("page", sa.Integer()),
        sa.Column("text", sa.String(), nullable=False),
        sa.Column("quote", sa.String(), nullable=False),
        sa.UniqueConstraint("document_id", "position"),
    )
    if op.get_bind().dialect.name == "postgresql":
        op.execute("CREATE INDEX ix_clauses_words ON clauses USING gin (to_tsvector('english', text))")

    op.create_table(
        "deadlines",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "document_id",
            sa.String(),
            sa.ForeignKey("contracts.document_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("due", sa.Date(), nullable=False),
        sa.Column("every_months", sa.Integer(), nullable=False),
        sa.Column("working", sa.String()),
        sa.Column("page", sa.Integer()),
        sa.Column("quote", sa.String(), nullable=False),
    )
    op.create_index("ix_deadlines_document_due", "deadlines", ["document_id", "due"])


def downgrade() -> None:
    op.drop_table("deadlines")
    op.drop_table("clauses")
    op.drop_table("contracts")
