"""The sample contract and the saved review of it."""

import json

import pytest

from app import llm
from app.quotes import locate
from demo import serve
from eval.run import contract_pages
from samples import save
from samples.build import OUTPUTS, render

SAVED = json.loads(save.SAVED.read_text())


def check(saved):
    """Whatever is saved has to match the sample as it is now, down to every quote."""
    assert saved["fingerprints"] == save.fingerprints(), "The sample changed. Run samples.save again."
    pages = {d: contract_pages(f"samples/{name}.md") for d, name in save.DOCUMENTS.items()}
    kinds = [a["kind"] for a in saved["analyses"]]
    assert {kind: kinds.count(kind) for kind in ("outline", "review", "explain", "compare")} == {
        "outline": 2,
        "review": 8,
        "explain": 8,
        "compare": 4,
    }
    for analysis in saved["analyses"]:
        if analysis["kind"] == "review":
            assert analysis["result"]["read_together"]
            for finding in analysis["result"]["findings"]:
                for place in (finding, *finding.get("also", [])):
                    assert locate(place["quote"], pages[analysis["documentIds"][0]])[0] == place["page"]
    questions = [m["content"] for m in saved["messages"] if m["role"] == "user"]
    assert questions == save.QUESTIONS
    assert "Placeholder" not in json.dumps([saved["analyses"], saved["messages"]])


@pytest.mark.parametrize("name", save.DOCUMENTS.values())
def test_the_pdfs_match_their_source(name):
    content = render((save.HERE / f"{name}.md").read_text())
    for folder in OUTPUTS:
        assert (folder / f"{name}.pdf").read_bytes() == content, "Run samples.build again."


@pytest.mark.skipif(SAVED is None, reason="no review has been saved yet")
def test_the_saved_review_is_real_and_up_to_date():
    check(SAVED)


def test_it_refuses_to_save_without_keys(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(save, "SAVED", tmp_path / "sample.json")
    monkeypatch.setenv("PINECONE_API_KEY", "x")
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    assert save.main() == 1
    assert "GOOGLE_API_KEY" in capsys.readouterr().out
    assert not (tmp_path / "sample.json").exists()


def test_everything_the_app_shows_is_saved(index, monkeypatch):
    """With placeholder replies: the shape is right, and the check above would refuse to publish it."""
    monkeypatch.setattr(llm, "chat_model", serve.Model)
    monkeypatch.setattr(serve.time, "sleep", lambda seconds: None)
    saved = save.save()
    assert index.vectors == {}
    assert saved["chat"]["kind"] == "services" and len(saved["messages"]) == 6
    [about] = [m["metadata"] for m in saved["messages"][1:2]]
    assert about["verdict"] == "supported" and {s["document_id"] for s in about["sources"]} <= {"v1", "v2"}
    with pytest.raises(AssertionError, match="Placeholder"):
        check(saved)
