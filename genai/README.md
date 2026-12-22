# GenAI service

Reads documents, reviews and compares contracts, and writes cited answers. Only the Express backend calls it, using `API_TOKEN`. See the [main README](../README.md) for setup.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check, no token needed |
| POST | `/api/v1/documents/upload` | Index files for a chat |
| DELETE | `/api/v1/documents/delete/{chat_id}` | Remove a chat's vectors |
| DELETE | `/api/v1/documents/user-delete/{user_id}` | Remove all of a user's vectors |
| POST | `/api/v1/message/ask` | Answer a question; streams one JSON event per line |
| POST | `/api/v1/contracts/text` | The text of a Word or text file |
| POST | `/api/v1/contracts/review` | Rate a contract's clauses |
| POST | `/api/v1/contracts/compare` | Explain what changed between two versions |

| File | Job |
| --- | --- |
| `app/parsing.py` | File to page-labelled chunks |
| `app/store.py` | All Pinecone calls |
| `app/retrieval.py` | `dense`, `hybrid` and `rerank` ranking |
| `app/answering.py` | Answer prompt and citations |
| `app/agent.py` | Plan, search, write and check an answer |
| `app/review.py` | The checklist and the contract review |
| `app/compare.py` | Find changes, then explain them |
| `app/quotes.py` | Find a quote's page, or reject it |
| `app/llm.py` | Every Gemini call, with its tokens and cost |
| `samples/` | Source of the sample contract; `uv run python -m samples.build` makes the PDFs |
| `eval/` | The question and contract review tests |

## Accuracy test

```bash
uv run python -m eval.run                             # retrieval only, every mode
uv run python -m eval.run --answers baseline agent    # plus answers
uv run python -m eval.run --reviews                   # contract reviews
uv run python -m eval.run --all --publish             # everything, and update the dashboard
```

- **Hit@k:** the passage containing the answer is among the first k results.
- **Right page:** that passage is labelled with the correct page.
- **Answers correct:** every expected fact is in the answer or, for the 8 unanswerable questions, the answer says it isn't there.
- **Citations correct:** a cited passage contains the evidence and has the right page.
- **Reviews:** how many labelled risks were found, how many fair clauses were left alone, and how many quotes were really in the document.

Each run saves every question and answer in `eval/results/`, so scores can be checked by hand. The `rerank` mode makes 50 rerank requests per run, and Pinecone's free plan limits these each month. If a rerank call fails, that question falls back to hybrid ranking and the log says so.

Costs use the list price of `gemini-3.1-flash-lite`. If you change `GEMINI_MODEL`, also set `INPUT_PRICE_PER_MILLION` and `OUTPUT_PRICE_PER_MILLION` (US dollars).
