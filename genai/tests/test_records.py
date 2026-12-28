from datetime import date

import pytest
from sqlalchemy import func, select

from app import records
from app.db import Clause, Deadline, session
from app.parsing import Page

CONTRACT = """7. Liability
7.1 The Supplier is not liable for lost profits.
7.2 Total liability is limited to the fees paid.
70. Notices
70.1 Notices must be sent by post."""

EVENT = {"kind": "end", "title": "Ends", "date": "2027-03-31", "every_months": 0, "working": None}
OUTLINE = {"kind": "services", "summary": "Hosting.", "events": [EVENT | {"page": 1, "quote": "It ends."}]}


@pytest.fixture
def save(database):
    def add(document_id="d1", chat_id="c1", user_id="u1", text=CONTRACT, position=0, events=None):
        records.save_contract(
            [Page(text, 1)],
            document_id=document_id,
            chat_id=chat_id,
            user_id=user_id,
            file_name=f"{document_id}.pdf",
            position=position,
        )
        if events is not None:
            assert records.save_outline(document_id, OUTLINE | {"events": events})

    return add


def texts(found):
    return [clause["text"] for clause in found]


def test_words_are_found_in_the_users_own_contracts_only(save):
    save()
    save("d2", "c2", "someone-else")
    found = records.find_clauses("user_id", "u1", "lost profits")
    assert texts(found) == ["7.1 The Supplier is not liable for lost profits."]
    assert (found[0]["heading"], found[0]["page"], found[0]["document_id"]) == ("7. Liability", 1, "d1")
    assert records.find_clauses("user_id", "nobody", "lost profits") == []


@pytest.mark.parametrize("words", ["", "  ", "100%", "a_b", "'; DROP TABLE clauses; --", '"', "nowhere"])
def test_odd_searches_find_nothing_and_break_nothing(save, words):
    save()
    assert records.find_clauses("user_id", "u1", words) == []


def test_hindi_words_are_found(save):
    save(text="1. अनुबंध की अवधि बारह महीने है।\n2. किराया 18,000 रुपये है।\n3. Other terms.")
    assert len(records.find_clauses("user_id", "u1", "अवधि")) == 1


def test_a_clause_number_does_not_match_longer_numbers(save):
    save()
    found = texts(records.read_clauses("chat_id", "c1", ["7"]))
    assert found == ["7. Liability", *CONTRACT.splitlines()[1:3]]
    assert texts(records.read_clauses("chat_id", "c1", ["7.2"])) == [CONTRACT.splitlines()[2]]


def test_only_the_newest_version_with_dates_is_in_the_timeline(save):
    event = OUTLINE["events"][0]
    save("old", events=[event])
    save("new", position=1, events=[event | {"date": "2028-03-31"}])
    save("not-read-yet", position=2)
    save("other", chat_id="c2", events=[])
    timeline = {c["document_id"]: [e["date"] for e in c["events"]] for c in records.user_deadlines("u1")}
    assert timeline == {"new": ["2028-03-31"], "other": []}


def test_reading_the_dates_again_replaces_them(save):
    save(events=OUTLINE["events"])
    records.save_outline("d1", OUTLINE)
    assert len(records.user_deadlines("u1")[0]["events"]) == 1
    assert records.save_outline("missing", OUTLINE) is False


def test_deleting_a_contract_deletes_its_clauses_and_deadlines(save):
    save(events=OUTLINE["events"])
    save("d2", "c2")
    records.delete_contracts("chat_id", "c1")
    with session() as db:
        assert set(db.scalars(select(Clause.document_id))) == {"d2"}
        assert db.scalar(select(func.count(Deadline.id))) == 0


@pytest.mark.parametrize(
    "due, every, expected",
    [
        ("2027-05-01", 0, "2027-05-01"),
        ("2026-05-01", 0, None),
        ("2026-01-31", 1, "2027-01-31"),
        ("2026-02-10", 12, "2027-02-10"),
        ("2026-01-05", 1, "2027-02-05"),
        ("2027-06-01", 3, "2027-06-01"),
    ],
)
def test_the_next_time_a_payment_is_due(due, every, expected):
    day = records.next_date(date.fromisoformat(due), every, today=date(2027, 1, 20))
    assert (day and day.isoformat()) == expected


def test_uploads_fill_the_database_and_deletes_empty_it(api, upload):
    upload(("a.txt", CONTRACT.encode()))
    found = api.get("/api/v1/records/clauses", params={"user_id": "u1", "words": "lost profits"}).json()
    assert len(found["clauses"]) == 1
    assert len(api.get("/api/v1/records/documents/doc-a.txt/clauses").json()["clauses"]) == 5
    api.delete("/api/v1/documents/user-delete/u1")
    found = api.get("/api/v1/records/clauses", params={"user_id": "u1", "words": "lost profits"}).json()
    assert found["clauses"] == []


def test_the_records_need_the_token(api):
    assert api.get("/api/v1/records/deadlines?user_id=u1", headers={"Authorization": ""}).status_code == 401
