from alembic import context

from app.db import Base, engine

# Written by hand in the first migration, because only PostgreSQL has this kind of index.
POSTGRES_ONLY = {"ix_clauses_words"}

with engine().connect() as connection:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        include_name=lambda name, kind, parents: name not in POSTGRES_ONLY,
    )
    with context.begin_transaction():
        context.run_migrations()
