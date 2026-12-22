import logging
import time
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.compare import compare
from app.llm import Usage
from app.parsing import Page, UnreadableDocument, read_pages
from app.review import Side, review

logger = logging.getLogger(__name__)
router = APIRouter()


def read(file: UploadFile) -> list[Page]:
    name = file.filename or "document"
    try:
        return read_pages(name, file.file.read())
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{name}" {error}') from error


def run(work, name: str) -> dict:
    """Run an analysis and add its time and cost."""
    started, usage = time.perf_counter(), Usage()
    try:
        result = work(usage)
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{name}" {error}') from error
    except Exception as error:
        logger.exception("Analysis failed")
        raise HTTPException(502, "The analysis failed") from error
    total_ms = round((time.perf_counter() - started) * 1000)
    return {"result": result, "metrics": {"total_ms": total_ms, **usage.as_dict()}}


@router.post("/text")
def text(file: Annotated[UploadFile, File()]) -> dict:
    """The readable text, for showing files the browser can't display."""
    return {"pages": [{"number": page.number, "text": page.text} for page in read(file)]}


@router.post("/review")
def review_contract(file: Annotated[UploadFile, File()], side: Annotated[Side, Form()]) -> dict:
    pages = read(file)
    return run(lambda usage: review(pages, side, usage), file.filename or "document")


@router.post("/compare")
def compare_contracts(
    old: Annotated[UploadFile, File()], new: Annotated[UploadFile, File()], side: Annotated[Side, Form()]
) -> dict:
    old_pages, new_pages = read(old), read(new)
    return run(lambda usage: compare(old_pages, new_pages, side, usage), new.filename or "document")
