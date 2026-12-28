"""Negotiation practice. The backend keeps the talk, and sends all of it each time."""

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app import practice, records
from app.kinds import KindName, Language, Side
from app.llm import Usage
from app.routers.contracts import run

router = APIRouter()


class About(BaseModel):
    document_id: str  # to hide the people in this contract from the AI
    side: Side
    kind: KindName = "services"
    language: Language = "en"
    level: practice.Level = "normal"

    def usage(self, usage: Usage) -> Usage:
        usage.mask = records.mask_of("document_id", self.document_id)
        return usage


class Start(About):
    findings: list[dict] = Field(min_length=1, max_length=60)


class Message(BaseModel):
    role: Literal["user", "other"]
    text: str = Field(max_length=4000)


class Talk(About):
    brief: dict
    points: list[dict] = Field(min_length=1)
    messages: Annotated[list[Message], Field(min_length=1, max_length=2 * practice.MAX_TURNS + 1)]


def said(talk: Talk) -> list[dict]:
    return [message.model_dump() for message in talk.messages]


@router.post("/start")
def start(request: Start) -> dict:
    about = (request.kind, request.language, request.level)
    return run(
        lambda usage: practice.start(request.findings, request.side, request.usage(usage), *about),
        "The practice",
    )


@router.post("/answer")
def answer(talk: Talk) -> dict:
    about = (talk.kind, talk.language, talk.level)
    return run(
        lambda usage: practice.answer(
            talk.brief, talk.points, said(talk), talk.side, talk.usage(usage), *about
        ),
        "The practice",
    )


@router.post("/finish")
def finish(talk: Talk) -> dict:
    return run(
        lambda usage: practice.finish(
            talk.brief, talk.points, said(talk), talk.side, talk.usage(usage), talk.kind, talk.language
        ),
        "The practice",
    )
