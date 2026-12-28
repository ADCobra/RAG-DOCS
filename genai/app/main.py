from fastapi import Depends, FastAPI

from app.auth import require_token
from app.routers import contracts, documents, messages, practice, records

app = FastAPI(title="Contract GenAI service")


@app.get("/health")
def health():
    return {"status": "ok"}


protected = [Depends(require_token)]
app.include_router(documents.router, prefix="/api/v1/documents", tags=["documents"], dependencies=protected)
app.include_router(messages.router, prefix="/api/v1/message", tags=["message"], dependencies=protected)
app.include_router(contracts.router, prefix="/api/v1/contracts", tags=["contracts"], dependencies=protected)
app.include_router(practice.router, prefix="/api/v1/practice", tags=["practice"], dependencies=protected)
app.include_router(records.router, prefix="/api/v1/records", tags=["records"], dependencies=protected)
