"""What happens when an AI provider fails. The providers here are stand-ins."""

import pytest
from langchain_core.messages import AIMessage

from app import llm, settings
from app.agent import Check
from app.llm import START_AGAIN, Usage, ask_json, stream_turn
from tests.conftest import FakeModel, looks_for, piece


@pytest.fixture
def three(monkeypatch):
    """Keys for all three providers, each with a model of its own."""
    models = {provider: FakeModel() for provider in settings.MODELS}
    monkeypatch.setattr(llm, "chat_model", models.__getitem__)
    monkeypatch.setattr(llm, "_resting_until", {})
    monkeypatch.delenv("AI_ORDER", raising=False)
    for chosen in settings.MODELS.values():
        monkeypatch.setenv(chosen.key, "test")
    for model in models.values():
        model.turns = ["Yes."]
    return models


def down(messages):
    raise RuntimeError("503 overloaded")


def read(pieces):
    """The pieces and the returned message of a streamed turn."""
    texts = []
    while True:
        try:
            texts.append(next(pieces))
        except StopIteration as finished:
            return texts, finished.value


def test_only_providers_with_a_key_are_used(monkeypatch):
    for chosen in settings.MODELS.values():
        monkeypatch.delenv(chosen.key, raising=False)
    monkeypatch.delenv("AI_ORDER", raising=False)
    assert settings.providers() == ["google"]
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert settings.providers() == ["anthropic"]
    monkeypatch.setenv("GOOGLE_API_KEY", "x")
    assert settings.providers() == ["google", "anthropic"]
    monkeypatch.setenv("AI_ORDER", "anthropic, google")
    assert settings.providers() == ["anthropic", "google"]
    monkeypatch.setenv("AI_ORDER", "gemini")
    with pytest.raises(ValueError, match="AI_ORDER"):
        settings.providers()


def test_the_next_provider_takes_over_and_its_own_price_counts(three):
    three["google"].json[Check] = down
    usage = Usage()
    assert ask_json(Check, [], usage).supported
    spent = usage.as_dict()
    assert (spent["model"], spent["switches"], spent["calls"]) == ("gpt-6-luna", 1, 1)
    assert spent["cost_usd"] == round((1000 * 0.10 + 100 * 0.50) / 1e6, 6)


def test_a_failed_provider_rests_and_then_gets_another_chance(three, monkeypatch):
    now = [100.0]
    monkeypatch.setattr(llm.time, "monotonic", lambda: now[0])
    three["google"].json[Check] = down
    ask_json(Check, [], Usage())
    three["google"].json[Check] = lambda messages: Check(supported=True, corrected_answer="")
    ask_json(Check, [], Usage())
    assert len(three["google"].asked) == 1
    now[0] += llm.REST_SECONDS + 1
    ask_json(Check, [], Usage())
    assert len(three["google"].asked) == 2


def test_a_reply_in_the_wrong_shape_goes_to_the_next_provider_without_a_rest(three):
    three["google"].json[Check] = lambda messages: None
    usage = Usage()
    assert ask_json(Check, [], usage).supported
    assert llm._resting_until == {}
    # Both replies were paid for.
    assert usage.cost_usd == round((1000 * 0.25 + 100 * 1.5 + 1000 * 0.10 + 100 * 0.50) / 1e6, 6)


def test_when_all_fail_the_last_error_is_raised(three):
    for model in three.values():
        model.json[Check] = down
    with pytest.raises(RuntimeError, match="503"):
        ask_json(Check, [], Usage())


def test_a_reply_that_breaks_off_is_written_again_from_the_start(three):
    def break_off(messages):
        yield piece("Forty")
        raise RuntimeError("connection lost")

    three["google"].stream = break_off
    three["openai"].turns = ["Forty days."]
    texts, message = read(stream_turn([], Usage()))
    assert texts[:2] == ["Forty", START_AGAIN]
    assert "".join(texts[2:]) == message.content == "Forty days."


def test_a_request_stays_with_the_provider_that_took_over(three):
    usage = Usage()
    three["google"].turns = [RuntimeError("503"), "Yes."]
    read(stream_turn([], usage))
    llm._resting_until.clear()
    read(stream_turn([], usage))
    assert len(three["openai"].asked) == 2


def test_private_data_of_another_provider_is_left_out(three):
    call = {"name": "search_contract", "args": {"query": "x"}, "id": "1", "type": "tool_call"}
    theirs = AIMessage(
        [{"type": "thinking", "thinking": "", "signature": "secret"}, {"type": "text", "text": "Looking."}],
        tool_calls=[call],
        response_metadata={"model_provider": "anthropic"},
    )
    read(stream_turn([theirs], Usage()))
    [sent] = three["google"].asked[0][1]
    assert (sent.content, sent.tool_calls) == ("Looking.", [call])
    read(stream_turn([theirs], Usage(provider="anthropic")))
    assert three["anthropic"].asked[0][1] == [theirs]


def test_claude_is_told_not_to_use_tools_in_its_own_way(three):
    read(stream_turn([], Usage(provider="anthropic"), [Check], may_use_tools=False))
    read(stream_turn([], Usage(), [Check], may_use_tools=False))
    assert (three["anthropic"].choices, three["google"].choices) == ([{"type": "none"}], ["none"])


def test_the_visitor_sees_one_answer_when_the_provider_changes(upload, ask, three):
    upload(("a.txt", b"The trial lasts forty days."))

    def break_off(messages):
        yield piece("Fif")
        raise RuntimeError("connection lost")

    three["google"].stream = break_off
    three["openai"].turns = [looks_for("trial"), "Forty days [1]."]
    events = ask()
    assert events[-1]["answer"] == "Forty days [1]."
    assert events[-1]["metrics"]["model"] == "gpt-6-luna"


@pytest.mark.parametrize("provider", settings.MODELS)
def test_the_real_libraries_accept_the_settings(provider, monkeypatch):
    """Builds each real client and its requests without sending anything."""
    from app.tools import SCHEMAS

    for chosen in settings.MODELS.values():
        monkeypatch.setenv(chosen.key, "test")
    llm.chat_model.cache_clear()
    try:
        model = llm.chat_model(provider)
        none = {"type": "none"} if provider == "anthropic" else "none"
        model.bind_tools(SCHEMAS)
        model.bind_tools(SCHEMAS, tool_choice=none)
        model.with_structured_output(Check, include_raw=True, **llm.SHAPE[provider])
    finally:
        llm.chat_model.cache_clear()
