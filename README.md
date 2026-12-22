# Fineprint

A contract checker. Upload a contract to see which clauses could hurt you, compare two drafts word by word, and ask questions. Every finding links to the exact sentence and page it came from.

There is a sample contract, so you can try it in one click without an account.

## What it does

- **Reviews a contract** against 12 kinds of clause, for the customer or the supplier. Each finding has a risk level, a plain explanation and wording to ask for. A finding is thrown away if its quote isn't in the document.
- **Compares two versions.** Ordinary code finds every changed word, so the AI can't miss or invent a change. It only explains what each change means for you.
- **Answers questions in steps.** It splits a question into searches, looks through every document, writes a cited answer, then checks that answer against the sources. If the documents don't say, neither does it.
- **Shows its own numbers.** The `/insights` page has test scores against the first version of this project, plus response time and cost for real use.
- **Keeps documents private.** Every request checks who owns the contract. Each guest gets a separate account that is erased on logout.

## How it works

```mermaid
flowchart LR
    U[Browser] --> F[Next.js] -->|/api| B[Express API]
    B -->|users, contracts, results,<br/>original files| M[(MongoDB)]
    B -->|service token| G[FastAPI service]
    G -->|embed, search, rerank| P[(Pinecone)]
    G -->|review, explain, answer| L[Gemini]
```

A question goes through these steps, and the page shows each one as it happens:

```mermaid
flowchart LR
    Q[Question] --> Plan[Plan up to<br/>4 searches] --> Search[Search all<br/>documents]
    Search --> Write[Write a<br/>cited answer]
    Write -->|nothing useful| Again[Search once more<br/>in other words] --> Write
    Write --> Check[Check every claim<br/>against the sources]
    Check --> Out[Supported, corrected<br/>or not found]
```

Each indexed passage is cut from a single page, so a page number is never a guess. Word and text files have no fixed pages, so their links open the sentence instead.

| Part | Built with |
| --- | --- |
| `frontend/` | Next.js, React, Redux Toolkit, Tailwind CSS, react-pdf |
| `backend/` | Express, TypeScript, MongoDB (Mongoose and GridFS), JWT |
| `genai/` | FastAPI, LangChain, Pinecone, Gemini, PyMuPDF |

## Accuracy

There are two tests, both scored by fixed rules rather than by another AI model:

- **Questions:** 50 questions on 5 documents (20 pages), 8 of them with no answer in the documents. Two are editions of one handbook and two are similar manuals, so finding the right passage means telling near-identical text apart.
- **Contract reviews:** 3 contracts with 34 clauses labelled in advance, 23 risky and 11 fair.

The documents and labels were written for this project, so treat the scores as a way to compare versions, not as proof of legal accuracy.

**Results: not measured yet.** Run this with your own keys. It also updates the `/insights` page:

```bash
cd genai
uv run python -m eval.run --all --publish
```

The code is in [`genai/eval`](./genai/eval). `baseline` is the first version's pipeline, kept in [`baseline.py`](./genai/eval/baseline.py).

## Run it locally

You need Node 22.12 or newer, [uv](https://docs.astral.sh/uv/), MongoDB, a [Pinecone](https://app.pinecone.io) key and a [Gemini](https://aistudio.google.com/apikey) key. In Pinecone, create an index named `genai-rag-docs` with **1024 dimensions** and the **cosine** metric.

Start each service in its own terminal:

```bash
cd genai && cp .env.example .env     # fill it in
uv sync && uv run uvicorn app.main:app --reload --port 8000
```

```bash
cd backend && cp .env.example .env   # fill it in
npm install && npm run dev
```

```bash
cd frontend && npm install && npm run dev
```

Then open http://localhost:3000.

On a Mac, AirPlay Receiver may already use port 5000. If so, set `PORT=5050` in `backend/.env` and put `BACKEND_URL=http://localhost:5050` in `frontend/.env.local`.

**With Docker instead:** `cp .env.example .env`, fill it in, and run `docker compose up --build`. This includes MongoDB.

To put it online, follow [DEPLOYMENT.md](./DEPLOYMENT.md).

## Tests

```bash
cd genai && uv run pytest
cd backend && npm test
cd frontend && npm test
```

None of them need API keys. The first backend run downloads a MongoDB binary. GitHub Actions runs all three on every push to `main` and every pull request.

## Limits

- This is not legal advice.
- 2 files per contract, 10 MB each. Scanned PDFs without selectable text are rejected.
- Reviews stop at about 150 pages. Long contracts are reviewed in parts, so a risk that only shows when two distant clauses are read together can be missed.
- Moving a clause without changing its words is not reported as a change.
- A guest who closes the browser without logging out leaves their data behind.

## License

MIT
