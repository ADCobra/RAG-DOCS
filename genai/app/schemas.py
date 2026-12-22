from typing import Literal

from pydantic import BaseModel, Field


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AskRequest(BaseModel):
    chat_id: str
    question: str = Field(min_length=1, max_length=5000)
    history: list[HistoryMessage] = []


class Source(BaseModel):
    number: int  # the N in the answer's [N] marker
    document_id: str
    file_name: str
    page: int | None = None  # 1-based; only PDFs have fixed pages
    snippet: str


class UploadResponse(BaseModel):
    success: bool = True
    chunks: int


class DeleteResponse(BaseModel):
    success: bool = True
    deleted: int
