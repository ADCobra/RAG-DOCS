"""Read scans and photos.

Each scanned page becomes a picture with an invisible text layer on top, which
is what "searchable PDF" means. After that a scan works like any other PDF: it
can be quoted, and the quote can be highlighted on the picture.
"""

import logging
import os
from pathlib import Path

import fitz

from app.parsing import UnreadableDocument, is_text_layer, open_pdf

logger = logging.getLogger(__name__)

IMAGES = ("jpg", "jpeg", "png", "webp", "tif", "tiff")
MAX_SCANNED_PAGES = 20
READ_DPI = 200
PICTURE_DPI = 150


def _languages() -> str | None:
    """English, plus Hindi when its data is installed. None without Tesseract's data."""
    folder = os.getenv("TESSDATA_PREFIX") or fitz.get_tessdata()
    if not folder:
        return None
    os.environ.setdefault("TESSDATA_PREFIX", str(folder))
    found = [code for code in ("eng", "hin") if (Path(folder) / f"{code}.traineddata").exists()]
    return "+".join(found) or None


def _needs_reading(page: fitz.Page) -> bool:
    """A picture without real text. Someone else's text layer doesn't count: it could say anything."""
    spans = [
        span
        for block in page.get_text("dict")["blocks"]
        for line in block.get("lines", [])
        for span in line["spans"]
        if span["text"].strip()
    ]
    return bool(page.get_images() or page.get_drawings()) and all(is_text_layer(span) for span in spans)


def _add_read_page(output: fitz.Document, page: fitz.Page, languages: str) -> None:
    read = fitz.open("pdf", page.get_pixmap(dpi=READ_DPI).pdfocr_tobytes(language=languages))
    for image in read[0].get_images():
        read[0].delete_image(image[0])
    new = output.new_page(width=page.rect.width, height=page.rect.height)
    picture = page.get_pixmap(dpi=PICTURE_DPI).tobytes("jpeg", jpg_quality=75)
    new.insert_image(new.rect, stream=picture)
    if read[0].get_text().strip():
        new.show_pdf_page(new.rect, read, 0)


def make_searchable(file_name: str, content: bytes) -> tuple[bytes, int] | None:
    """The file as a searchable PDF and how many pages were read, or None if it is fine as it is."""
    extension = file_name.rsplit(".", 1)[-1].lower()
    if extension not in ("pdf", *IMAGES):
        return None
    try:
        if extension == "pdf":
            source = open_pdf(content)
        else:
            source = fitz.open("pdf", fitz.open(stream=content, filetype=extension).convert_to_pdf())
        scanned = [page.number for page in source if _needs_reading(page)]
    except UnreadableDocument:
        raise
    except Exception as error:
        raise UnreadableDocument("could not be opened and may be damaged") from error
    if not scanned:
        return None
    if len(scanned) > MAX_SCANNED_PAGES:
        raise UnreadableDocument(f"has more than {MAX_SCANNED_PAGES} scanned pages")
    languages = _languages()
    if not languages:
        logger.error("Tesseract's language data was not found; set TESSDATA_PREFIX")
        raise UnreadableDocument("is a scan, and text recognition is not set up on this server")

    output = fitz.open()
    for page in source:
        if page.number in scanned:
            _add_read_page(output, page, languages)
        else:
            output.insert_pdf(source, from_page=page.number, to_page=page.number)
    return output.tobytes(garbage=3, deflate=True), len(scanned)
