"""Turn the sample contracts into the PDFs that the app offers: uv run python -m samples.build"""

import html
import re
from pathlib import Path

import fitz

HERE = Path(__file__).parent
OUTPUT = HERE.parent.parent / "backend" / "samples"

CSS = """
body { font-family: serif; font-size: 10.5pt; line-height: 1.45; }
h1 { font-family: sans-serif; font-size: 19pt; margin: 0 0 4pt; }
h2 { font-family: sans-serif; font-size: 11.5pt; margin: 14pt 0 3pt; }
p { margin: 0 0 7pt; }
"""


def render(markdown: str) -> bytes:
    document = fitz.open()
    pages = markdown.strip().split("\n---\n")
    for number, text in enumerate(pages, start=1):
        blocks = []
        for i, block in enumerate(text.strip().split("\n\n")):
            tag = "h1" if number == 1 and i == 0 else "h2" if re.fullmatch(r"\d+\. .{1,60}", block) else "p"
            blocks.append(f"<{tag}>{html.escape(block)}</{tag}>")
        page = document.new_page()
        spare, _ = page.insert_htmlbox((72, 72, 523, 770), "".join(blocks), css=CSS, scale_low=1)
        assert spare >= 0, f"Page {number} is too long"
        page.insert_text((280, 805), f"Page {number} of {len(pages)}", fontsize=8.5)
    document.subset_fonts()
    return document.tobytes(garbage=4, deflate=True, no_new_id=True)


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True)
    for source in sorted(HERE.glob("*.md")):
        (OUTPUT / f"{source.stem}.pdf").write_bytes(render(source.read_text()))
        print("wrote", source.stem)
