from pathlib import Path

import pytest

from app.compare import Explanation, Explanations, find_changes, split_clauses
from app.llm import Usage
from app.parsing import Page, UnreadableDocument, read_pages
from app.quotes import locate
from app.review import DraftFinding, DraftReview, batches, review

SAMPLES = Path(__file__).parent.parent.parent / "backend" / "samples"
V1, V2 = ((SAMPLES / f"cloud-services-agreement-v{n}.pdf").read_bytes() for n in (1, 2))


def finding(quote, risk="high", clause="renewal"):
    return DraftFinding(clause=clause, risk=risk, title="t", quote=quote, why="w", suggestion="s")


PAGES = [Page("Nothing here.", 1), Page("The Supplier\u2019s total  liability\nis lim-\nited to fees.", 2)]


class TestQuotes:
    def test_finds_the_page_and_original_wording(self):
        assert locate("the supplier's total liability is", PAGES) == (
            2,
            "The Supplier\u2019s total  liability\nis",
        )

    @pytest.mark.parametrize("quote", ["The Supplier's total liability is unlimited", "liability", ""])
    def test_rejects_invented_or_tiny_quotes(self, quote):
        assert locate(quote, PAGES) is None


class TestReview:
    def test_wrong_quotes_are_dropped_and_real_ones_located(self, model):
        model.json[DraftReview] = lambda messages: DraftReview(
            findings=[
                finding("These duties last for 5 years after the agreement ends", "low", "confidentiality"),
                finding("The Customer must pay a penalty of one million pounds"),
                finding("at least 180 days before the end of the current term"),
            ]
        )
        result = review(read_pages("v1.pdf", V1), "customer", Usage())
        assert [(f["label"], f["page"]) for f in result["findings"]] == [
            ("Renewal", 1),
            ("Confidentiality", 3),
        ]
        assert result["rejected"] == 1
        assert "Liability" in result["missing"] and "Renewal" not in result["missing"]

    def test_the_chosen_side_and_page_labels_reach_the_model(self, model):
        model.json[DraftReview] = lambda messages: DraftReview(findings=[])
        review(read_pages("v1.pdf", V1), "supplier", Usage())
        [(_, messages)] = model.asked
        assert "the supplier: the party that is paid" in messages[0]["content"]
        assert "<<page 4>>" in messages[1]["content"]

    def test_long_contracts_are_sent_in_parts_without_losing_text(self):
        pages = [Page("x" * 30_000, 1), Page("y" * 90_000, 2)]
        parts = batches(pages)
        assert len(parts) > 1
        assert sum(p.count("x") for p in parts) == 30_000 and sum(p.count("y") for p in parts) == 90_000

    def test_far_too_long_contracts_are_refused(self, model):
        with pytest.raises(UnreadableDocument, match="too long"):
            review([Page("x" * 500_000, 1)], "customer", Usage())


class TestCompare:
    def changes(self, old, new):
        return find_changes([Page(old, 1)], [Page(new, 1)])

    def test_the_sample_versions(self):
        changes, unchanged = find_changes(read_pages("v1.pdf", V1), read_pages("v2.pdf", V2))
        kinds = [c["kind"] for c in changes]
        assert (kinds.count("changed"), kinds.count("added"), kinds.count("removed")) == (13, 2, 1)
        assert unchanged == 25
        [removed] = [c for c in changes if c["kind"] == "removed"]
        assert "will not buy or trial" in " ".join(removed["old"]["quote"].split())
        assert removed["old"]["page"] == 4 and removed["new"] is None

    def test_only_the_changed_words_are_marked(self):
        [change], _ = self.changes("1.1 Pay in 14 days please.", "1.1 Pay in 30 days please.")
        assert change["words"] == [
            {"op": "same", "text": "Pay in"},
            {"op": "removed", "text": "14"},
            {"op": "added", "text": "30"},
            {"op": "same", "text": "days please."},
        ]

    def test_renumbering_and_moved_line_breaks_are_not_changes(self):
        old = "1.1 First clause here.\n1.2 Second clause\nis here.\n1.3 Third clause here."
        new = "1.1 Third clause here.\n1.2 First clause\nhere.\n1.3 Second clause is here."
        assert self.changes(old, new) == ([], 3)

    def test_identical_documents(self):
        assert find_changes(read_pages("a.pdf", V1), read_pages("b.pdf", V1))[0] == []

    def test_unnumbered_contracts_split_by_sentence(self):
        [change], unchanged = self.changes(
            "Pay on time.\nBe kind.", "Pay on time.\nBe kind.\nBe quiet at night."
        )
        assert (change["kind"], unchanged) == ("added", 2)

    def test_running_headers_and_page_numbers_are_ignored(self):
        pages = [Page(f"Big Contract\n{n}.1 Clause number {n}.\nPage {n} of 3", n) for n in (1, 2, 3)]
        assert [c.text for c in split_clauses(pages)] == [f"{n}.1 Clause number {n}." for n in (1, 2, 3)]


class TestRoutes:
    def test_review(self, api, model):
        model.json[DraftReview] = lambda messages: DraftReview(
            findings=[finding("at least 180 days before the end of the current term")]
        )
        body = api.post(
            "/api/v1/contracts/review", files={"file": ("v1.pdf", V1)}, data={"side": "customer"}
        ).json()
        assert body["result"]["findings"][0]["page"] == 1
        assert body["metrics"]["calls"] == 1

    def test_compare_adds_explanations(self, api, model):
        model.json[Explanations] = lambda messages: Explanations(
            changes=[Explanation(id=1, title="New date", effect="neutral", risk="low", why="w")]
        )
        files = {"old": ("v1.pdf", V1), "new": ("v2.pdf", V2)}
        body = api.post("/api/v1/contracts/compare", files=files, data={"side": "customer"}).json()
        first, second = body["result"]["changes"][:2]
        assert first["title"] == "New date"
        assert "title" not in second

    def test_compare_survives_a_model_outage(self, api, model):
        def fail(messages):
            raise RuntimeError("503")

        model.json[Explanations] = fail
        files = {"old": ("v1.pdf", V1), "new": ("v2.pdf", V2)}
        response = api.post("/api/v1/contracts/compare", files=files, data={"side": "customer"})
        assert response.status_code == 200 and len(response.json()["result"]["changes"]) == 16

    def test_text_and_errors(self, api):
        body = api.post("/api/v1/contracts/text", files={"file": ("a.txt", b"hello")}).json()
        assert body == {"pages": [{"number": None, "text": "hello"}]}
        assert api.post("/api/v1/contracts/text", files={"file": ("a.md", b"hello")}).status_code == 422
        bad_side = api.post(
            "/api/v1/contracts/review", files={"file": ("v1.pdf", V1)}, data={"side": "judge"}
        )
        assert bad_side.status_code == 422
