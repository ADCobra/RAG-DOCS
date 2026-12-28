# pyproject.toml declares requires-python >=3.13, so a 3.12 base fails at `uv sync`.
FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

ARG APP_ENV=production
ENV APP_ENV=$APP_ENV

# Text recognition for scans. PyMuPDF has the engine built in and only needs the language data.
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng tesseract-ocr-hin \
    && rm -rf /var/lib/apt/lists/*
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata

WORKDIR /app

ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy

COPY pyproject.toml uv.lock ./

RUN uv sync --frozen --no-install-project --no-dev --no-cache

ENV PATH="/app/.venv/bin:$PATH"
ENV PORT=8000

COPY . .

EXPOSE 8000

# Brings the SQL tables up to date first. Shell form so ${PORT} expands at runtime.
CMD alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}
