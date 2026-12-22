"""Every call to the language model, with its token use and cost recorded."""

import os
from collections.abc import Iterator
from dataclasses import dataclass
from functools import lru_cache

from langchain.chat_models import init_chat_model
from pydantic import BaseModel

from app import settings

# US dollars per million tokens for gemini-3.1-flash-lite. Set these when changing GEMINI_MODEL.
INPUT_PRICE = float(os.getenv("INPUT_PRICE_PER_MILLION", "0.25"))
OUTPUT_PRICE = float(os.getenv("OUTPUT_PRICE_PER_MILLION", "1.50"))


@dataclass
class Usage:
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, message) -> None:
        self.calls += 1
        counts = getattr(message, "usage_metadata", None) or {}
        self.input_tokens += counts.get("input_tokens", 0)
        self.output_tokens += counts.get("output_tokens", 0)

    @property
    def cost_usd(self) -> float:
        return round((self.input_tokens * INPUT_PRICE + self.output_tokens * OUTPUT_PRICE) / 1e6, 6)

    def as_dict(self) -> dict:
        return {
            "calls": self.calls,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "cost_usd": self.cost_usd,
        }


@lru_cache
def chat_model():
    return init_chat_model(
        f"google_genai:{settings.gemini_model()}", temperature=0.2, max_tokens=8192, timeout=90
    )


def as_text(content) -> str:
    """Gemini 3.x returns a list of typed blocks instead of a plain string."""
    if isinstance(content, list):
        return "".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in content)
    return str(content)


def ask_json[T: BaseModel](schema: type[T], messages: list[dict], usage: Usage) -> T:
    reply = chat_model().with_structured_output(schema, include_raw=True).invoke(messages)
    usage.add(reply["raw"])
    if reply["parsed"] is None:
        raise ValueError(f"The model's reply did not match {schema.__name__}") from reply["parsing_error"]
    return reply["parsed"]


def stream_text(messages: list[dict], usage: Usage) -> Iterator[str]:
    total = None
    for chunk in chat_model().stream(messages):
        total = chunk if total is None else total + chunk
        if text := as_text(chunk.content):
            yield text
    usage.add(total)
