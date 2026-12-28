import pytest
from langchain_core.messages import ToolMessage

from app import records, retrieval, store
from app.agent import MAX_CALLS, MAX_ROUNDS, Check
from app.answering import NOT_FOUND
from tests.conftest import looks_for

CONTRACT = b"""1. Term
1.1 The trial lasts forty days. See clause 2.1.
2. Payment
2.1 Late payments cost 3 percent."""


def kinds(events):
    return [e["kind"] for e in events if e["type"] == "step"]


def details(events, kind):
    return [e["detail"] for e in events if e.get("kind") == kind]


def tool_replies(model):
    """What the tools said, as the AI saw it the last time that it was asked something with tools."""
    messages = [messages for schema, messages in model.asked if schema is None][-1]
    return [m.content for m in messages if isinstance(m, ToolMessage)]


def test_a_supported_answer_is_streamed_checked_and_cited(upload, ask):
    upload(("a.txt", b"The trial lasts forty days."))
    events = ask()
    assert kinds(events) == ["search", "read", "check"]
    assert "".join(e["text"] for e in events if e["type"] == "delta") == "Forty days [1]."
    done = events[-1]
    assert (done["type"], done["verdict"], done["answer"]) == ("done", "supported", "Forty days [1].")
    assert done["sources"] == [
        {
            "number": 1,
            "document_id": "doc-a.txt",
            "file_name": "a.txt",
            "page": None,
            "snippet": "The trial lasts forty days.",
        }
    ]


def test_time_tokens_and_cost_are_recorded(upload, ask):
    upload(("a.txt", b"one"))
    metrics = ask()[-1]["metrics"]
    # Choosing a tool and writing: 100 in and 10 out each. Checking: 1000 in and 100 out.
    assert (metrics["calls"], metrics["input_tokens"], metrics["output_tokens"]) == (3, 1200, 120)
    assert metrics["cost_usd"] == round((1200 * 0.25 + 120 * 1.5) / 1e6, 6)
    assert (metrics["model"], metrics["switches"]) == ("gemini-3.1-flash-lite", 0)
    assert metrics["total_ms"] >= metrics["first_word_ms"] >= 0


def test_an_unsupported_answer_is_replaced(upload, ask, model):
    upload(("a.txt", b"The trial lasts forty days."))
    model.turns = [looks_for("trial"), "Fifty days [1]."]
    model.json[Check] = lambda messages: Check(supported=False, corrected_answer="Forty days [1].")
    events = ask()
    assert events[-2] == {"type": "replace", "text": "Forty days [1]."}
    assert (events[-1]["verdict"], events[-1]["answer"]) == ("corrected", "Forty days [1].")


def test_a_baseless_answer_becomes_not_found(upload, ask, model):
    upload(("a.txt", b"one"))
    model.json[Check] = lambda messages: Check(supported=False, corrected_answer=NOT_FOUND)
    done = ask()[-1]
    assert (done["verdict"], done["answer"], done["sources"]) == ("not_found", NOT_FOUND, [])


def test_it_uses_several_tools_and_follows_a_reference(upload, ask, model):
    upload(("a.txt", CONTRACT))
    model.turns = [
        [*looks_for("trial length"), ("find_exact_words", {"words": "forty days"})],
        [("read_clause", {"number": "2.1"})],
        "Forty days [2], and late payments cost 3 percent [3].",
    ]
    events = ask()
    assert kinds(events) == ["search", "words", "read", "clause", "read", "check"]
    assert details(events, "clause") == ["2.1"]
    assert [s["snippet"] for s in events[-1]["sources"]] == [
        "1.1 The trial lasts forty days. See clause 2.1.",
        "2.1 Late payments cost 3 percent.",
    ]


def test_a_passage_found_twice_keeps_its_number(upload, ask, model):
    upload(("a.txt", b"The trial lasts forty days."))
    model.turns = [looks_for("trial"), looks_for("length"), "Forty days [1]."]
    events = ask()
    assert details(events, "read") == [1, 0]
    assert all(reply.startswith("[1] (a.txt)") for reply in tool_replies(model))


def test_dates_come_from_the_database_with_the_sums_done(upload, ask, model):
    upload(("a.txt", b"This agreement runs for 12 months from 1 April 2099."))
    records.save_outline(
        "doc-a.txt",
        {
            "kind": "services",
            "summary": "",
            "events": [
                {
                    "kind": "end",
                    "title": "Contract ends",
                    "date": "2100-03-31",
                    "every_months": 0,
                    "working": "12 months from 1 April 2099",
                    "page": 1,
                    "quote": "This agreement runs for 12 months from 1 April 2099.",
                }
            ],
        },
    )
    model.turns = [[("list_deadlines", {})], "It ends on 31 March 2100 [1]."]
    events = ask("When does it end?")
    assert "Contract ends: 31 March 2100. Worked out as 12 months from 1 April 2099" in tool_replies(model)[0]
    [checked] = [messages for schema, messages in model.asked if schema is Check]
    assert "31 March 2100" in checked[0]["content"]  # or the check would reject a date it can't see
    assert events[-1]["sources"][0]["snippet"].startswith("This agreement runs")


