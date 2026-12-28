from itertools import pairwise

import pytest

from app.kinds import CHECKLIST, KINDS
from app.parsing import Page
from app.quotes import MIN_LENGTH, compact, locate
from eval import indian

CONTRACTS = indian.load()["contracts"]


def test_labels_are_complete():
    assert len({c["name"] for c in CONTRACTS}) == len({c["url"] for c in CONTRACTS}) == len(CONTRACTS) >= 30
    for contract in CONTRACTS:
        assert contract["kind"] in KINDS and contract["side"] in ("customer", "supplier")
        quotes = [compact(label["evidence"]) for label in contract["labels"]]
        assert len(set(quotes)) == len(quotes) and min(map(len, quotes)) >= MIN_LENGTH
        for label in contract["labels"]:
            assert label["clause"] in CHECKLIST and label["why"]
            # Short quotes only: the contracts belong to the sites that publish them.
            assert len(label["evidence"].split()) < 30


@pytest.mark.parametrize("contract", CONTRACTS, ids=lambda c: c["name"])
def test_every_quote_is_in_its_contract(contract):
    pages = indian.pages_of(contract)
    if not pages:
        pytest.skip("not downloaded")
    assert not [label["evidence"] for label in contract["labels"] if not locate(label["evidence"], pages)]


CONTRACT = {
    "name": "x",
    "title": "X",
    "url": "https://example.gov.in/x.pdf",
    "kind": "rental",
    "side": "customer",
    "pages": None,
    "labels": [
        {"clause": "deposit", "evidence": "keeps the deposit", "risky": True, "why": "a", "checked": True},
        {"clause": "repairs", "evidence": "landlord repairs", "risky": False, "why": "b", "checked": False},
    ],
}
PAGES = [Page("The owner keeps the deposit. The landlord repairs the roof.", 1)]


def test_scoring(monkeypatch):
    asked = []

    def review(pages, side, usage, kind, read_together):
        asked.append((side, kind))
        return {"findings": [{"quote": "The owner keeps the deposit.", "risk": "high"}]}

    monkeypatch.setattr(indian, "review", review)
    summary = indian.summarise([indian.score_contract(CONTRACT, PAGES)])
    assert asked == [("customer", "rental")]
    assert summary["risky_found"] == summary["fair_not_flagged"] == {"right": 1, "of": 1}
    assert summary["labels_checked"] == {"right": 1, "of": 2}
    lines = indian.table({"some-model": summary}).splitlines()
    assert "100% (1/1)" in lines[-1] and "50% (1/2)" in lines[-1]
    assert all(a.count("|") == b.count("|") for a, b in pairwise(lines))


def test_a_person_can_correct_labels(monkeypatch, tmp_path):
    path = tmp_path / "labels.json"
    monkeypatch.setattr(indian, "LABELS", path)
    monkeypatch.setattr(indian, "pages_of", lambda contract: PAGES)
    fresh = [{**label, "checked": False} for label in CONTRACT["labels"]]
    indian.save({"contracts": [{**CONTRACT, "labels": fresh}]})
    answers = iter(["r", "It is normal here", "d"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    indian.check()
    [label] = indian.load()["contracts"][0]["labels"]
    assert label["checked"] and not label["risky"] and label["why"] == "It is normal here"
