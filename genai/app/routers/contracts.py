import base64
import logging
import time
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from app import jobs, records
from app.across import ask_across
from app.compare import compare
from app.explain import explain_clauses
from app.guard import warnings
from app.kinds import KindName, Language, Side
from app.law import check_law
from app.letters import draft_email
from app.llm import Usage
from app.outline import outline
from app.parsing import Page, UnreadableDocument, read_pages, without_invisible_characters
from app.report import Report, as_docx, as_pdf
from app.review import check_length, review
from app.rules import MAX_RULES, full_review
from app.scans import make_searchable
from app.speech import say, write_script

logger = logging.getLogger(__name__)
router = APIRouter()

Upload = Annotated[UploadFile, File()]
SideField = Annotated[Side, Form()]
KindField = Annotated[KindName, Form()]
LanguageField = Annotated[Language, Form()]
Rules = TypeAdapter(list[Annotated[str, Field(min_length=1, max_length=300)]])


def parse_rules(rules: str) -> list[str]:
    try:
        return Rules.validate_json(rules)[:MAX_RULES]
    except ValidationError as error:
        raise HTTPException(422, "The rules are not valid") from error


def read(file: UploadFile) -> list[Page]:
    name = file.filename or "document"
    try:
        return read_pages(name, file.file.read())
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{name}" {error}') from error


def run(work, name: str, *documents: list[Page]) -> dict:
    """Run an analysis of these documents and add its time and cost."""
    started, usage = time.perf_counter(), Usage.about(*documents)
    try:
        result = work(usage)
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{name}" {error}') from error
    except Exception as error:
        logger.exception("Analysis failed")
        raise HTTPException(502, "The analysis failed") from error
    total_ms = round((time.perf_counter() - started) * 1000)
    return {"result": result, "metrics": {"total_ms": total_ms, **usage.as_dict()}}


@router.post("/prepare")
def prepare(file: Upload) -> Response:
    """A scan or photo as a searchable PDF, or 204 when the file can be used as it is."""
    name = file.filename or "document"
    try:
        made = make_searchable(name, file.file.read())
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{name}" {error}') from error
    if not made:
        return Response(status_code=204)
    content, pages = made
    return Response(content, media_type="application/pdf", headers={"X-Scanned-Pages": str(pages)})


@router.post("/text")
def text(file: Upload) -> dict:
    """The readable text, for showing files the browser can't display."""
    return {"pages": [{"number": page.number, "text": page.text} for page in read(file)]}


@router.post("/outline")
def outline_contract(file: Upload, document_id: Annotated[str, Form()] = "") -> dict:
    """Its kind, parties and dates. With a document id, the dates also go into the timeline."""
    pages = read(file)
    done = run(lambda usage: outline(pages, usage), file.filename or "document", pages)
    if document_id and not records.save_outline(document_id, done["result"]):
        logger.warning(
            "Document %s is not in the database, so its dates are not in the timeline", document_id
        )
    return done


@router.post("/review")
def review_contract(
    file: Upload,
    side: SideField,
    kind: KindField = "services",
    language: LanguageField = "en",
    rules: Annotated[str, Form(description="A JSON list")] = "[]",
) -> dict:
    wanted, pages = parse_rules(rules), read(file)
    return run(
        lambda usage: full_review(pages, wanted, side, usage, kind, language),
        file.filename or "document",
        pages,
    )


@router.post("/review/jobs", status_code=202)
def start_review(
    file: Upload,
    side: SideField,
    user_id: Annotated[str, Form()],
    chat_id: Annotated[str, Form()],
    document_id: Annotated[str, Form()],
    kind: KindField = "services",
    language: LanguageField = "en",
    rules: Annotated[str, Form(description="A JSON list")] = "[]",
) -> dict:
    """Put a review in the queue. A file that can't be reviewed is refused here, not in the background."""
    wanted, pages = parse_rules(rules), read(file)
    try:
        check_length(pages)
    except UnreadableDocument as error:
        raise HTTPException(422, f'"{file.filename}" {error}') from error
    about = {"user_id": user_id, "chat_id": chat_id, "document_id": document_id}
    try:
        job = jobs.submit(pages, wanted, side=side, kind=kind, language=language, **about)
    except Exception as error:
        logger.exception("Could not queue a review")
        raise HTTPException(503, "The review could not be queued") from error
    return {"job": job}


@router.post("/explain")
def explain_contract(
    file: Upload, side: SideField, kind: KindField = "services", language: LanguageField = "en"
) -> dict:
    pages = read(file)
    return run(
        lambda usage: {"clauses": explain_clauses(pages, side, usage, kind, language)},
        file.filename or "document",
        pages,
    )


@router.post("/law")
def law(file: Upload, side: SideField, kind: KindField = "services", language: LanguageField = "en") -> dict:
    """Compare a contract with the sections of Indian law that matter for its kind."""
    pages = read(file)
    return run(
        lambda usage: check_law(pages, side, usage, kind, language), file.filename or "document", pages
    )


@router.post("/compare")
def compare_contracts(
    old: Upload,
    new: Upload,
    side: SideField,
    kind: KindField = "services",
    language: LanguageField = "en",
) -> dict:
    old_pages, new_pages = read(old), read(new)
    return run(
        lambda usage: compare(old_pages, new_pages, side, usage, kind, language),
        new.filename or "document",
        old_pages,
        new_pages,
    )


class EmailRequest(BaseModel):
    document_id: str = ""  # to hide the people in this contract from the AI
    findings: list[dict] = Field(min_length=1, max_length=60)
    side: Side
    kind: KindName = "services"


@router.post("/email")
def email(request: EmailRequest) -> dict:
    def work(usage: Usage) -> dict:
        usage.mask = records.mask_of("document_id", request.document_id)
        return draft_email(request.findings, request.side, usage, request.kind)

    return run(work, "The email")


class SpokenRequest(BaseModel):
    findings: list[dict] = Field(max_length=60)
    side: Side
    kind: KindName = "services"
    language: Language = "hi"


@router.post("/spoken")
def spoken(request: SpokenRequest) -> dict:
    """The findings as a short text to be heard, and the same as a voice note (Ogg with Opus, in base64)."""

    def work(usage: Usage) -> dict:
        text = write_script(request.findings, request.side, usage, request.kind, request.language)
        note = say(text, usage)
        return {"text": text, "audio": base64.b64encode(note).decode() if note else None}

    return run(work, "The voice note", [Page(" ".join(str(f.get("quote", "")) for f in request.findings))])


@router.post("/report/{format}")
def report(format: Literal["docx", "pdf"], request: Report) -> Response:
    if format == "pdf":
        return Response(as_pdf(request), media_type="application/pdf")
    media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return Response(as_docx(request), media_type=media_type)


class AcrossRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    document_ids: list[str] = Field(min_length=1, max_length=40)


@router.post("/across")
def across(request: AcrossRequest) -> dict:
    return run(lambda usage: {"rows": ask_across(request.question, request.document_ids, usage)}, "Search")


class TermsRequest(BaseModel):
    text: str = Field(min_length=200, max_length=400_000)
    language: Language = "en"


@router.post("/terms")
def terms(request: TermsRequest) -> dict:
    """Review a website's terms for the browser extension."""
    pages = [without_invisible_characters(Page(request.text))]

    def work(usage: Usage) -> dict:
        found = review(pages, "customer", usage, "terms", request.language)
        return found | {"warnings": warnings(pages)}

    return run(work, "The page", pages)
