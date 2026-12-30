"""Risks that need two clauses to be read together."""

import pytest

from app.linked import LIMIT, DraftLink, DraftLinks, find_links, key_clauses
from app.llm import Usage
from app.parsing import Page, read_pages
from app.quotes import compact
from app.review import DraftReview, batches, review
from eval.run import contract_pages, load_linked_labels
from eval.scoring import linked_score, review_score
from tests.test_contracts import V1, finding

LONG = "eval/long_contract.py"
PAIRS = [label for label in load_linked_labels() if label["contract"] == LONG]
FEES = "Fees that have been paid are not refundable for any reason"
LEAVE = "The Supplier may end this agreement at any time by giving 30 days' written notice"


def link(*quotes, risk="high"):
    return DraftLink(risk=risk, title="t", quotes=quotes, why="w", suggestion="s")


@pytest.fixture
def links(model):
    """The model answers with these, and the review itself finds nothing."""

    def answer(*found):
        model.json[DraftReview] = lambda messages: DraftReview(findings=[])
        model.json[DraftLinks] = lambda messages: DraftLinks(links=found)

    return answer


class TestTheLongContract:
    def test_no_single_part_of_the_review_sees_both_clauses(self):
        parts = [compact(part) for part in batches(contract_pages(LONG))]
        assert len(parts) > 1
        for pair in PAIRS:
            assert not any(all(compact(e) in part for e in pair["evidence"]) for part in parts)

    def test_the_second_pass_sees_both_clauses(self):
        pages = contract_pages(LONG)
        assert sum(len(page.text) for page in pages) > LIMIT
        text = key_clauses(pages, [])
        assert len(text) <= LIMIT
        for pair in PAIRS:
            assert all(compact(e) in compact(text) for e in pair["evidence"]), pair["name"]

    def test_clauses_that_matter_survive_when_only_a_sixth_fits(self):
        text = key_clauses(contract_pages(LONG), [], limit=10_000)
        assert len(text) <= 10_000
        for pair in PAIRS:
            if pair["risky"]:
                assert all(compact(e) in compact(text) for e in pair["evidence"]), pair["name"]

    def test_a_clause_with_a_finding_is_kept(self):
        pages = [Page("\n".join(f"{n}.1 The colour of door {n} is blue." for n in range(1, 60)), 1)]
        dull = {"quote": "The colour of door 41 is blue", "risk": "high"}
        assert "door 41 " not in key_clauses(pages, [], limit=200)
        assert "door 41 " in key_clauses(pages, [dull], limit=200)


class TestFindingLinks:
    def test_both_places_are_reported_and_the_worst_risks_come_first(self, model, links):
        links(link(LEAVE, FEES), link(FEES, "within 14 days of the invoice date", risk="medium"))
        model.json[DraftReview] = lambda messages: DraftReview(
            findings=[finding("not refundable for any", "low")]
        )
        result = review(read_pages("v1.pdf", V1), "customer", Usage())
        assert [(f["risk"], f["page"]) for f in result["findings"]] == [
            ("high", 2),
            ("medium", 2),
            ("low", 2),
        ]
        [first, second, _] = result["findings"]
        assert first["quote"].startswith("Fees that") and first["label"] == "Read together"
        assert [(place["page"], place["quote"][:12]) for place in first["also"]] == [(4, "The Supplier")]
        assert second["also"][0]["page"] == 2
        assert result["read_together"] is True

    @pytest.mark.parametrize(
        "quotes",
        [
            (FEES, "The Customer must pay a penalty of one million pounds"),  # invented
            (FEES, "including where the agreement ends early"),  # the same clause twice
            (FEES,),
        ],
    )
    def test_one_real_clause_is_not_enough(self, links, quotes):
        links(link(*quotes))
        result = review(read_pages("v1.pdf", V1), "customer", Usage())
        assert result["findings"] == [] and result["rejected"] == 1

    def test_a_short_contract_is_read_whole_and_a_long_one_as_key_clauses(self, model, links):
        links()
        find_links(read_pages("v1.pdf", V1), [], "customer", Usage())
        assert "Reports and forecasts produced" in model.asked[-1][1][1]["content"]
        find_links(contract_pages(LONG), [], "supplier", Usage(), "services", "hi")
        [system, user] = model.asked[-1][1]
        assert "<<page 53>>\n[Schedule 25: Charging rules]" in user["content"]
        assert (
            "the supplier: the party that is paid" in system["content"] and "Devanagari" in system["content"]
        )

    def test_the_review_survives_when_this_pass_fails(self, model):
        def fail(messages):
            raise RuntimeError("503")

        model.json[DraftReview] = lambda messages: DraftReview(findings=[finding(FEES)])
        model.json[DraftLinks] = fail
        result = review(read_pages("v1.pdf", V1), "customer", Usage())
        assert len(result["findings"]) == 1 and result["read_together"] is False

    def test_it_can_be_left_out(self, model, links):
        links(link(LEAVE, FEES))
        usage = Usage()
        assert review(read_pages("v1.pdf", V1), "customer", usage, read_together=False)["findings"] == []
        assert usage.as_dict()["calls"] == 1


def test_scoring():
    risky, fair = PAIRS[0], next(pair for pair in PAIRS if not pair["risky"])

    def found(pair):
        first, second = pair["evidence"]
        return [{"risk": "high", "quote": f"1.1 {first}.", "also": [{"quote": second}]}]

    assert linked_score(found(risky), risky) and not linked_score([], risky)
    assert not linked_score(
        [{"risk": "high", "quote": risky["evidence"][0], "also": [{"quote": "x"}]}], risky
    )
    assert linked_score([], fair) and not linked_score(found(fair), fair)
    # A finding about two clauses doesn't count as having found one of them.
    alone = {"evidence": risky["evidence"][0], "risky": True}
    assert not review_score(found(risky), alone)
    # One on a single point does, even when it has two quotes to show.
    assert review_score([{**finding, "clause": "renewal"} for finding in found(risky)], alone)
