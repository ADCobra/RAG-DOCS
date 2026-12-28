"""Choose the passages that go into the prompt.

dense   nearest embeddings only
hybrid  the nearest 30, re-ordered by fusing embedding rank with BM25 keyword rank
rerank  the nearest 30, re-ordered by a cross-encoder hosted by Pinecone
"""

import logging
import math
import re
from collections import Counter

from app import records, settings, store

logger = logging.getLogger(__name__)


def _words(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def bm25_scores(query: str, texts: list[str], k1: float = 1.5, b: float = 0.75) -> list[float]:
    documents = [Counter(_words(text)) for text in texts]
    lengths = [sum(d.values()) for d in documents]
    average = (sum(lengths) / len(lengths) if lengths else 0) or 1
    scores = [0.0] * len(texts)
    for term in set(_words(query)):
        containing = sum(1 for d in documents if term in d)
        if not containing:
            continue
        idf = math.log(1 + (len(texts) - containing + 0.5) / (containing + 0.5))
        for i, d in enumerate(documents):
            tf = d[term]
            scores[i] += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * lengths[i] / average))
    return scores


def fuse(query: str, texts: list[str], k: int = 60) -> list[int]:
    """Reciprocal rank fusion of the incoming (dense) order and the BM25 order."""
    scores = bm25_scores(query, texts)
    keyword_order = sorted(range(len(texts)), key=lambda i: -scores[i])
    fused = [1 / (k + rank) for rank in range(1, len(texts) + 1)]
    for rank, i in enumerate(keyword_order, start=1):
        if scores[i] > 0:
            fused[i] += 1 / (k + rank)
    return sorted(range(len(texts)), key=lambda i: -fused[i])


def search(field: str, value: str, question: str, limit: int) -> list[dict]:
    """The nearest passages. Pinecone only knows placeholders for personal details, so they are swapped
    in the question before and in the passages after."""
    mask = records.mask_of(field, value)
    return mask.show_all(store.search(value, mask.hide(question), limit, field=field))


def retrieve(chat_id: str, question: str, mode: str | None = None, top_k: int | None = None) -> list[dict]:
    mode = mode or settings.RETRIEVAL_MODE
    top_k = top_k or settings.TOP_K
    if mode not in ("dense", "hybrid", "rerank"):
        raise ValueError(f"Unknown RETRIEVAL_MODE: {mode}")

    if mode == "dense":
        return search("chat_id", chat_id, question, top_k)

    passages = search("chat_id", chat_id, question, settings.CANDIDATES)
    if not passages:
        return []
    texts = [store.with_title(p["file_name"], p["page_content"]) for p in passages]
    if mode == "rerank":
        try:
            mask = records.mask_of("chat_id", chat_id)
            order = store.rerank(mask.hide(question), [mask.hide(t) for t in texts], min(top_k, len(texts)))
        except Exception:
            # The free plan caps rerank calls; a worse ranking beats no answer.
            logger.exception("Rerank failed, falling back to hybrid ranking")
            order = fuse(question, texts)
    else:
        order = fuse(question, texts)
    return [passages[i] for i in order[:top_k]]
