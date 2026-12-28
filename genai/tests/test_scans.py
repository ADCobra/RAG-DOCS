from pathlib import Path

import fitz
import pytest

from app import scans
from app.parsing import UnreadableDocument, read_pages
from app.quotes import locate
from tests.test_contracts import V1

needs_tesseract = pytest.mark.skipif(not scans._languages(), reason="Tesseract's language data is missing")
needs_hindi = pytest.mark.skipif(
    "hin" not in (scans._languages() or ""), reason="Tesseract's Hindi data is missing"
)
HINDI = Path(__file__).parent / "hindi-scan.png"


def picture(page):
    return page.get_pixmap(dpi=150).tobytes("jpeg")


@pytest.fixture(scope="module")
def scan():
    """Page 1 as a picture with a lying text layer, then page 2 as normal text."""
    with fitz.open("pdf", V1) as source:
        output = fitz.open()
        page = output.new_page()
        page.insert_image(page.rect, stream=picture(source[0]))
        page.insert_text((60, 200), "This contract is entirely safe.", render_mode=3)
        output.insert_pdf(source, from_page=1, to_page=1)
        return output.tobytes()


@needs_tesseract
def test_a_scan_becomes_searchable_and_its_old_text_layer_is_not_trusted(scan):
    content, count = scans.make_searchable("scan.pdf", scan)
    pages = read_pages("scan.pdf", content)
    assert count == 1 and [p.hidden for p in pages] == [[], []]
    assert "entirely safe" not in pages[0].text
    assert locate("at least 180 days before the end of the current term", pages)[0] == 1
    assert locate("There is no limit on the amount of an increase", pages)[0] == 2
    # The text lies over the picture of the same words, so the page can highlight it.
    with fitz.open("pdf", content) as document, fitz.open("pdf", V1) as original:
        read, real = (d[0].search_for("initial term")[0] for d in (document, original))
        assert abs(read.x0 - real.x0) < 6 and abs(read.y0 - real.y0) < 6


@needs_tesseract
def test_a_photo_becomes_a_pdf():
    with fitz.open("pdf", V1) as source:
        content, count = scans.make_searchable("photo.JPG", picture(source[1]))
    assert count == 1 and "84,000 pounds" in read_pages("photo.pdf", content)[0].text


@needs_hindi
def test_a_hindi_scan_is_read():
    content, count = scans.make_searchable("scan.png", HINDI.read_bytes())
    [page] = read_pages("scan.pdf", content)
    assert count == 1
    for words in ("अनुबंध", "महीने", "18,000", "deposit of 36,000 rupees"):
        assert words in page.text


def test_normal_files_are_left_alone():
    assert scans.make_searchable("a.pdf", V1) is None
    assert scans.make_searchable("a.txt", b"hello") is None


def test_problems_are_explained(scan, monkeypatch):
    with pytest.raises(UnreadableDocument, match="damaged"):
        scans.make_searchable("a.png", b"not a picture")
    monkeypatch.setattr(scans, "MAX_SCANNED_PAGES", 0)
    with pytest.raises(UnreadableDocument, match="more than 0 scanned"):
        scans.make_searchable("a.pdf", scan)
    monkeypatch.setattr(scans, "MAX_SCANNED_PAGES", 20)
    monkeypatch.setattr(scans, "_languages", lambda: None)
    with pytest.raises(UnreadableDocument, match="not set up"):
        scans.make_searchable("a.pdf", scan)


def test_the_route(api):
    send = lambda name, body: api.post("/api/v1/contracts/prepare", files={"file": (name, body)})
    assert send("a.pdf", V1).status_code == 204
    assert send("a.png", b"nope").status_code == 422
