import logging
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app import store
from app.parsing import UnreadableDocument, parse
from app.schemas import DeleteResponse, UploadResponse

logger = logging.getLogger(__name__)
router = APIRouter()

# Plain `def` routes: FastAPI runs them in a thread pool, so slow Pinecone calls
# don't hold up other requests.


@router.post("/upload")
def upload(
    files: Annotated[list[UploadFile], File()],
    document_ids: Annotated[list[str], Form()],
    chat_id: Annotated[str, Form()],
    user_id: Annotated[str, Form()],
) -> UploadResponse:
    if len(files) != len(document_ids):
        raise HTTPException(422, "Each file needs one document id")

    # Parse everything first so one bad file doesn't leave a half-indexed chat.
    parsed = []
    for file, document_id in zip(files, document_ids):
        name = file.filename or "document"
        try:
            parsed.append((name, document_id, parse(name, file.file.read())))
        except UnreadableDocument as error:
            raise HTTPException(422, f'"{name}" {error}') from error

    try:
        for name, document_id, chunks in parsed:
            store.add_chunks(
                chunks, chat_id=chat_id, user_id=user_id, document_id=document_id, file_name=name
            )
    except Exception:
        logger.exception("Indexing failed for chat %s", chat_id)
        try:
            store.delete_where("chat_id", chat_id)
        except Exception:
            logger.exception("Could not remove partial vectors for chat %s", chat_id)
        raise HTTPException(502, "Could not index the documents")
    return UploadResponse(chunks=sum(len(chunks) for _, _, chunks in parsed))


@router.delete("/delete/{chat_id}")
def delete_chat(chat_id: str) -> DeleteResponse:
    return DeleteResponse(deleted=store.delete_where("chat_id", chat_id))


@router.delete("/user-delete/{user_id}")
def delete_user(user_id: str) -> DeleteResponse:
    return DeleteResponse(deleted=store.delete_where("user_id", user_id))
