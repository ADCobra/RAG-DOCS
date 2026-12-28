import json
import os

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessageChunk
from sqlalchemy import delete

from app import db, llm, store
from app.agent import Check
from app.linked import DraftLinks
from app.main import app
from demo.index import FakeIndex


def piece(content="", tokens=(0, 0), calls=()):
    """A streamed piece of a reply, which may ask for tools: calls are (name, arguments)."""
    usage = {"input_tokens": tokens[0], "output_tokens": tokens[1], "total_tokens": sum(tokens)}
    asked = [
        {"name": name, "args": json.dumps(arguments), "id": f"{name}-{i}", "index": i}
        for i, (name, arguments) in enumerate(calls)
    ]
    return AIMessageChunk(content=content, usage_metadata=usage, tool_call_chunks=asked)


def looks_for(*queries):
    return [("search_contract", {"query": query}) for query in queries]


class FakeModel:
    """Replies with `turns` one after another when it has tools: a text, or a list of tool calls.
    The last turn repeats. When asked for data, it replies with `json[Schema]`."""

    def __init__(self):
        self.turns = [looks_for("trial length"), "Forty days [1]."]
        self.choices = []
        self.json = {
            Check: lambda messages: Check(supported=True, corrected_answer=""),
            DraftLinks: lambda messages: DraftLinks(links=[]),
        }
        self.asked = []  # (schema or None, messages)

    def stream(self, messages):
        self.asked.append((None, messages))
        turn = self.turns.pop(0) if len(self.turns) > 1 else self.turns[0]
        if isinstance(turn, Exception):
            raise turn
        if isinstance(turn, list):
            yield piece(tokens=(100, 10), calls=turn)
            return
        half = len(turn) // 2
        yield piece(turn[:half], (100, 0))
        yield piece(turn[half:], (0, 10))

    def bind_tools(self, tools, tool_choice=None):
        self.choices.append(tool_choice)
        return self

    def with_structured_output(self, schema, include_raw, method=None):
        model = self

        class Bound:
            def invoke(self, messages):
                model.asked.append((schema, messages))
                parsed = model.json[schema](messages)
                return {"raw": piece(tokens=(1000, 100)), "parsed": parsed, "parsing_error": None}

        return Bound()


@pytest.fixture(scope="session")
def tables(tmp_path_factory):
    """Made by the real migrations. Set TEST_DATABASE_URL to test against PostgreSQL instead of SQLite."""
    fallback = f"sqlite:///{tmp_path_factory.mktemp('db')}/test.db"
    os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", fallback)
    db.engine.cache_clear()
    db.migrate()


@pytest.fixture
def database(tables):
    yield
    with db.session() as session, session.begin():
        session.execute(delete(db.Contract))


@pytest.fixture
def index(monkeypatch, database):
    fake = FakeIndex()
    monkeypatch.setattr(store, "index", lambda: fake)
    monkeypatch.setattr(store, "embed", lambda texts, input_type: [[0.0]] * len(texts))
    return fake


@pytest.fixture
def model(monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(llm, "chat_model", lambda provider: fake)
    monkeypatch.setattr(llm, "_resting_until", {})
    for key in ("AI_ORDER", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    return fake


@pytest.fixture
def api(index, model, monkeypatch):
    monkeypatch.setenv("API_TOKEN", "secret")
    return TestClient(app, headers={"Authorization": "Bearer secret"})


@pytest.fixture
def upload(api):
    def send(*files, chat_id="c1", user_id="u1"):
        return api.post(
            "/api/v1/documents/upload",
            data={"chat_id": chat_id, "user_id": user_id, "document_ids": [f"doc-{n}" for n, _ in files]},
            files=[("files", (name, body)) for name, body in files],
        )

    return send


@pytest.fixture
def ask(api):
    def send(question="How long?", **extra):
        response = api.post("/api/v1/message/ask", json={"chat_id": "c1", "question": question, **extra})
        return [json.loads(line) for line in response.text.splitlines()]

    return send
