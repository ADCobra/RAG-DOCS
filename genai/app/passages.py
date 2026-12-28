"""Cut a contract into short passages, the units that our own small model reads.

Training and the app use the same code, so the model meets the same kind of text in both.
"""

import re

SHORTEST, LONGEST = 200, 1000  # characters
# After a finished sentence or part, or at an empty line.
_BREAK = re.compile(r"(?<=[.;:])\s+(?=[A-Z0-9(\"\u201c])|\n\s*\n")


def split_passages(text: str) -> list[tuple[int, int]]:
    """Start and end of each passage. Together they cover the text, apart from the space between them."""
    spans, start = [], 0
    breaks = [(found.start(), found.end()) for found in _BREAK.finditer(text)] + [(len(text), len(text))]
    for end, following in breaks:
        while end - start > LONGEST:
            cut = text.rfind(" ", start + SHORTEST, start + LONGEST)
            cut = cut if cut > 0 else start + LONGEST
            spans.append((start, cut))
            start = cut
        # Short pieces, such as headings and "1.2", stay with what follows.
        if end - start >= SHORTEST or following == len(text):
            spans.append((start, end))
            start = following
    return [(a, b) for a, b in spans if re.search(r"\w", text[a:b])]
