import json
import logging
from collections.abc import Iterator

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from app.agent import answer_steps
from app.schemas import AskRequest

logger = logging.getLogger(__name__)
router = APIRouter()


def as_lines(request: AskRequest) -> Iterator[str]:
    """One JSON event per line. The status is already sent, so a failure has to be an event too."""
    try:
        for event in answer_steps(request):
            yield json.dumps(event) + "\n"
    except Exception:
        logger.exception("Answering failed for chat %s", request.chat_id)
        yield json.dumps({"type": "error"}) + "\n"


@router.post("/ask")
def ask(request: AskRequest) -> StreamingResponse:
    return StreamingResponse(as_lines(request), media_type="application/x-ndjson")
