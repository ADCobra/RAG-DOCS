import numpy as np
import pytest

from app import normal
from app.clause_model import clause_model
from app.passages import LONGEST, split_passages

NORMS = normal.norms()
NAMES = list(NORMS["clauses"])
LAW = (
    "This Agreement is governed by the laws of the State of New York, and its courts decide every dispute. "
    * 3
)
RENEWAL = (
    "This Agreement renews for one year at a time unless either party gives ninety (90) days prior written "
    "notice that it does not want to renew. Nothing else in this Agreement changes when it renews, and the "
    "fees stay the same during the new term."
)


class FakeModel:
    def __init__(self):
        self.categories = [{"name": name, "label": name, "threshold": 0.5} for name in NAMES]

    def scores(self, texts):
        found = np.zeros((len(texts), len(NAMES)))
        for row, text in enumerate(texts):
            found[row, NAMES.index("Governing Law")] = 0.9 * ("governed by" in text)
            found[row, NAMES.index(normal.NOTICE)] = 0.9 * ("prior written" in text)
        return found


def compare(monkeypatch, text, kind="services", findings=()):
    monkeypatch.setattr(normal, "clause_model", FakeModel)
    return normal.normal([normal.Page(text, 4)], kind, list(findings))


def test_passages_cover_the_text():
    text = f"1. Term\n\n{RENEWAL}\n\n{LAW}\n\n" + "word " * 700 + "\n\n--\n\nEnd."
    spans = split_passages(text)
    assert all(0 < b - a <= LONGEST for a, b in spans)
    kept = "".join(text[a:b] for a, b in spans)
    assert "".join(kept.split()) == "".join(text.split())
    assert split_passages("") == []


@pytest.mark.parametrize(
    "text, length",
    [
        ("at least ninety (90) days prior written notice", (90, "90 days")),
        ("within 5 years; 60 days before the end", (60, "60 days")),
        ("no later than 12 months before expiry", (365, "12 months")),
        ("a term of 3 years", None),
    ],
)
def test_notice_length(text, length):
    assert normal.notice_length(text) == length


def test_compares_with_the_real_contracts(monkeypatch):
    findings = [{"quote": "governed by the laws of the State of New York"}]
    result = compare(monkeypatch, f"{RENEWAL}\n\n{LAW}", findings=findings)
    clauses = {c["name"]: c for c in result["clauses"]}
    assert len(clauses) == len(NAMES) and result["contracts"] == 510
    law, notice = clauses["Governing Law"], clauses[normal.NOTICE]
    assert law["found"] and law["mentioned"] and law["page"] == 4
    assert notice["found"] and not notice["mentioned"] and "ninety" in notice["quote"]
    assert not clauses["Insurance"]["found"]
    counts = [c["count"] for c in result["clauses"]]
    assert counts == sorted(counts) and max(counts) <= 510
    known = result["notice"]
    assert known["length"] == "90 days"
    assert known["shorter"] + known["same"] + known["longer"] == known["contracts"] > 50


def test_leaves_out_what_it_cannot_compare(monkeypatch):
    assert compare(monkeypatch, LAW, kind="rental") is None
    assert compare(monkeypatch, "यह अनुबंध दिल्ली के कानून के अधीन है। " * 20) is None
    assert compare(monkeypatch, "") is None


def test_our_own_model_finds_plain_clauses():
    model = clause_model()
    names = [c["name"] for c in model.categories]
    assert set(names) == set(NAMES)
    long = "The parties met on Tuesday and talked about the weather. " * 60
    scores = model.scores([LAW, long, RENEWAL])
    column = names.index("Governing Law")
    assert scores[0, column] > model.categories[column]["threshold"] > scores[1, column]
    # Reading several texts together must not change the result.
    assert np.allclose(scores[0], model.scores([LAW])[0], atol=1e-6)
    assert np.array_equal(model.scores(["zzz"])[0], model.start)
    assert model.scores([]).shape == (0, len(NAMES))


def test_a_clause_that_the_model_finds_is_not_missing(monkeypatch):
    missing = [{"label": label, "why": None} for label in ("Law and disputes", "Cap on what you owe", "Payment")]
    compared = compare(monkeypatch, LAW)
    left = normal.really_missing(missing, compared)
    assert [entry["label"] for entry in left] == ["Cap on what you owe", "Payment"]
    assert normal.really_missing(missing, None) == missing
    assert set(normal.COVERS) <= set(NAMES)
