"""Check that text the model claims to quote is really in the document."""

from __future__ import annotations

import re
import unicodedata
from array import array
from functools import lru_cache
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.parsing import Page

MIN_LENGTH = 12
# Where an AI joins two passages into one quote: at "..." or between sentences.
_JOINT = re.compile(r"\s*(?:\[?(?:\.{3}|\u2026)\]?)\s*|(?<=[.;!?\u0964])\s+")
_SAME = str.maketrans(
    {"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-"}
)


@lru_cache(maxsize=4096)
def _plain(original: str) -> str:
    """What one character becomes. Remembered, because a long contract has only about 100 different ones."""
    changed = unicodedata.normalize("NFKC", original).translate(_SAME).lower()
    return "".join(c for c in changed if not c.isspace() and c != "\u00ad")


def compact_with_origins(text: str) -> tuple[str, array]:
    """Lower-case text without spaces, and where each character came from.

    Line breaks and spacing differ between a PDF and a quote of it, so
    comparing without them avoids rejecting honest quotes.
    """
    pieces = [_plain(original) for original in text]
    origins = array("I", (position for position, piece in enumerate(pieces) for _ in piece))
    return "".join(pieces), origins


def compact(text: str) -> str:
    """Text reduced to what matters when comparing two copies of it."""
    return "".join(map(_plain, text))


def locate(quote: str, pages: list[Page]) -> tuple[int | None, str] | None:
    """The page number and exact wording of a quote, or None if it isn't in the document."""
    wanted = compact(quote.strip().strip("\"'\u201c\u201d"))
    if len(wanted) < MIN_LENGTH:
        return None
    for page in pages:
        text, origins = page.compact
        start = text.find(wanted)
        if start >= 0:
            return page.number, page.text[origins[start] : origins[start + len(wanted) - 1] + 1]
    return None


def locate_all(quote: str, pages: list[Page]) -> list[tuple[int | None, str]]:
    """Every place that a quote was taken from. Empty when any part of it isn't in the document.

    An AI often joins sentences from different clauses into one quote. Each of them must be real.
    """
    if whole := locate(quote, pages):
        return [whole]
    # A sentence may have been cut short and closed with a full stop of the AI's own.
    parts = [part for part in _JOINT.split(quote.strip()) if part]
    places = [locate(part, pages) or locate(part.rstrip(" \"'\u201c\u201d.;\u0964"), pages) for part in parts]
    return list(dict.fromkeys(places)) if places and all(places) else []
