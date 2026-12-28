"""Every call to a language model, with its token use and cost recorded.

Personal details are taken out of every message here and put back into the
reply, so no caller can forget it. See privacy.py.

Gemini answers by default. When it fails and there is a key for OpenAI or
Claude, the same request goes to the next one. A provider that failed is tried
last for a minute, so an outage slows down one request and not every one.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Protocol

from langchain.chat_models import init_chat_model
from langchain_core.messages import AIMessage
from pydantic import BaseModel

from app import settings
from app.parsing import Page
from app.privacy import NOTE, PLACEHOLDER, Mask

logger = logging.getLogger(__name__)

REST_SECONDS = 60
_resting_until: dict[str, float] = {}


class Saved(Protocol):
    """Somewhere to keep replies while a long job runs."""

    def get(self, key: str) -> str | None: ...
    def set(self, key: str, reply: str) -> None: ...


@dataclass
class Spent:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0


@dataclass
class Usage:
    """What one request to this service used, for each AI provider."""

    spent: dict[str, Spent] = field(default_factory=dict)
    provider: str | None = None  # the one that answered last
    switches: int = 0  # how often another provider had to take over
    speech_usd: float = 0  # the voice notes, which have a price of their own
    mask: Mask = field(default_factory=Mask)  # the personal details that the AI doesn't get to see

    @classmethod
    def about(cls, *documents: list[Page]) -> Usage:
        """For work on these documents, so that the people in them are hidden too."""
        return cls(mask=Mask.of(*documents))

    def add(self, message, provider: str = "google") -> None:
        counts = getattr(message, "usage_metadata", None) or {}
        mine = self.spent.setdefault(provider, Spent())
        mine.calls += 1
        mine.input_tokens += counts.get("input_tokens", 0)
        mine.output_tokens += counts.get("output_tokens", 0)
        self.provider = provider

    def merge(self, other: Usage) -> None:
        """Add what work in another thread used."""
        for provider, theirs in other.spent.items():
            mine = self.spent.setdefault(provider, Spent())
            mine.calls += theirs.calls
            mine.input_tokens += theirs.input_tokens
            mine.output_tokens += theirs.output_tokens
        self.provider = other.provider or self.provider
        self.switches += other.switches
        self.speech_usd += other.speech_usd

    @property
    def cost_usd(self) -> float:
        return round(sum(self._cost(provider) for provider in self.spent) + self.speech_usd, 6)

    def _cost(self, provider: str) -> float:
        chosen, mine = settings.MODELS[provider], self.spent[provider]
        return (mine.input_tokens * chosen.input_price + mine.output_tokens * chosen.output_price) / 1e6

    def as_dict(self) -> dict:
        spent = self.spent.values()
        return {
            "calls": sum(s.calls for s in spent),
            "input_tokens": sum(s.input_tokens for s in spent),
            "output_tokens": sum(s.output_tokens for s in spent),
            "cost_usd": self.cost_usd,
            "model": settings.MODELS[self.provider].name if self.provider else None,
            "switches": self.switches,
        }


@lru_cache
def chat_model(provider: str):
    chosen = settings.MODELS[provider]
    # With a backup waiting, one retry is enough.
    options = {"timeout": 90, "max_tokens": 8192, "max_retries": 1 if len(settings.providers()) > 1 else 5}
    if provider == "google":
        options["temperature"] = 0.2  # the other two only accept their own default
    return init_chat_model(f"{chosen.library}:{chosen.name}", **options)


def _in_order(usage: Usage) -> list[str]:
    """Providers to try. A request stays with the one that has already answered part of it."""
    now = time.monotonic()
    return sorted(
        settings.providers(),
        key=lambda provider: (provider != usage.provider, _resting_until.get(provider, 0) > now),
    )


def _failed(provider: str, error: Exception, usage: Usage) -> None:
    logger.warning("%s failed, so the next AI provider takes over: %r", provider, error)
    usage.switches += 1
    # A reply in the wrong shape is bad luck, not an outage.
    if not isinstance(error, ValueError):
        _resting_until[provider] = time.monotonic() + REST_SECONDS


def as_text(content) -> str:
    """Newer models return a list of typed blocks instead of a plain string."""
    if isinstance(content, list):
        return "".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
    return str(content)


# How to ask each provider for data in a given shape. OpenAI's strict mode refuses fields with a default.
SHAPE = {
    "google": {},
    "openai": {"method": "function_calling"},
    "anthropic": {"method": "json_schema"},
}


def _hidden(messages: list, mask: Mask) -> list:
    """The messages without personal details."""
    hidden = []
    for message in messages:
        if isinstance(message, dict):
            hidden.append(message | {"content": mask.hide(message["content"])})
        elif isinstance(message, AIMessage) and message.response_metadata:
            hidden.append(message)  # written by the model itself, from hidden text
        else:
            hidden.append(message.model_copy(update={"content": mask.hide(as_text(message.content))}))
    if any(PLACEHOLDER.search(as_text(_content(message))) for message in hidden):
        first = hidden[0]  # always the instructions
        noted = as_text(_content(first)) + NOTE
        hidden[0] = (
            first | {"content": noted}
            if isinstance(first, dict)
            else first.model_copy(update={"content": noted})
        )
    return hidden


def _content(message):
    return message["content"] if isinstance(message, dict) else message.content


def ask_json[T: BaseModel](schema: type[T], messages: list[dict], usage: Usage) -> T:
    order, messages = _in_order(usage), _hidden(messages, usage.mask)
    for provider in order:
        try:
            model = chat_model(provider).with_structured_output(schema, include_raw=True, **SHAPE[provider])
            reply = model.invoke(messages)
            usage.add(reply["raw"], provider)
            if reply["parsed"] is None:
                error = reply["parsing_error"]
                raise ValueError(f"The model's reply did not match {schema.__name__}") from error
            return schema.model_validate(usage.mask.show_all(reply["parsed"].model_dump()))
        except Exception as error:
            if provider == order[-1]:
                raise
            _failed(provider, error, usage)
    raise AssertionError("There is always a provider to ask")


def ask_all[T: BaseModel](
    schema: type[T],
    conversations: list[list[dict]],
    usage: Usage,
    done: Callable[[T], None] = lambda reply: None,
    saved: Saved | None = None,
) -> list[T]:
    """Ask about several parts at once, a few at a time. The replies keep the order of the questions.

    `done` hears about each reply as it arrives. With `saved`, replies that an earlier,
    interrupted run already paid for are used again.
    """

    def ask(number: int) -> tuple[T, Usage]:
        key = f"{schema.__name__}:{number}"
        if saved is not None and (earlier := saved.get(key)):
            return schema.model_validate_json(earlier), Usage()
        mine = Usage(provider=usage.provider, mask=usage.mask)
        reply = ask_json(schema, conversations[number], mine)
        if saved is not None:
            saved.set(key, reply.model_dump_json())
        return reply, mine

    pool = ThreadPoolExecutor(settings.AT_ONCE)
    try:
        asked = [pool.submit(ask, number) for number in range(len(conversations))]
        for finished in as_completed(asked):
            reply, mine = finished.result()
            usage.merge(mine)
            done(reply)
        return [future.result()[0] for future in asked]
    finally:
        pool.shutdown(cancel_futures=True)  # after a failure, the remaining parts would be wasted money


def _readable_by(provider: str, messages: list) -> list:
    """Providers attach private data to their replies that the others can't read. Keep the words and tool calls."""
    library = settings.MODELS[provider].library
    return [
        AIMessage(as_text(m.content), tool_calls=m.tool_calls)
        if isinstance(m, AIMessage) and m.response_metadata.get("model_provider", library) != library
        else m
        for m in messages
    ]


