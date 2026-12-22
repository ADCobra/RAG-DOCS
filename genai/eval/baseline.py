"""The first version's pipeline, kept so improvements are measured against the real thing.

Differences from the current one: the whole PDF is chunked as one string, pages
are guessed from word counts, questions are embedded as passages, and the
nearest 3 chunks go into a prompt that doesn't ask for citations.
"""

import uuid

import fitz

from app import settings, store
from app.parsing import _splitter

TOP_K = 3

PROMPT = """
You are an AI assistant that helps answer questions based on the following context from PDF documents:
{context}
Question: {question}
Provide a concise and accurate answer.
"""


def chunk(content: bytes) -> list[dict]:
    full_text, page_lengths = "", []
    with fitz.open(stream=content, filetype="pdf") as doc:
        for page in doc:
            full_text += page.get_text()
            page_lengths.append(len(page.get_text()))
    page_number, words, chunks = 0, 0, []
    for text in _splitter.split_text(full_text):
        words += len(text.split())
        if words >= page_lengths[page_number]:
            page_number += 1
        chunks.append({"page_content": text, "page": page_number})
    return chunks


def ingest(chat_id: str, file_name: str, content: bytes) -> None:
    chunks = chunk(content)
    embeddings = store.embed([c["page_content"] for c in chunks], "passage")
    store.index().upsert(
        vectors=[
            (str(uuid.uuid4()), values, {**c, "chat_id": chat_id, "user_id": "eval", "file_name": file_name})
            for c, values in zip(chunks, embeddings, strict=True)
        ],
        namespace=settings.NAMESPACE,
    )


def retrieve(chat_id: str, question: str, top_k: int) -> list[dict]:
    result = store.index().query(
        vector=store.embed([question], "passage")[0],
        top_k=top_k,
        namespace=settings.NAMESPACE,
        filter={"chat_id": chat_id},
        include_metadata=True,
    )
    return [dict(match["metadata"]) for match in result["matches"]]


def build_messages(question: str, passages: list[dict]) -> list[dict]:
    context = "".join(f"{p['page_content']}\n" for p in passages)
    return [
        {"role": "system", "content": PROMPT.format(context=context, question=question)},
        {"role": "user", "content": question},
    ]
