import pytest

from app.law import DraftPoints, check_law, foreign_law, library
from app.llm import Usage
from app.parsing import Page

CLAUSE = "The Employee shall not work for any competitor for two years after leaving."
PAGES = [Page(f"Employment agreement.\n{CLAUSE}\nThe Employee gives 30 days' notice.", 4)]
REAL = {
    "section": "contract-27",
    "quote": CLAUSE,
    "law_quote": "restrained from exercising a lawful profession, trade or business of any kind",
    "effect": "conflicts",
    "title": "No work for a competitor",
    "why": "A ban after the job ends is void.",
}


def check(model, *points, kind="employment"):
    model.json[DraftPoints] = lambda messages: DraftPoints(points=list(points))
    return check_law(PAGES, "supplier", Usage(), kind)


def test_a_point_carries_the_law_it_relies_on(model):
    [point] = check(model, REAL)["points"]
    assert (point["act"], point["section"], point["page"]) == ("Indian Contract Act, 1872", "27", 4)
    assert point["quote"] == CLAUSE
    assert point["url"].startswith("https://indiacode.gov.in/items/")


@pytest.mark.parametrize(
    "wrong",
    [
        {"section": "contract-99"},
        {"section": "property-108"},  # a real one, but not for jobs
        {"law_quote": "every non-compete clause is void and punishable"},
        {"quote": "The Employee shall pay ten lakh rupees on leaving."},
    ],
)
def test_anything_made_up_is_dropped(model, wrong):
    result = check(model, REAL | wrong)
    assert (result["points"], result["rejected"]) == ([], 1)


def test_the_worst_comes_first_and_only_once(model):
    fine = REAL | {
        "section": "relief-14",
        "effect": "follows",
        "law_quote": "contracts cannot be specifically enforced",
    }
    result = check(model, fine, REAL, REAL)
    assert [point["effect"] for point in result["points"]] == ["conflicts", "follows"]


def test_the_ai_only_gets_the_sections_for_the_kind(model):
    check(model, kind="rental")
    prompt = model.asked[0][1][0]["content"]
    assert "[property-108]" in prompt and "[wages-18]" not in prompt


def test_every_section_is_complete():
    checked_on, sections = library()
    assert len(sections) > 25 and checked_on
    for name, section in sections.items():
        assert len(section.text) > 100 and section.kinds and section.title, name
        assert "<" not in section.text and "[" not in section.text, name


@pytest.mark.parametrize(
    ("text", "law"),
    [
        ("This agreement is governed by the laws of England and Wales.", "England and Wales"),
        (
            "This agreement shall be governed by and construed under the laws of the State of New York.",
            "State of New York",
        ),
        ("This agreement is governed by the laws of India.", None),
        ("It is governed by Indian law. Courts in Pune decide.", None),
    ],
)
def test_foreign_law_is_noticed(text, law):
    found = foreign_law([Page(text, 1)])
    assert (found and found["law"]) == law
