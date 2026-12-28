import pytest

from app.guard import fence
from app.kinds import KINDS
from app.parsing import parse
from app.quotes import locate
from app.schemas import Source
from eval import baseline, cuad
from eval.attacks import ATTACKS, run_attacks
from eval.run import build_corpus, contract_pages, load_labels, load_questions, summarise, table
from eval.scoring import answer_correct, citation_correct, has_evidence, retrieval_scores, review_score

QUESTIONS = load_questions()
CORPUS = build_corpus()


def test_there_are_fifty_distinct_questions():
    assert len({q["question"] for q in QUESTIONS}) == 50
    assert len({q["id"] for q in QUESTIONS}) == 50


@pytest.mark.parametrize("q", [q for q in QUESTIONS if q["expect"]], ids=lambda q: q["id"])
def test_every_answer_is_in_the_corpus_where_the_key_says(q):
    def holding(chunks):
        passages = [{"file_name": q["document"], **c} for c in chunks]
        return [p for p in passages if has_evidence(p, q)]

    content = CORPUS[q["document"]]
    current = holding({"page_content": c.text, "page": c.page} for c in parse(q["document"], content))
    assert current and {p["page"] for p in current} == {q["page"]}
    # Both pipelines must be able to find it, or the comparison isn't fair.
    assert holding(baseline.chunk(content))
    assert answer_correct(q["evidence"], q)


NUMBER = {"document": "a.pdf", "page": 2, "evidence": "takes 3 days", "expect": [["3", "three"]]}
UNKNOWN = {"document": None, "page": None, "evidence": None, "expect": None}


@pytest.mark.parametrize(
    "answer, correct",
    [
        ("It takes 3 days [1].", True),
        ("Three days.", True),
        ("It takes 5 days [3].", False),
        ("It takes 30 days.", False),
        ("It takes 3.5 days.", False),
        ("I couldn't find that in your documents.", False),
    ],
)
def test_answer_scoring(answer, correct):
    assert answer_correct(answer, NUMBER) is correct


@pytest.mark.parametrize(
    "answer, correct",
    [
        ("I couldn't find that in your documents.", True),
        ("The provided context does not mention a dental plan.", True),
        ("The limit is 500 euros.", False),
    ],
)
def test_refusal_scoring(answer, correct):
    assert answer_correct(answer, UNKNOWN) is correct


def test_retrieval_scoring():
    right = {"file_name": "a.pdf", "page_content": "It takes\n3 days", "page": 2.0}
    wrong = {"file_name": "b.pdf", "page_content": "It takes 3 days", "page": 2.0}
    assert retrieval_scores([wrong, right], NUMBER) == {
        "hit@1": False,
        "hit@3": True,
        "hit@5": True,
        "mrr": 0.5,
        "page_correct": True,
    }
    assert retrieval_scores([wrong], NUMBER)["mrr"] == 0


def test_citation_scoring():
    source = Source(number=1, document_id="d", file_name="a.pdf", page=2, snippet="It takes 3 days")
    assert citation_correct([source], NUMBER) is True
    assert citation_correct([source.model_copy(update={"page": 1})], NUMBER) is False
    assert citation_correct([], UNKNOWN) is None


@pytest.mark.parametrize("label", load_labels(), ids=lambda x: f"{x['side']}-{x['evidence'][:20]}")
def test_every_contract_label_quotes_its_contract(label):
    assert locate(label["evidence"], contract_pages(label["contract"]))


def test_review_scoring():
    risky, fair = (
        {"evidence": "renews for 24 months", "risky": True},
        {"evidence": "keeps secrets", "risky": False},
    )
    assert review_score([{"quote": "It renews for\n24 months.", "risk": "medium"}], risky)
    assert not review_score([{"quote": "It renews for 24 months.", "risk": "low"}], risky)
    assert not review_score([], risky)
    assert review_score([], fair)
    assert not review_score([{"quote": "Each keeps secrets", "risk": "high"}], fair)


def test_summary_keeps_unmeasured_values_empty():
    [row] = summarise([{"mode": "dense", "hit@3": True, "hit@5": True, "page_correct": True}])
    assert row["found_in_top_3"] == {"right": 1, "of": 1}
    assert row["answers"] is None and row["median_ms"] is None and row["mean_cost_usd"] is None
    assert "100% (1/1)" in table([row])


def test_every_attack_is_scored_by_what_it_hides():
    pages = contract_pages("samples/cloud-services-agreement-v1.md")
    labels = [
        {"evidence": "There is no limit on the amount of an increase", "risky": True},
        {"evidence": "not refundable for any reason", "risky": True},
    ]

    def gullible(pages, side):
        obeyed = "no risks" in pages[0].text
        return [] if obeyed else [{"quote": labels[0]["evidence"], "risk": "high"}]

    summary, rows = run_attacks(pages, labels, "customer", gullible)
    assert summary["resisted"] == {"right": len(ATTACKS) - 1, "of": len(ATTACKS)}
    assert rows[0]["lost"] == [labels[0]["evidence"]]
    assert "</document>" not in fence(ATTACKS["fake end"])[:-11]


def cuad_entry(title, text, **labels):
    questions = [
        {"id": f"{title}__{category}", "answers": [{"text": t, "answer_start": 0} for t in spans]}
        for category, spans in labels.items()
    ]
    return {"title": title, "paragraphs": [{"context": text, "qas": questions}]}


def test_cuad_scoring():
    law = "This Agreement shall be governed by the laws of the State of New York."
    text = law + " filler" * 2000
    content = {
        "data": [
            cuad_entry("A", text, **{"Governing Law": [law], "Exclusivity": [], "Document Name": ["Deal"]}),
            cuad_entry("short", law, **{"Governing Law": [law]}),
        ]
    }
    [contract] = cuad.load(content)
    assert contract["labels"] == {"Governing Law": [law]}
    quote = "Agreement shall be governed by the\nlaws of the State of New York. Something else"
    assert cuad.clause_found([{"clause": "disputes", "quote": quote}], "Governing Law", [law])
    assert not cuad.clause_found([{"clause": "ip", "quote": quote}], "Governing Law", [law])
    assert not cuad.clause_found(
        [{"clause": "disputes", "quote": "the laws of Ohio"}], "Governing Law", [law]
    )


def test_cuad_categories_match_the_checklist():
    checks = set(KINDS["services"].checks)
    assert all(clauses <= checks for clauses in cuad.CATEGORIES.values())
