import os

from dotenv import load_dotenv

load_dotenv()

INDEX_NAME = os.getenv("PINECONE_INDEX", "genai-rag-docs")
NAMESPACE = os.getenv("PINECONE_NAMESPACE", "rag-uploads")
EMBED_MODEL = "multilingual-e5-large"
RERANK_MODEL = "bge-reranker-v2-m3"
INDEX_DIMENSION = 1024  # fixed by multilingual-e5-large

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 200

# How passages are ranked: "dense", "hybrid" or "rerank". See app/retrieval.py.
RETRIEVAL_MODE = os.getenv("RETRIEVAL_MODE", "hybrid")
TOP_K = int(os.getenv("TOP_K", "5"))
CANDIDATES = 30


def api_token() -> str:
    return os.getenv("API_TOKEN", "")


def gemini_model() -> str:
    return os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