START_AGAIN = None


def stream_turn(
    messages: list, usage: Usage, tools: list | None = None, may_use_tools: bool = True
) -> Iterator[str | None]:
    """Yields the reply as it is written, and returns the whole message, which may ask for tools.
    The message goes back to the AI in the next turn, so it keeps its placeholders.

    START_AGAIN means that the provider broke off, and another one now writes the reply from the start.
    """
    order, messages = _in_order(usage), _hidden(messages, usage.mask)

    def words(chunks: Iterator) -> Iterator[str]:
        nonlocal whole
        for chunk in chunks:
            whole = chunk if whole is None else whole + chunk
            if text := as_text(chunk.content):
                yield text

    for provider in order:
        whole, started = None, False
        try:
            model = chat_model(provider)
            if tools:
                # The tools stay listed, because the conversation so far refers to them.
                none = {"type": "none"} if provider == "anthropic" else "none"
                model = model.bind_tools(tools, **({} if may_use_tools else {"tool_choice": none}))
            for text in usage.mask.show_stream(words(model.stream(_readable_by(provider, messages)))):
                started = True
                yield text
            if whole is None:
                raise RuntimeError("The model sent nothing")
            usage.add(whole, provider)
            return whole
        except Exception as error:
            if provider == order[-1]:
                raise
            _failed(provider, error, usage)
            if started:
                yield START_AGAIN
    raise AssertionError("There is always a provider to ask")


def stream_text(messages: list[dict], usage: Usage) -> Iterator[str]:
    """For the accuracy test, which uses one provider at a time and so never starts again."""
    yield from (text for text in stream_turn(messages, usage) if text)
