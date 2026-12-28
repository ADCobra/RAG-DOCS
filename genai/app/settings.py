import os
from dataclasses import dataclass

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

# Parts of one contract that are read at the same time.
AT_ONCE = int(os.getenv("AI_REQUESTS_AT_ONCE") or 4)


def api_token() -> str:
    return os.getenv("API_TOKEN", "")


@dataclass(frozen=True)
class Model:
    library: str  # LangChain's name for the provider
    key: str  # the environment variable with its API key
    name: str
    input_price: float  # US dollars per million tokens
    output_price: float


def _model(library: str, key: str, prefix: str, name: str, input_price: str, output_price: str) -> Model:
    prices = "" if prefix == "GEMINI" else f"{prefix}_"
    return Model(
        library,
        key,
        os.getenv(f"{prefix}_MODEL") or name,
        float(os.getenv(f"{prices}INPUT_PRICE_PER_MILLION") or input_price),
        float(os.getenv(f"{prices}OUTPUT_PRICE_PER_MILLION") or output_price),
    )


# Set a model's prices along with its name. Prices are from December 2026.
MODELS = {
    # New Google API keys can't use the 2.x models. This one may be retired from
    # 7 May 2027; DEPLOYMENT.md says how to change it.
    "google": _model("google_genai", "GOOGLE_API_KEY", "GEMINI", "gemini-3.1-flash-lite", "0.25", "1.50"),
    # The backups. Each is used only when it has a key.
    "openai": _model("openai", "OPENAI_API_KEY", "OPENAI", "gpt-6-luna", "0.10", "0.50"),
    "anthropic": _model("anthropic", "ANTHROPIC_API_KEY", "CLAUDE", "claude-haiku-5-5", "0.10", "0.50"),
}


# Reads the WhatsApp bot's voice notes out loud. The price is for the sound, per million tokens, from January 2027.
SPEECH_MODEL = os.getenv("GEMINI_SPEECH_MODEL") or "gemini-3.8-flash-tts"
SPEECH_VOICE = os.getenv("GEMINI_SPEECH_VOICE") or "Kore"
SPEECH_PRICE = float(os.getenv("GEMINI_SPEECH_PRICE_PER_MILLION") or 18)


def use_only(provider: str) -> None:
    """For the accuracy test: a backup that answers some of the questions would blur the score."""
    os.environ["AI_ORDER"] = provider


def providers() -> list[str]:
    """The AI providers that have a key, in the order to try them."""
    order = [name.strip() for name in (os.getenv("AI_ORDER") or ",".join(MODELS)).split(",")]
    if unknown := set(order) - MODELS.keys():
        raise ValueError(f"AI_ORDER can only name {', '.join(MODELS)}, not {', '.join(unknown)}")
    return [name for name in order if os.getenv(MODELS[name].key)] or order[:1]
