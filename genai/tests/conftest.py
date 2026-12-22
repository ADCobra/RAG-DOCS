import json

import pytest
from fastapi.testclient import TestClient

from app import llm, store
from app.agent import Check, Plan
from app.main import app


class FakeIndex:
    def __init__(self):
        self.vectors = {}

    def upsert(self, vectors, namespace):
        self.vectors.update({id_: metadata for id_, _, metadata in vectors})

    def query(self, vector, top_k, namespace, filter, include_metadata=False):
        [(field, value)] = filter.items()
        hits = [(i, m) for i, m in self.vectors.items() if m[field] == value][:top_k]
        return {"matches": [{"id": i, "metadata": m} for i, m in hits]}

    def delete(self, ids, namespace):
        for id_ in ids:
            del self.vectors[id_]


class Piece:
    """A streamed piece of a reply; pieces add up like LangChain's do."""

    def __init__(self, content, tokens=(0, 0)):
        self.content = content
        self.usage_metadata = {"input_tokens": tokens[0], "output_tokens": tokens[1]}

    def __add__(self, other):
        a, b = self.usage_metadata, other.usage_metadata
        return Piece(
            self.content + other.content, tuple(a[k] + b[k] for k in ("input_tokens", "output_tokens"))
        )


class FakeModel:
    """Replies with `answers` in turn when writing, and with `json[Schema]` when asked for data."""

    def __init__(self):
        self.answers = ["Forty days [1]."]
        self.json = {
            Plan: lambda messages: Plan(searches=["trial length"]),
            Check: lambda messages: Check(supported=True, corrected_answer=""),
        }
        self.asked = []  # (schema or None, messages)

    def stream(self, messages):
        self.asked.append((None, messages))
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        half = len(answer) // 2
        yield Piece(answer[:half], (100, 0))
        yield Piece(answer[half:], (0, 10))

    def with_structured_output(self, schema, include_raw):
        model = self

        class Bound:
            def invoke(self, messages):
                model.asked.append((schema, messages))
                parsed = model.json[schema](messages)
                return {"raw": Piece("", (1000, 100)), "parsed": parsed, "parsing_error": None}

        return Bound()


@pytest.fixture
def index(monkeypatch):
    fake = FakeIndex()
    monkeypatch.setattr(store, "index", lambda: fake)
    monkeypatch.setattr(store, "embed", lambda texts, input_type: [[0.0]] * len(texts))
    return fake


@pytest.fixture
def model(monkeypatch):
    fake = FakeModel()
    monkeypatch.setattr(llm, "chat_model", lambda: fake)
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
