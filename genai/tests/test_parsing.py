from io import BytesIO

import fitz
import pytest
from docx import Document

from app.parsing import UnreadableDocument, parse


def make_docx(paragraphs, table=None):
    document = Document()
    for text in paragraphs:
        document.add_paragraph(text)
    if table:
        grid = document.add_table(rows=len(table), cols=len(table[0]))
        for r, row in enumerate(table):
            for c, text in enumerate(row):
                grid.cell(r, c).text = text
    buffer = BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def make_pdf(pages):
    document = fitz.open()
    for text in pages:
        document.new_page().insert_textbox((50, 50, 550, 800), text)
    return document.tobytes()


def test_every_pdf_chunk_is_labelled_with_its_own_page():
    pages = [f"PAGE{n} " + f"word{n} " * 300 for n in range(1, 7)]
    chunks = parse("a.pdf", make_pdf(pages))
    assert {c.page for c in chunks} == {1, 2, 3, 4, 5, 6}
    for chunk in chunks:
        assert f"word{chunk.page}" in chunk.text


def test_blank_pdf_pages_keep_later_numbers_right():
    [chunk] = parse("a.pdf", make_pdf(["", "", "hello"]))
    assert chunk.page == 3


# One long paragraph, and many of them, both crashed the first version.
@pytest.mark.parametrize("count", [1, 3, 12])
def test_docx_of_any_length(count):
    chunks = parse("a.docx", make_docx(["hello world " * 60] * count))
    assert chunks and all(c.page is None for c in chunks)


def test_docx_tables_are_read():
    chunks = parse("a.docx", make_docx(["Intro"], [["Plan", "Price"], ["Pro", "$12"]]))
    assert "Pro | $12" in chunks[0].text


def test_txt_that_is_not_utf8():
    assert parse("a.txt", "café".encode("latin-1"))[0].text == "café"


@pytest.mark.parametrize(
    "name, content, reason",
    [
        ("a.md", b"# hi", "not a PDF"),
        ("a.pdf", b"not a pdf", "could not be opened"),
        ("a.docx", b"not a docx", "could not be opened"),
        ("a.txt", b"  \n ", "no readable text"),
        ("scan.pdf", make_pdf([""]), "no readable text"),
    ],
)
def test_unusable_files_are_explained(name, content, reason):
    with pytest.raises(UnreadableDocument, match=reason):
        parse(name, content)
