from datetime import date

import pytest

from app.dates import Terms, add_months, deadlines, parse_date

TODAY = date(2026, 12, 24)


def dates(terms, today=TODAY):
    events, _ = deadlines(terms, None, None, today)
    return [(e["kind"], e["date"]) for e in events]


@pytest.mark.parametrize(
    "start, months, expected",
    [("2026-01-31", 1, "2026-02-28"), ("2027-11-30", 3, "2028-02-29"), ("2026-04-01", -3, "2026-01-01")],
)
def test_adding_months(start, months, expected):
    assert add_months(date.fromisoformat(start), months).isoformat() == expected


def test_the_sample_contract():
    terms = Terms(start=date(2026, 4, 1), months=36, renewal_months=24, notice_days=180)
    assert dates(terms)[:5] == [
        ("start", "2026-04-01"),
        ("renewal", "2029-03-31"),
        ("notice", "2028-10-02"),
        ("renewal", "2031-03-31"),
        ("notice", "2030-10-02"),
    ]


def test_notice_in_months_and_a_stated_end():
    assert dates(Terms(end=date(2027, 3, 31), notice_months=3)) == [
        ("end", "2027-03-31"),
        ("notice", "2026-12-31"),
    ]


def test_an_old_contract_that_keeps_renewing_lists_only_coming_terms():
    found = dates(Terms(start=date(2010, 1, 31), months=12, renewal_months=12))
    assert found == [("start", "2010-01-31"), ("renewal", "2011-01-30")] + [
        ("renewal", f"{year}-01-30") for year in (2027, 2028, 2029)
    ]


def test_notice_without_a_start_date_cannot_be_dated():
    source = {"page": 2, "quote": "30 days' notice"}
    events, undated = deadlines(Terms(months=12, notice_days=30), None, source, TODAY)
    assert events == [] and undated[0]["quote"] == "30 days' notice"


def test_bad_dates_are_ignored():
    assert parse_date("next spring") is None and parse_date("") is None and parse_date("2026-02-30") is None
