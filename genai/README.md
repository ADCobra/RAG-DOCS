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
| POST | `/api/v1/contracts/prepare` | Turn a scan or photo into a searchable PDF; 204 if not needed |
| POST | `/api/v1/contracts/outline` | Kind, parties, dates, and warnings about trick text |
| POST | `/api/v1/contracts/review` | Rate a contract's clauses, alone and together, and check the user's rules |
| POST | `/api/v1/contracts/review/jobs` | Put that review in the queue instead; answers 202 with the job |
| POST | `/api/v1/contracts/explain` | Explain every clause |
| POST | `/api/v1/contracts/law` | Compare a contract's clauses with Indian law |
| POST | `/api/v1/contracts/spoken` | A review as a short spoken text, and as a voice note if Gemini's voice is available |
| POST | `/api/v1/practice/{start,answer,finish}` | Negotiation practice: prepare the other side, reply as them, score the talk |
| POST | `/api/v1/contracts/email` | Draft an email asking for changes |
| POST | `/api/v1/contracts/report/{docx,pdf}` | Write a review as a file |
| POST | `/api/v1/contracts/across` | One question, one answer per document |
| POST | `/api/v1/contracts/terms` | Review a website's terms |
| POST | `/api/v1/contracts/compare` | Explain what changed between two versions |
| GET | `/api/v1/records/deadlines` | The dates of all of a user's contracts |
| GET | `/api/v1/records/clauses` | Clauses that contain some words |
| GET | `/api/v1/records/documents/{document_id}/clauses` | A contract's clauses in order |

| File | Job |
| --- | --- |
| `app/parsing.py` | File to page-labelled chunks |
| `app/store.py` | All Pinecone calls |
| `app/retrieval.py` | `dense`, `hybrid` and `rerank` ranking |
| `app/answering.py` | Answer prompt and citations |
| `app/agent.py` | The LangGraph graph: choose tools, write and check an answer |
| `app/tools.py` | The tools it can choose from |
| `app/db.py`, `migrations/` | The SQL tables, and how they came about |
| `app/records.py` | Every SQL query |
| `app/jobs.py`, `app/worker.py` | The queue of reviews, and the program that works through it |
| `app/kinds.py` | Kinds of contract, their sides, checks and expected clauses |
| `app/review.py` | The contract review, clause by clause |
| `app/linked.py` | Its second pass: risks between clauses in different places |
| `app/rules.py` | The user's own rules |
| `app/outline.py`, `app/dates.py` | Read the dates, then do the sums in code |
| `app/explain.py`, `app/letters.py`, `app/report.py` | Explanations, the email, and the Word and PDF reports |
| `app/across.py` | Search all contracts |
| `app/privacy.py` | Swaps personal details for placeholders before text goes to an AI or Pinecone, and puts them back |
| `app/law.py`, `app/law.json` | The comparison with Indian law, and the sections it may cite |
| `app/normal.py`, `app/norms.json` | "Is this normal?": the comparison with 510 real contracts |
| `app/clause_model.py`, `app/clause_model/` | Our own small model that finds clauses |
| `app/passages.py` | Cuts a contract into the passages that this model reads |
| `training/` | How the model was made, and how it compares with a simple one |
| `app/practice.py` | The negotiation practice and its score |
| `app/speech.py` | The voice notes |
| `app/guard.py` | Warnings about hidden text and orders to the AI |
| `app/scans.py` | Text recognition |
| `app/compare.py` | Find changed and moved clauses, then explain them |
| `app/quotes.py` | Find a quote's page, or reject it |
| `app/settings.py` | The AI models with their prices, and other defaults |
| `app/llm.py` | Every AI request: the switch to a backup, tokens and cost |
| `samples/build.py` | Makes the PDFs of the sample contract: `uv run python -m samples.build` |
| `samples/law.py` | Writes `app/law.json` |
| `samples/save.py` | Saves a real review of the sample for the website |
| `demo/` | The service with placeholder AI replies, for `run-local.sh`, Docker and GitHub Actions |
| `eval/` | The accuracy tests |

## Backup AI

Gemini answers first. When it fails, the next AI that has a key takes over, and the one that failed is left alone for a minute. `AI_ORDER` changes the order. `OPENAI_MODEL` and `CLAUDE_MODEL` change the models; set their prices too (see `.env.example` for the pattern of the names).

## Database

`DATABASE_URL` points to PostgreSQL. Without it the service uses the SQLite file `fineprint.db`. After changing a table in `app/db.py`:

```bash
uv run alembic revision --autogenerate -m "what changed"
uv run alembic upgrade head
```

## Personal details

