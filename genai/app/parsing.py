"""Turn an uploaded file into chunks that know which page they came from."""

import re
from array import array
from dataclasses import dataclass, field
from functools import cached_property
from io import BytesIO

import fitz
from docx import Document
from docx.shared import RGBColor
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.quotes import compact_with_origins
from app.settings import CHUNK_OVERLAP, CHUNK_SIZE


class UnreadableDocument(ValueError):
    """The file can't be used; the message is safe to show to the user."""


@dataclass
class Page:
    text: str
    number: int | None = None  # 1-based; None for formats without fixed pages
    hidden: list[str] = field(default_factory=list)  # text that a reader can't see, left out of `text`

    @cached_property
    def compact(self) -> tuple[str, array]:
        """For finding quotes. Kept with the page, because a review looks up hundreds of quotes in it."""
        return compact_with_origins(self.text)


@dataclass
class Chunk:
    text: str
    page: int | None = None


_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE, chunk_overlap=CHUNK_OVERLAP, separators=["\n\n", "\n", " ", ""]
)


# Without this, PDFs return ligatures such as "\ufb01" as one character and searches for "fi" miss.
_PDF_FLAGS = fitz.TEXTFLAGS_TEXT & ~fitz.TEXT_PRESERVE_LIGATURES


TINY = 3  # points; nobody can read text this small
INK_DPI = 50
MIN_CONTRAST = 24  # out of 255

# Characters with no visible form. Joiners (\u200c, \u200d) stay, because Hindi needs them.
_INVISIBLE = re.compile("[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\ufeff\U000e0000-\U000e007f]")


def without_invisible_characters(page: Page) -> Page:
    # "Tag" characters can spell out a whole message that no program displays.
    message = "".join(chr(ord(c) - 0xE0000) for c in page.text if 0xE0020 <= ord(c) <= 0xE007E)
    page.text = _INVISIBLE.sub("", page.text)
    if message.strip():
        page.hidden.append(message)
    return page


def _spans(page: fitz.Page) -> list[list[dict]]:
    blocks = page.get_text("dict", flags=_PDF_FLAGS)["blocks"]
    return [line["spans"] for block in blocks for line in block.get("lines", [])]


def is_text_layer(span: dict) -> bool:
    """Drawn with neither fill nor outline, as text recognition does over a scan."""
    return not span["char_flags"] & (fitz.mupdf.FZ_STEXT_FILLED | fitz.mupdf.FZ_STEXT_STROKED)


def _read_page(page: fitz.Page, number: int) -> Page:
    """The page's text, minus anything that leaves no visible mark on the page.

    Comparing with the drawn page catches every trick at once: white text, text
    behind a box, transparent text and text outside the page.
    """
    lines = _spans(page)
    spans = [span for line in lines for span in line if span["text"].strip()]
    if not spans:
        return Page(page.get_text(flags=_PDF_FLAGS), number)
    # On a scan every span is an invisible layer over the picture. Next to normal text, it is a trick.
    scan = all(is_text_layer(span) for span in spans)
    drawn = page.get_pixmap(dpi=INK_DPI, colorspace=fitz.csGRAY)
    scale = INK_DPI / 72

    def visible(span: dict) -> bool:
        if span["size"] < TINY or (is_text_layer(span) and not scan):
            return False
        box = fitz.Rect(span["bbox"]) * page.rotation_matrix * scale
        box = fitz.IRect(box) & fitz.IRect(0, 0, drawn.width, drawn.height)
        if box.is_empty:
            return False
        rows = [
            drawn.samples_mv[y * drawn.stride + box.x0 : y * drawn.stride + box.x1]
            for y in range(box.y0, box.y1)
        ]
        return max(map(max, rows)) - min(map(min, rows)) >= MIN_CONTRAST

    hidden = {id(span) for span in spans if not visible(span)}
    if not hidden:
        return Page(page.get_text(flags=_PDF_FLAGS), number)
    text = "\n".join("".join(s["text"] for s in line if id(s) not in hidden) for line in lines)
    secret = " ".join(s["text"].strip() for s in spans if id(s) in hidden)
    return Page(text, number, [secret])


def open_pdf(content: bytes) -> fitz.Document:
    document = fitz.open(stream=content, filetype="pdf")
    if document.needs_pass:
        raise UnreadableDocument("is password protected")
    return document


def _pdf_pages(content: bytes) -> list[Page]:
    with open_pdf(content) as document:
        return [_read_page(page, number) for number, page in enumerate(document, start=1)]


def _hidden_run(run) -> bool:
    font = run.font
    white = font.color is not None and font.color.rgb == RGBColor(255, 255, 255)
    return bool(font.hidden or white or (font.size and font.size.pt < TINY))


def _docx_page(content: bytes) -> Page:
    """Paragraphs and tables, in the order they appear in the document."""
    hidden: list[str] = []

    def read(paragraph) -> str:
        secret = [run for run in paragraph.runs if run.text.strip() and _hidden_run(run)]
        if not secret:
            return paragraph.text
        hidden.append("".join(run.text for run in secret))
        return "".join(run.text for run in paragraph.runs if not _hidden_run(run))

    parts = []
    for block in Document(BytesIO(content)).iter_inner_content():
        if hasattr(block, "rows"):
            for row in block.rows:
                cells = ["\n".join(read(p) for p in cell.paragraphs).strip() for cell in row.cells]
                parts.append(" | ".join(cells))
        else:
            parts.append(read(block))
    return Page("\n".join(parts), None, hidden)


def _decode(content: bytes) -> str:
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        return content.decode("utf-16", errors="replace")
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError:
        return content.decode("cp1252", errors="replace")


def read_pages(file_name: str, content: bytes) -> list[Page]:
    extension = file_name.rsplit(".", 1)[-1].lower()
    if extension not in ("pdf", "docx", "txt"):
        raise UnreadableDocument("is not a PDF, DOCX or TXT file")
    try:
        if extension == "pdf":
            pages = _pdf_pages(content)
        else:
            pages = [_docx_page(content) if extension == "docx" else Page(_decode(content))]
    except UnreadableDocument:
        raise
    except Exception as error:
        raise UnreadableDocument("could not be opened and may be damaged") from error
    pages = [without_invisible_characters(page) for page in pages]
    if not any(page.text.strip() for page in pages):
        raise UnreadableDocument("has no readable text")
    return pages


def split_pages(pages: list[Page]) -> list[Chunk]:
    # Splitting page by page keeps every chunk on exactly one page, so a
    # citation can never point at the wrong one.
    return [
        Chunk(text, page.number) for page in pages for text in _splitter.split_text(page.text) if text.strip()
    ]


def parse(file_name: str, content: bytes) -> list[Chunk]:
    return split_pages(read_pages(file_name, content))
