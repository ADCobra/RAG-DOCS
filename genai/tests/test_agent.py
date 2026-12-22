from app import store
from app.agent import Check, Plan
from app.answering import NOT_FOUND


def kinds(events):
    return [e["kind"] for e in events if e["type"] == "step"]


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
    # Plan and check: 1000 in and 100 out each. Writing: 100 in and 10 out.
    assert (metrics["calls"], metrics["input_tokens"], metrics["output_tokens"]) == (3, 2100, 210)
    assert metrics["cost_usd"] == round((2100 * 0.25 + 210 * 1.5) / 1e6, 6)
    assert metrics["total_ms"] >= metrics["first_word_ms"] >= 0


def test_an_unsupported_answer_is_replaced(upload, ask, model):
    upload(("a.txt", b"The trial lasts forty days."))
    model.answers = ["Fifty days [1]."]
    model.json[Check] = lambda messages: Check(supported=False, corrected_answer="Forty days [1].")
    events = ask()
    assert events[-2] == {"type": "replace", "text": "Forty days [1]."}
    assert (events[-1]["verdict"], events[-1]["answer"]) == ("corrected", "Forty days [1].")


def test_a_baseless_answer_becomes_not_found(upload, ask, model):
    upload(("a.txt", b"one"))
    model.json[Check] = lambda messages: Check(supported=False, corrected_answer=NOT_FOUND)
    done = ask()[-1]
    assert (done["verdict"], done["answer"], done["sources"]) == ("not_found", NOT_FOUND, [])


def test_it_searches_again_in_other_words_before_giving_up(upload, ask, model):
    upload(("a.txt", b"one"))
    plans = iter([Plan(searches=["quit"]), Plan(searches=["termination notice"])])
    model.json[Plan] = lambda messages: next(plans)
    model.answers = [NOT_FOUND, "Forty days [1]."]
    events = ask()
    assert [e["detail"] for e in events if e.get("kind") == "search"] == [["quit"], ["termination notice"]]
    assert events[-1]["verdict"] == "supported"
    second_plan = [messages for schema, messages in model.asked if schema is Plan][1]
    assert "quit" in second_plan[0]["content"]


def test_it_gives_up_after_two_rounds(upload, ask, model):
    upload(("a.txt", b"one"))
    model.answers = [NOT_FOUND]
    events = ask()
    assert kinds(events) == ["search", "read"] * 2
    assert events[-1]["verdict"] == "not_found"


def test_each_part_of_a_question_is_searched(upload, ask, model, monkeypatch):
    searched = []
    monkeypatch.setattr(
        store,
        "search",
        lambda chat, query, limit: searched.append(query) or [{"file_name": "a.txt", "page_content": query}],
    )
    model.json[Plan] = lambda messages: Plan(searches=["fee in v1", "fee in v2", "x", "y", "one too many"])
    events = ask("Compare the fees")
    assert searched == ["fee in v1", "fee in v2", "x", "y"]
    assert [e["detail"] for e in events if e.get("kind") == "read"] == [4]


def test_planning_or_checking_failures_do_not_lose_the_answer(upload, ask, model):
    def fail(messages):
        raise RuntimeError("503")

    upload(("a.txt", b"one"))
    model.json = {Plan: fail, Check: fail}
    events = ask("How long?")
    assert events[0]["detail"] == ["How long?"]
    assert (events[-1]["verdict"], events[-1]["answer"]) == ("unchecked", "Forty days [1].")


def test_a_failed_answer_ends_with_an_error_event(upload, ask, model, monkeypatch):
    upload(("a.txt", b"one"))
    monkeypatch.setattr(model, "stream", lambda messages: 1 / 0)
    assert ask()[-1] == {"type": "error"}


def test_no_documents_means_no_writing(ask, model):
    assert ask()[-1]["verdict"] == "not_found"
    assert all(schema is Plan for schema, _ in model.asked)


def test_invented_citation_numbers_are_dropped(upload, ask, model):
    upload(("a.txt", b"one"), ("b.txt", b"two"))
    model.answers = ["Yes [2], and [9]."]
    assert [s["number"] for s in ask()[-1]["sources"]] == [2]


def test_history_reaches_planning_and_writing(upload, ask, model):
    upload(("a.txt", b"one"))
    ask(history=[{"role": "user", "content": "earlier"}, {"role": "assistant", "content": "reply"}])
    for _, messages in model.asked[:2]:
        assert [m["content"] for m in messages[1:]] == ["earlier", "reply", "How long?"]
