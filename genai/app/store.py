"""Everything that talks to Pinecone."""

import time
import uuid
from functools import lru_cache

from pinecone import Pinecone

from app import settings
from app.parsing import Chunk

EMBED_BATCH = 96  # Pinecone's limit per embedding request


@lru_cache
def client() -> Pinecone:
    return Pinecone()  # reads PINECONE_API_KEY


@lru_cache
def index():
    return client().Index(settings.INDEX_NAME)


def embed(texts: list[str], input_type: str) -> list[list[float]]:
    result = client().inference.embed(
        model=settings.EMBED_MODEL,
        inputs=texts,
        parameters={"input_type": input_type, "truncate": "END"},
    )
    return [item["values"] for item in result]


@lru_cache(maxsize=64)
def embed_question(question: str) -> list[float]:
    return embed([question], "query")[0]


def with_title(file_name: str, text: str) -> str:
    """Text used for matching. The name tells near-identical documents apart."""
    return f"{file_name}\n{text}"


def add_chunks(chunks: list[Chunk], *, chat_id: str, user_id: str, document_id: str, file_name: str) -> None:
    for start in range(0, len(chunks), EMBED_BATCH):
        batch = chunks[start : start + EMBED_BATCH]
        vectors = []
        for chunk, values in zip(
            batch, embed([with_title(file_name, c.text) for c in batch], "passage"), strict=True
        ):
            metadata = {
                "page_content": chunk.text,
                "chat_id": chat_id,
                "user_id": user_id,
                "document_id": document_id,
                "file_name": file_name,
            }
            if chunk.page is not None:  # Pinecone rejects null metadata
                metadata["page"] = chunk.page
            vectors.append((str(uuid.uuid4()), values, metadata))
        index().upsert(vectors=vectors, namespace=settings.NAMESPACE)


def search(value: str, question: str, limit: int, field: str = "chat_id") -> list[dict]:
    """The metadata of the nearest chunks whose `field` is `value`, best first."""
    # E5 embeds questions and passages differently, so the type matters.
    result = index().query(
        vector=embed_question(question),
        top_k=limit,
        namespace=settings.NAMESPACE,
        filter={field: value},
        include_metadata=True,
    )
    return [dict(match["metadata"]) for match in result["matches"]]


def rerank(question: str, texts: list[str], limit: int) -> list[int]:
    """Positions in `texts`, best first."""
    result = client().inference.rerank(
        model=settings.RERANK_MODEL,
        query=question,
        documents=texts,
        top_n=limit,
        return_documents=False,
        parameters={"truncate": "END"},
    )
    return [row["index"] for row in result.data]


def delete_where(field: str, value: str) -> int:
    """Delete every vector whose metadata has field == value."""
    any_vector = [1.0] + [0.0] * (settings.INDEX_DIMENSION - 1)
    deleted: set[str] = set()
    for _ in range(100):
        result = index().query(
            vector=any_vector, top_k=1000, namespace=settings.NAMESPACE, filter={field: value}
        )
        found = {match["id"] for match in result["matches"]}
        if not found:
            break
        new = found - deleted
        if new:
            index().delete(ids=list(new), namespace=settings.NAMESPACE)
            deleted |= new
        else:
            # Pinecone is eventually consistent: deleted ids can linger in queries.
            time.sleep(0.5)
            if len(found) < 1000:
                break
    return len(deleted)