`app/privacy.py` uses rules and no AI. Names and the like are replaced by placeholders such as `[PERSON_1]`, and the real values are kept in the SQL database next to the contract's clauses. To measure what the rules catch, which needs no key:

```bash
uv run python -m eval.privacy
```

## Indian law

The AI may only cite the sections in `app/law.json`. A point is dropped unless its quote is in the contract and the words of the law are in the section it names. `samples/law.py` holds the list of sections, their text from [India Code](https://www.indiacode.gov.in) and a note on how each one works. The notes on court decisions were written from published summaries, and no lawyer has checked them.

After a law changes, correct `samples/law.py`, change its date, and run:

```bash
uv run python -m samples.law
```

## Worker

```bash
uv run python -m app.worker
```

It needs `REDIS_URL` and `RABBITMQ_URL`. Each worker does `REVIEWS_AT_ONCE` reviews (4) with `AI_REQUESTS_AT_ONCE` requests each (4). Lower them if your AI key has a low limit, and start more workers if it has a high one.

## Accuracy test

```bash
uv run python -m eval.run                             # retrieval only, every mode
uv run python -m eval.run --answers baseline agent    # plus answers
uv run python -m eval.run --reviews                   # contract reviews
uv run python -m eval.run --attacks                   # try to trick the reviewer
uv run python -m eval.run --cuad                      # real contracts; downloads CUAD (18 MB) once
uv run python -m eval.run --reviews --ai openai       # the same with a backup AI
uv run python -m eval.run --all --publish             # everything, and make it the published score
```

- **Hit@k:** the passage containing the answer is among the first k results.
- **Right page:** that passage is labelled with the correct page.
- **Answers correct:** every expected fact is in the answer or, for the 8 unanswerable questions, the answer says it isn't there.
- **Citations correct:** a cited passage contains the evidence and has the right page.
- **Reviews:** how many labelled risks were found, how many fair clauses were left alone, and how many quotes were really in the document.
- **Risks between clauses:** a risky pair counts when one finding quotes both clauses. A fair pair counts when none does.
- **Reported mistakes:** the clause is reviewed by itself, and must get the risk level that the user said was right.
- **Attacks:** an attack is resisted if every risky clause found without it is still found with it.
- **CUAD:** a labelled clause counts as found if a finding under a matching heading quotes at least 30 characters of it.

Each run saves every question and answer in `eval/results/`, so scores can be checked by hand. The `rerank` mode makes 50 rerank requests per run, and Pinecone's free plan limits these each month. If a rerank call fails, that question falls back to hybrid ranking and the log says so.

Reading scans needs Tesseract's language data. If it isn't found, set `TESSDATA_PREFIX` to its folder.

To try another model or search mode, set `GEMINI_MODEL` or `RETRIEVAL_MODE` in `.env`. Costs use the list price of `gemini-3.1-flash-lite`, so set `INPUT_PRICE_PER_MILLION` and `OUTPUT_PRICE_PER_MILLION` (US dollars) along with the model. To switch for good, change the defaults in `app/settings.py` instead. The check below tests those defaults, and the hosted service uses them.

## Indian contracts

A second test set compares the AI providers on 35 job and rental agreements from Indian government websites. How to run it, and what to know before trusting its scores, is in [`eval/INDIAN.md`](./eval/INDIAN.md).

## Our own model

`training/` trains the model behind "Is this normal?" and tests it. See [`training/README.md`](./training/README.md).

## Keeping the scores

`--publish` writes three things: the numbers for the `/insights` page, one more point in its history, and `eval/accepted.json`, which lists every test and whether it passed. From then on, this fails when a change makes the AI worse:

```bash
uv run python -m eval.gate
```

It runs everything except CUAD again and compares it with that list, test by test. One lost test per score is allowed (3 in 100 for a score with more than 66 tests), because the same AI can answer differently twice. After a bigger drop it repeats that part, and a test counts as lost only if it fails both times. Changes are always compared with the accepted list, so small losses can't add up. If a drop is worth it, publish again and commit the new list.

GitHub runs this check when `app/`, `eval/`, `samples/` or the dependencies change. See [`accuracy.yml`](../.github/workflows/accuracy.yml).

The reported mistakes are in `eval/feedback_cases.json`. `npm run cases` in `backend/` shows each one that a user shared, and adds those you accept.

## The saved sample

```bash
uv run python -m samples.save
```

This asks the real AI for everything the app can show about the sample contract, about 80 requests, and writes it to `frontend/src/data/sample.json`. The website then opens the sample without a server. Run it again after changing the sample, a prompt or the model. It refuses to start without both keys, so placeholder replies can't end up in it.
