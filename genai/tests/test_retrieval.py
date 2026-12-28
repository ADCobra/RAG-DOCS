import pytest

from app import retrieval, store

PASSAGES = [
    {"file_name": "a.txt", "page_content": "The warranty lasts two years."},
    {"file_name": "a.txt", "page_content": "Shipping takes five days."},
    {"file_name": "a.txt", "page_content": "Error E47 means the pump filter is blocked."},
]


@pytest.fixture(autouse=True)
def passages(monkeypatch, database):
    monkeypatch.setattr(store, "search", lambda value, question, limit, field: PASSAGES[:limit])


def test_hybrid_promotes_an_exact_keyword_match():
    assert retrieval.retrieve("c", "What does E47 mean?", "dense", 1) == [PASSAGES[0]]
    assert retrieval.retrieve("c", "What does E47 mean?", "hybrid", 1) == [PASSAGES[2]]


def test_rerank_uses_the_reranker_order(monkeypatch):
    monkeypatch.setattr(store, "rerank", lambda question, texts, limit: [1, 0])
    assert retrieval.retrieve("c", "q", "rerank", 2) == [PASSAGES[1], PASSAGES[0]]


def test_rerank_falls_back_when_the_quota_is_spent(monkeypatch):
    def fail(*args):
        raise RuntimeError("429")

    monkeypatch.setattr(store, "rerank", fail)
    assert retrieval.retrieve("c", "What does E47 mean?", "rerank", 1) == [PASSAGES[2]]


def test_unknown_mode_is_an_error():
    with pytest.raises(ValueError):
        retrieval.retrieve("c", "q", "typo")
