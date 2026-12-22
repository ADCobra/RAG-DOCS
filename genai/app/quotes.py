"""Check that text the model claims to quote is really in the document."""

import unicodedata

from app.parsing import Page

MIN_LENGTH = 12
_SAME = str.maketrans(
    {"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-"}
)


def _compact(text: str) -> tuple[str, list[int]]:
    """Lower-case text without spaces, and where each character came from.

    Line breaks and spacing differ between a PDF and a quote of it, so
    comparing without them avoids rejecting honest quotes.
    """
    characters, origins = [], []
    for position, original in enumerate(text):
        for character in unicodedata.normalize("NFKC", original).translate(_SAME).lower():
            if not character.isspace() and character != "\u00ad":
                characters.append(character)
                origins.append(position)
    return "".join(characters), origins


def locate(quote: str, pages: list[Page]) -> tuple[int | None, str] | None:
    """The page number and exact wording of a quote, or None if it isn't in the document."""
    wanted, _ = _compact(quote.strip().strip("\"'\u201c\u201d"))
    if len(wanted) < MIN_LENGTH:
        return None
    for page in pages:
        text, origins = _compact(page.text)
        start = text.find(wanted)
        if start >= 0:
            return page.number, page.text[origins[start] : origins[start + len(wanted) - 1] + 1]
    return None
