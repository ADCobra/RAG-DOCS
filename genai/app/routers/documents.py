import logging
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app import records, store
from app.parsing import Chunk, UnreadableDocument, read_pages, split_pages
from app.privacy import Mask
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
    parsed, total = [], 0
    for file, document_id in zip(files, document_ids):
        name = file.filename or "document"
        try:
            parsed.append((name, document_id, read_pages(name, file.file.read())))
        except UnreadableDocument as error:
            raise HTTPException(422, f'"{name}" {error}') from error

    # Shared by the whole upload, so that a person has the same placeholder in every version.
    mask = Mask.of(*(pages for _, _, pages in parsed))
    try:
        for position, (name, document_id, pages) in enumerate(parsed):
            about = {"chat_id": chat_id, "user_id": user_id, "document_id": document_id, "file_name": name}
            chunks = [Chunk(mask.hide(chunk.text), chunk.page) for chunk in split_pages(pages)]
            store.add_chunks(chunks, **about | {"file_name": mask.hide(name)})
            records.save_contract(pages, position=position, hidden=mask.values, **about)
            total += len(chunks)
    except Exception:
        logger.exception("Indexing failed for chat %s", chat_id)
        try:
            store.delete_where("chat_id", chat_id)
            records.delete_contracts("chat_id", chat_id)
        except Exception:
            logger.exception("Could not remove partial records for chat %s", chat_id)
        raise HTTPException(502, "Could not index the documents")
    return UploadResponse(chunks=total)


@router.delete("/delete/{chat_id}")
def delete_chat(chat_id: str) -> DeleteResponse:
    deleted = store.delete_where("chat_id", chat_id)
    records.delete_contracts("chat_id", chat_id)
    return DeleteResponse(deleted=deleted)


@router.delete("/user-delete/{user_id}")
def delete_user(user_id: str) -> DeleteResponse:
    deleted = store.delete_where("user_id", user_id)
    records.delete_contracts("user_id", user_id)
    return DeleteResponse(deleted=deleted)
