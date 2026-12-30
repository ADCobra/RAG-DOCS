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
        missing = {entry["label"]: entry["why"] for entry in result["missing"]}
        assert missing["Early exit"] and missing["Restrictions"] is None and "Renewal" not in missing
        # The AI said nothing about these, but the contract does.
        assert not {"Liability", "Data protection", "Law and disputes"} & missing.keys()
        # The ones that matter most come first.
        assert [bool(entry["why"]) for entry in result["missing"]] == sorted(
            (bool(entry["why"]) for entry in result["missing"]), reverse=True
        )

    def test_a_quote_joined_from_real_sentences_is_kept(self, model):
        supplier = "The Supplier may end this agreement at any time by giving 30 days' written notice."
        customer = "The Customer may end this agreement early only if the Supplier commits a serious breach"
        model.json[DraftReview] = lambda messages: DraftReview(
            findings=[
                finding(f"{supplier} {customer}.", clause="termination"),
                finding(f"{supplier} ... The Customer must pay a penalty of one million pounds.", clause="ip"),
            ]
        )
        result = review(read_pages("v1.pdf", V1), "customer", Usage(), read_together=False)
        [kept] = result["findings"]
        assert " ".join(kept["quote"].split()) == supplier and kept["page"] == 4
        assert [" ".join(place["quote"].split()) for place in kept["also"]] == [customer]
        assert result["rejected"] == 1
        # Something was seen about both, so neither may be called missing.
        assert not {"Termination", "Intellectual property"} & {entry["label"] for entry in result["missing"]}

    def test_the_chosen_side_and_page_labels_reach_the_model(self, model):
        model.json[DraftReview] = lambda messages: DraftReview(findings=[])
        review(read_pages("v1.pdf", V1), "supplier", Usage(), read_together=False)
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
        assert [kinds.count(kind) for kind in ("changed", "added", "removed", "moved")] == [13, 2, 1, 1]
        assert unchanged == 24
        [removed] = [c for c in changes if c["kind"] == "removed"]
        assert "will not buy or trial" in " ".join(removed["old"]["quote"].split())
        assert removed["old"]["page"] == 4 and removed["new"] is None
        [moved] = [c for c in changes if c["kind"] == "moved"]
        assert moved["words"] == [
            {"op": "same", "text": "Nothing in this agreement limits the liability of the Customer."}
        ]
        assert [(moved[side]["page"], moved[side]["section"]) for side in ("old", "new")] == [
            (3, "7. Liability"),
            (4, "11. General"),
        ]

    def test_only_the_changed_words_are_marked(self):
        [change], _ = self.changes("1.1 Pay in 14 days please.", "1.1 Pay in 30 days please.")
        assert change["words"] == [
            {"op": "same", "text": "Pay in"},
            {"op": "removed", "text": "14"},
            {"op": "added", "text": "30"},
            {"op": "same", "text": "days please."},
        ]

    def test_new_numbers_and_line_breaks_are_not_changes(self):
        old = "1.1 First clause here.\n1.2 Second clause\nis here.\n1.3 Third clause here."
        new = "2.1 First clause\nhere.\n2.2 Second clause is here.\n2.4 Third clause here."
        assert self.changes(old, new) == ([], 3)

    def test_a_clause_that_only_changed_place_is_reported(self):
        old = (
            "1. Money\n1.1 Pay on time each month.\n1.2 No refunds are given.\n2. Other\n2.1 Be kind to all."
        )
        new = (
            "1. Money\n1.1 Pay on time each month.\n2. Other\n2.1 Be kind to all.\n2.2 No refunds are given."
        )
        [change], unchanged = self.changes(old, new)
        assert (change["kind"], change["clauses"], unchanged) == ("moved", 1, 4)
        assert (change["old"]["section"], change["new"]["section"]) == ("1. Money", "2. Other")
        assert change["new"]["quote"] == "2.2 No refunds are given."

    def test_a_section_that_moved_is_one_change(self):
        money = ["Money", "Pay the fee on time each month.", "No refunds are given for any reason."]
        people = [
            "People",
            "Be kind to everyone here.",
            "Tell us when you are ill or away.",
            "Wear a badge at all times.",
        ]

        def write(*sections):
            return "\n".join(
                f"{n}. {title}\n" + "\n".join(f"{n}.{m} {text}" for m, text in enumerate(clauses, 1))
                for n, (title, *clauses) in enumerate(sections, 1)
            )

        [change], unchanged = self.changes(write(money, people), write(people, money))
        # The shorter section counts as the one that moved.
        assert (change["kind"], change["clauses"], unchanged) == ("moved", 2, 4)
        assert "Money Pay the fee" in change["words"][0]["text"]

    def test_a_clause_can_move_and_change(self):
        stays = ("Be kind to everyone you meet at work.", "Wear a badge where people can see it.")
        old = f"1.1 Pay the whole fee within 14 days.\n1.2 {stays[0]}\n1.3 {stays[1]}"
        new = f"1.1 {stays[0]}\n1.2 {stays[1]}\n1.3 Pay the whole fee within 3 days."
        [change], unchanged = self.changes(old, new)
        assert (change["kind"], change["moved"], unchanged) == ("changed", True, 2)

    def test_removing_one_copy_of_a_repeated_clause_moves_nothing(self):
        old = "1.1 Not used.\n1.2 Be kind to everyone.\n1.3 Not used.\n1.4 Wear a badge."
        new = "1.1 Be kind to everyone.\n1.2 Not used.\n1.3 Wear a badge."
        changes, unchanged = self.changes(old, new)
        assert ([c["kind"] for c in changes], unchanged) == (["removed"], 3)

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
        assert body["metrics"]["calls"] == 2  # one to check the clauses, one to read them together

    def test_compare_adds_explanations(self, api, model):
        model.json[Explanations] = lambda messages: Explanations(
            changes=[Explanation(id=1, title="New date", effect="neutral", risk="low", why="w")]
        )
        files = {"old": ("v1.pdf", V1), "new": ("v2.pdf", V2)}
        body = api.post("/api/v1/contracts/compare", files=files, data={"side": "customer"}).json()
        first, second = body["result"]["changes"][:2]
        assert first["title"] == "New date"
        assert "title" not in second
        told = "".join(messages[1]["content"] for _, messages in model.asked)
        assert 'same words, moved from "7. Liability" to "11. General"' in told

    def test_compare_survives_a_model_outage(self, api, model):
        def fail(messages):
            raise RuntimeError("503")

        model.json[Explanations] = fail
        files = {"old": ("v1.pdf", V1), "new": ("v2.pdf", V2)}
        response = api.post("/api/v1/contracts/compare", files=files, data={"side": "customer"})
        assert response.status_code == 200 and len(response.json()["result"]["changes"]) == 17

    def test_text_and_errors(self, api):
        body = api.post("/api/v1/contracts/text", files={"file": ("a.txt", b"hello")}).json()
        assert body == {"pages": [{"number": None, "text": "hello"}]}
        assert api.post("/api/v1/contracts/text", files={"file": ("a.md", b"hello")}).status_code == 422
        bad_side = api.post(
            "/api/v1/contracts/review", files={"file": ("v1.pdf", V1)}, data={"side": "judge"}
        )
        assert bad_side.status_code == 422


def test_clauses_after_number_99_are_split_too():
    lines = [f"{n}. Service {n}\n{n}.1 The fee is due.\n{n}.2 It is\n120.50 pounds." for n in range(98, 103)]
    clauses = [clause.text for clause in split_clauses([Page("\n".join(lines))])]
    assert clauses[6:9] == ["100. Service 100", "100.1 The fee is due.", "100.2 It is 120.50 pounds."]
    assert len(clauses) == 15