def test_tools_only_reach_the_chat_that_was_asked_about(upload, ask, model):
    upload(("a.txt", CONTRACT))
    upload(("b.txt", b"9.1 A secret of someone else."), chat_id="c2", user_id="u2")
    model.turns = [
        [
            ("search_contract", {"query": "secret", "chat_id": "c2"}),
            ("find_exact_words", {"words": "secret"}),
            ("read_clause", {"number": "9.1"}),
            ("list_deadlines", {"chat_id": "c2"}),
        ],
        "Nothing [1].",
    ]
    ask()
    assert not any("someone else" in reply for reply in tool_replies(model))


@pytest.mark.parametrize(
    "call, problem",
    [
        (("delete_contract", {}), "no tool called delete_contract"),
        (("read_clause", {"number": "%"}), "arguments don't work"),
        (("search_contract", {}), "arguments don't work"),
    ],
)
def test_a_wrong_request_is_explained_to_the_ai(upload, ask, model, call, problem):
    upload(("a.txt", b"one"))
    model.turns = [[call], looks_for("one"), "One [1]."]
    assert ask()[-1]["verdict"] == "supported"
    assert problem in tool_replies(model)[0]


def test_a_broken_tool_does_not_lose_the_answer(upload, ask, model, monkeypatch):
    upload(("a.txt", CONTRACT))
    monkeypatch.setattr(records, "chat_deadlines", lambda *_: 1 / 0)
    model.turns = [[("list_deadlines", {})], looks_for("trial"), "Forty days [1]."]
    assert ask()[-1]["verdict"] == "supported"
    assert "not working" in tool_replies(model)[0]


def test_it_has_to_look_before_it_answers(upload, ask, model):
    upload(("a.txt", b"The trial lasts forty days."))
    model.turns = ["From memory: fifty days.", "Forty days [1]."]
    events = ask("How long is the trial?")
    assert details(events, "search") == ["How long is the trial?"]
    assert {"type": "replace", "text": ""} in events
    assert events[-1]["answer"] == "Forty days [1]."


def test_it_looks_again_in_other_words_before_giving_up(upload, ask, model):
    upload(("a.txt", b"one"))
    model.turns = [looks_for("quit"), NOT_FOUND, looks_for("termination notice"), "Forty days [1]."]
    events = ask()
    assert details(events, "search") == ["quit", "termination notice"]
    assert events[-1]["verdict"] == "supported"


def test_it_gives_up_after_the_second_try(upload, ask, model):
    upload(("a.txt", b"one"))
    model.turns = [looks_for("quit"), NOT_FOUND]
    done = ask()[-1]
    assert (done["verdict"], done["metrics"]["calls"]) == ("not_found", 3)


def test_it_can_not_use_tools_forever(upload, ask, model):
    upload(("a.txt", b"one"))
    model.turns = [looks_for("more")] * MAX_ROUNDS + ["Forty days [1]."]
    assert ask()[-1]["verdict"] == "supported"
    assert model.choices == [None] * MAX_ROUNDS + ["none"]


def test_too_many_requests_at_once_are_cut_and_all_are_answered(upload, ask, model, monkeypatch):
    searched = []
    monkeypatch.setattr(
        retrieval.store,
        "search",
        lambda chat, query, limit, field: (
            searched.append(query) or [{"file_name": "a.txt", "page_content": query}]
        ),
    )
    model.turns = [looks_for("a", "b", "c", "d", "e"), "Yes [1]."]
    events = ask("Compare the fees")
    assert sorted(searched) == ["a", "b", "c", "d"]
    assert details(events, "read") == [MAX_CALLS]
    assert len(tool_replies(model)) == 5


def test_a_failed_check_does_not_lose_the_answer(upload, ask, model):
    def fail(messages):
        raise RuntimeError("503")

    upload(("a.txt", b"one"))
    model.json = {Check: fail}
    done = ask()[-1]
    assert (done["verdict"], done["answer"]) == ("unchecked", "Forty days [1].")


def test_a_failed_answer_ends_with_an_error_event(upload, ask, model):
    upload(("a.txt", b"one"))
    model.turns = [RuntimeError("503")]
    assert ask()[-1] == {"type": "error"}


def test_no_documents_means_not_found(ask, model):
    model.turns = [looks_for("x"), NOT_FOUND]
    assert ask()[-1]["verdict"] == "not_found"


def test_invented_citation_numbers_are_dropped(upload, ask, model):
    upload(("a.txt", b"one"), ("b.txt", b"two"))
    model.turns = [looks_for("x"), "Yes [2], and [9]."]
    assert [s["number"] for s in ask()[-1]["sources"]] == [2]


def test_history_reaches_the_ai(upload, ask, model):
    upload(("a.txt", b"one"))
    ask(history=[{"role": "user", "content": "earlier"}, {"role": "assistant", "content": "reply"}])
    _, messages = model.asked[0]
    assert [m["content"] if isinstance(m, dict) else m.content for m in messages[1:]] == [
        "earlier",
        "reply",
        "How long?",
    ]


def test_the_search_index_is_the_only_other_way_in():
    # Every tool must take the chat from the service. This fails when someone adds an argument for it.
    from app.tools import SCHEMAS

    assert not any({"chat_id", "user_id", "document_id"} & schema.model_fields.keys() for schema in SCHEMAS)
    assert store.search.__code__.co_varnames[0] == "value"
