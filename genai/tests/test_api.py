import pytest
from fastapi.testclient import TestClient

from app import store
from app.main import app


@pytest.mark.parametrize("header", [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "secret"}])
def test_requests_need_the_token(monkeypatch, header):
    monkeypatch.setenv("API_TOKEN", "secret")
    assert TestClient(app).delete("/api/v1/documents/delete/x", headers=header).status_code == 401


def test_a_missing_server_token_locks_everyone_out(monkeypatch):
    monkeypatch.delenv("API_TOKEN", raising=False)
    for value in ("anything", "Bearer "):
        response = TestClient(app).delete("/api/v1/documents/delete/x", headers={"Authorization": value})
        assert response.status_code == 401


def test_health_is_public():
    assert TestClient(app).get("/health").status_code == 200


def test_one_bad_file_indexes_nothing(upload, index):
    response = upload(("a.txt", b"fine"), ("b.md", b"nope"))
    assert response.status_code == 422
    assert '"b.md"' in response.json()["detail"]
    assert index.vectors == {}


def test_a_failed_upsert_is_cleaned_up(upload, index, monkeypatch):
    real, calls = store.embed, []

    def fail_second(texts, input_type):
        calls.append(1)
        if len(calls) == 2:
            raise RuntimeError("quota")
        return real(texts, input_type)

    monkeypatch.setattr(store, "embed", fail_second)
    assert upload(("a.txt", b"one"), ("b.txt", b"two")).status_code == 502
    assert index.vectors == {}


def test_delete_removes_only_what_it_should(api, upload, index):
    upload(("a.txt", b"one"), chat_id="c1")
    upload(("b.txt", b"two"), chat_id="c2")
    upload(("c.txt", b"three"), chat_id="c3", user_id="u2")
    assert api.delete("/api/v1/documents/delete/c1").json()["deleted"] == 1
    assert {m["chat_id"] for m in index.vectors.values()} == {"c2", "c3"}
    # This route used to call itself forever.
    assert api.delete("/api/v1/documents/user-delete/u1").json()["deleted"] == 1
    assert {m["chat_id"] for m in index.vectors.values()} == {"c3"}
