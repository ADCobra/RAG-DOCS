"""Turn an uploaded file into chunks that know which page they came from."""

from dataclasses import dataclass
from io import BytesIO

import fitz
from docx import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.settings import CHUNK_OVERLAP, CHUNK_SIZE


class UnreadableDocument(ValueError):
    """The file can't be used; the message is safe to show to the user."""


@dataclass
class Page:
    text: str
    number: int | None = None  # 1-based; None for formats without fixed pages


@dataclass
class Chunk:
    text: str
    page: int | None = None


_splitter = RecursiveCharacterTextSplitter(
    chunk_size=CHUNK_SIZE, chunk_overlap=CHUNK_OVERLAP, separators=["\n\n", "\n", " ", ""]
)


# Without this, PDFs return ligatures such as "\ufb01" as one character and searches for "fi" miss.
_PDF_FLAGS = fitz.TEXTFLAGS_TEXT & ~fitz.TEXT_PRESERVE_LIGATURES


def _pdf_pages(content: bytes) -> list[Page]:
    with fitz.open(stream=content, filetype="pdf") as doc:
        if doc.needs_pass:
            raise UnreadableDocument("is password protected")
        return [Page(page.get_text(flags=_PDF_FLAGS), number) for number, page in enumerate(doc, start=1)]


def _docx_text(content: bytes) -> str:
    """Paragraphs and tables, in the order they appear in the document."""
    parts = []
    for block in Document(BytesIO(content)).iter_inner_content():
        if hasattr(block, "rows"):
            parts.extend(" | ".join(cell.text.strip() for cell in row.cells) for row in block.rows)
        else:
            parts.append(block.text)
    return "\n".join(parts)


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
            pages = [Page(_docx_text(content) if extension == "docx" else _decode(content))]
    except UnreadableDocument:
        raise
    except Exception as error:
        raise UnreadableDocument("could not be opened and may be damaged") from error
    if not any(page.text.strip() for page in pages):
        raise UnreadableDocument("has no readable text (scanned documents are not supported)")
    return pages


def parse(file_name: str, content: bytes) -> list[Chunk]:
    # Splitting page by page keeps every chunk on exactly one page, so a
    # citation can never point at the wrong one.
    return [
        Chunk(text, page.number)
        for page in read_pages(file_name, content)
        for text in _splitter.split_text(page.text)
        if text.strip()
    ]
