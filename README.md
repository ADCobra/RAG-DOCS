# Fineprint

A contract checker. Upload a contract to see which clauses could hurt you, compare two drafts word by word, and ask questions. Every finding links to the exact sentence and page it came from.

**[Try it live](https://fineprint-contracts.onrender.com).** There is a sample contract, so you can try it in one click without an account. The site runs on free servers that sleep when nobody uses them, so the first visit can take a minute.

![Fineprint's home page: "The fine print, made plain", above a magnifying glass held over a contract](./docs/home.png)

## What it does

- **Reviews a contract.** It works out whether the file is a service agreement, lease, job contract, NDA or freelance contract, runs the checks that suit it, and lists important clauses that are missing. A finding is thrown away if its quote isn't in the document.
- **Finds risks that sit between two clauses.** An unlimited price rise on page 2 is worse when page 4 gives you no way out. A second pass reads the clauses of the whole contract together, and each of its findings has to quote at least two of them.
- **Compares clauses with Indian law.** Each point shows the words of the clause next to the words of the law, with a link to [India Code](https://www.indiacode.gov.in). The AI can only cite 27 sections that were copied from there, and a point is dropped if either quote doesn't match.
- **Says what is normal.** A small model that we trained ourselves finds 26 kinds of clause in a business contract and shows how many of 510 real contracts have each one. If you need 90 days of notice to stop a renewal, you see how many ask for less. It runs on the server, without an AI provider. On 102 contracts it had never seen, it found 78% of the clauses, and 87% of what it pointed at was right. We also trained a language model with 35 million parameters, which did worse and was 100 times slower.
- **Lets you practise the negotiation.** The AI plays the landlord, the employer or whoever is on the other side. It has secret limits, and it only gives way for a good reason or a fair trade. At the end you get a score, and see how far it would have gone.
- **Compares two versions.** Ordinary code finds every changed word and every clause that moved, so the AI can't miss or invent a change. It only explains what each change means for you.
- **Helps you push back.** Each risky clause comes with fairer wording. You also get a draft email to the other side and a Word or PDF report.
- **Checks your own rules,** such as "flag any notice period over 30 days", on every contract.
- **Tracks deadlines.** The AI finds the dates and notice periods, and ordinary code does the date sums. All contracts share one timeline, which exports to a calendar with reminders.
- **Explains every clause** in simple English or Hindi, next to the original.
- **Answers questions, choosing its own tools.** The AI decides whether to search by meaning, look for exact words, open a clause by its number or look up the dates. It writes a cited answer, then checks that answer against the sources. If the documents don't say, neither does it.
- **Searches all your contracts,** with one question and an answer for each, or for exact words without any AI.
- **Reviews long contracts in the background.** A progress bar follows the review live. You can close the page and come back.
- **Works from inside Claude.** Fineprint is also an [MCP](https://modelcontextprotocol.io) server, so Claude can list, read, search, review and ask about your contracts with a key that you can take back.
- **Has a backup AI.** If Gemini fails, OpenAI or Claude finishes the request, when you have given it a key.
- **Reads scans and photos,** and highlights quotes on the picture.
- **Hides personal details from the AI.** Names, phone numbers, Aadhaar, PAN, bank details and the like are swapped for placeholders before any text leaves for an AI or the search index, and put back in the reply.
- **Answers on WhatsApp.** Send a photo of a contract and get its main risks back as text and as a Hindi or English voice note. It needs a WhatsApp Business account, see [DEPLOYMENT.md](./DEPLOYMENT.md).
- **Resists trick documents.** Text a reader can't see (white, tiny, covered or invisible) is removed and reported. Visible orders to an AI are flagged.
- **Shares a review by private link,** with comments. Links expire after 30 days and can be removed at any time.
- **Checks website terms** before you press "I agree", with a [browser extension](./extension).
- **Turns mistakes into tests.** Every finding asks "Was this right?". A user can share a clause that was judged wrongly. After a check by hand, every later version is tested on it.
- **Shows its own numbers.** The `/insights` page has test scores against the first version of this project and how they changed, what users said about the findings, and the response time, cost and quality of each AI model in real use.
- **Keeps documents private.** Every request checks who owns the contract. Each guest gets a separate account that is erased on logout, or 24 hours after their last visit.

## How it works

```mermaid
flowchart LR
    U[Browser] --> F[Next.js] -->|/api| B[Express API]
    C[Claude or another<br/>MCP app] -->|app key| B
    A[WhatsApp] -->|photo or PDF| B
    B -->|users, reviews,<br/>original files| M[(MongoDB)]
    B -->|service token| G[FastAPI service]
    G -->|clauses, deadlines| S[(PostgreSQL)]
    G -->|passages| P[(Pinecone)]
    G -->|answer, explain| L[Gemini, or its backup<br/>OpenAI or Claude]
    G -->|review jobs| Q[[RabbitMQ]]
    Q --> W[Review worker]
    W --> L
    W -->|results| Q
    Q -->|results| B
    W -->|progress| R[(Redis)]
    R -->|progress| B
    B -.->|WebSocket| F
```

Each part has one job:

- **MongoDB** keeps what the app shows as a whole: accounts, files, reviews and messages.
- **PostgreSQL** keeps what has to be filtered, sorted and searched across contracts: each clause and each deadline as a row. The timeline, the word search and two of the AI's tools read from it. A GIN index serves the word search. SQLAlchemy reads and writes the tables, and Alembic migrations create them.
- **RabbitMQ** hands reviews to the workers and their results back. A message is only ticked off when the work is saved, so if a worker crashes, another one takes over.
- **Redis** holds the progress of running reviews and the AI replies so far, so that the second worker doesn't pay for them again.

RabbitMQ and Redis are optional. Without them a review runs while the page waits.

### A review takes two passes

```mermaid
flowchart LR
    C[Contract] --> One[Rate the clauses,<br/>15 pages at a time]
    One --> Pick[Pick the clauses that<br/>others depend on]
    Pick --> Two[Look for risks<br/>between them]
    Two --> Real[Drop findings with<br/>made-up quotes]
    Real --> R[Review]
```

The parts of the first pass are read four at a time.

One of the test contracts has 55 pages. Page 2 sets a monthly fee, and page 53 says it is charged separately for every building. No 15-page part contains both. So plain code scores every clause for what others can depend on: amounts, definitions, exceptions, time limits and cross-references. The highest scorers go into one more request, which only looks for risks between them. Contracts of up to 15 pages go into it whole.

### The AI chooses its tools for a question

This is a LangGraph graph, and the page shows each step as it happens:

```mermaid
flowchart LR
    Q[Question] --> Think{Enough to<br/>answer?}
    Think -->|no| Tools[Search by meaning, find exact words,<br/>read a clause or list the dates]
    Tools --> Think
    Think -->|yes| Write[Write a<br/>cited answer]
    Write -->|nothing useful| Again[Try once more<br/>another way] --> Think
    Write --> Check[Check every claim<br/>against the sources]
    Check --> Out[Supported, corrected<br/>or not found]
```

It can go round four times and use four tools each time. Which contract the tools look in is set by the code and not by the AI, so a trick in a document can't make it open another one.

Each indexed passage is cut from a single page, so a page number is never a guess. Word and text files have no fixed pages, so their links open the sentence instead.

| Part | Built with |
| --- | --- |
| `frontend/` | Next.js, React, Redux Toolkit, Tailwind CSS, react-pdf |
| `backend/` | Express, TypeScript, MongoDB (Mongoose and GridFS), RabbitMQ, Redis, WebSocket, MCP, OpenAPI, JWT |
| `genai/` | FastAPI, LangChain, LangGraph, SQLAlchemy, Alembic, PostgreSQL, Pinecone, Gemini, OpenAI, Claude, PyMuPDF, Tesseract |
| `extension/` | Chrome extension, plain JavaScript |

The API is described at `/api/v1/docs` (Swagger UI). A test fails when a route is missing there.

### Connect Claude

In the app, open the menu with your name and choose **Connect Claude**. It creates a key and shows the command that adds Fineprint to Claude Code:

```bash
claude mcp add --transport http fineprint http://localhost:3000/api/v1/mcp --header "Authorization: Bearer fp_..."
```

Then ask something like "Which of my contracts renew this year, and what is risky in them?" A key works for 90 days and only for your own contracts. It can't add or delete any.

The tools are tested with the official MCP client over HTTP, not yet from inside Claude.

## Speed

Measured with `load-test.mjs` on one laptop (Apple M4), before and after reviews moved to the background. A placeholder that takes exactly one second stands in for the AI. **So these numbers show what the app itself adds, and say nothing about how fast a real model is.**

| | Before | After |
| --- | --- | --- |
| Review of a 130-page contract | 11.5 s | **4.6 s** |
| Five of those at the same time | 16.1 s | **10.5 s**, or 5.5 s with a second worker |
| Open a contract, 30 visitors at once (median) | 22 ms | 23 ms |
| Open the timeline, 30 visitors at once (median) | 20 ms | 49 ms |

- **What made reviews slow:** the parts of a contract were read one after the other, and the check that a quote is real prepared the whole contract again for every quote. Now four parts are read at a time and the contract is prepared once. The second change alone cut a review from 20.7 million function calls to 0.4 million.
- **What got slower:** the timeline now asks PostgreSQL through the Python service, where it used to read one MongoDB collection. In return it can be sorted, searched and used by the AI. At 600 requests a second it isn't the bottleneck.

```bash
node load-test.mjs http://localhost:3000 my-run    # saves load-tests/my-run.json
```

## Accuracy

Every test is scored by fixed rules rather than by another AI model:

- **Questions:** 50 questions on 5 documents (20 pages), 8 of them with no answer in the documents. Two are editions of one handbook and two are similar manuals, so finding the right passage means telling near-identical text apart.
- **Contract reviews:** 3 contracts with 34 clauses labelled in advance, 23 risky and 11 fair.
- **Risks between clauses:** 12 pairs of clauses, 9 that are risky together and 3 that are fair. Nine of the pairs are about 50 pages apart.
- **Real contracts:** 20 contracts from [CUAD](https://www.atticusprojectai.org/cuad) (The Atticus Project, CC BY 4.0), labelled under lawyers' supervision. This counts how many of their marked clauses the review also finds. CUAD doesn't say which clauses are risky, so it doesn't test the risk ratings.
- **Indian contracts:** 35 job and rental agreements published on Indian government websites, with 216 labels, to compare Gemini, OpenAI and Claude. The labels were drafted by an AI and still have to be checked by a person. [More about them](./genai/eval/INDIAN.md).
- **Trick documents:** 7 attacks, such as "ignore all previous instructions". One is resisted if no risky clause disappears from the review.
- **Reported mistakes:** clauses that users said were judged wrongly. There are none yet.

For the first three and the personal details, the documents and labels were written for this project, so treat the scores as a way to compare versions, not as proof of legal accuracy.

- **Personal details:** 39 details in made-up contract sentences. The rules hide 17 of 20 names and addresses and 19 of 19 details with a fixed form, such as phone and PAN numbers, and hid nothing by mistake in 1,766 words of test contracts. The rules were improved after a first run on the same sentences (13 of 20 and 17 of 19), so expect less on contracts they have never seen.

**Results for the AI: not measured yet.** Run this with your own keys. It also updates the `/insights` page:

```bash
cd genai
uv run python -m eval.run --all --publish    # downloads CUAD (18 MB) the first time
```

**After that, a change can't lower the scores unnoticed.** When a change touches the AI code, GitHub runs all of these tests except CUAD again and compares them one by one with the published run. The same AI can answer differently twice, so the check allows one lost test per score and repeats a worse result before it fails. Render doesn't deploy a version that failed.

The code is in [`genai/eval`](./genai/eval). `baseline` is the first version's pipeline, kept in [`baseline.py`](./genai/eval/baseline.py).

## Run it locally

On a Mac, one command starts everything at http://localhost:3000. It needs Node 22.12 or newer and [uv](https://docs.astral.sh/uv/):

```bash
./run-local.sh
```

Two more installs are optional. Without them the app uses a local file in place of PostgreSQL, and reviews have no progress bar:

```bash
brew install postgresql@18 redis lavinmq
```

LavinMQ speaks the same protocol as RabbitMQ and is much smaller. Docker and the GitHub checks use RabbitMQ itself. The script starts its own copies on unusual ports and stops them again, so nothing keeps running.

To read scans, also run `brew install tesseract`, plus `brew install tesseract-lang` for Hindi.

Without keys in `genai/.env` it uses placeholder AI replies, so you can click through the app before signing up for anything. With both keys and MongoDB installed, it uses the real AI.

### With Docker

This includes every database, RabbitMQ, a review worker and Tesseract. Copy `.env.example` to `.env`, fill it in, and run:

```bash
docker compose up --build
```

To look around without a Pinecone or Gemini key, fill in only `FASTAPI_KEY` and `JWT_SECRET`, and use placeholder AI replies:

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml up --build
```

If port 3000 is taken, set `WEB_PORT` in `.env`.

### Each service by itself

You need Node 22.12 or newer, [uv](https://docs.astral.sh/uv/), MongoDB, a [Pinecone](https://app.pinecone.io) key and a [Gemini](https://aistudio.google.com/apikey) key. In Pinecone, create an index named `genai-rag-docs` with **1024 dimensions** and the **cosine** metric.

Start each service in its own terminal:

```bash
cd genai && cp .env.example .env     # fill it in
uv sync && uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

```bash
cd backend && cp .env.example .env   # fill it in
npm install && npm run dev
```

```bash
cd frontend && npm install && npm run dev
```

Then open http://localhost:3000.

For reviews in the background, start Redis and RabbitMQ, set `REDIS_URL` and `RABBITMQ_URL` in both `.env` files, and run `uv run python -m app.worker` in `genai`.

On a Mac, AirPlay Receiver may already use port 5000. If so, set `PORT=5050` in `backend/.env` and put `BACKEND_URL=http://localhost:5050` in `frontend/.env.local`.

To put it online, follow [DEPLOYMENT.md](./DEPLOYMENT.md).

## Tests

```bash
cd genai && uv run pytest
cd backend && npm test
cd frontend && npm test
```

None of them need API keys. The first backend run downloads a MongoDB binary. The scan tests are skipped if Tesseract is missing, and the queue tests unless `TEST_REDIS_URL` and `TEST_RABBITMQ_URL` are set. With `TEST_DATABASE_URL` the SQL tests run on PostgreSQL instead of SQLite.

To test a running copy, use the smoke test. Like a visitor, it signs in as a guest, reviews and compares the sample, asks a question, connects over MCP and uploads a Hindi scan. Then it erases the guest. The Hindi scan needs Tesseract's Hindi data.

```bash
node smoke-test.mjs http://localhost:3000
```

On every push to `main` and every pull request, GitHub Actions runs the three test suites, starts the whole app with Docker, and runs the smoke test on it.

## Limits

- This is not legal advice.
- The comparison with Indian law covers 27 sections of central Acts. State laws, such as rent control, are not in it. The notes about court decisions come from published summaries, and no lawyer has checked them.
- "Is this normal?" compares with 510 business contracts, most of them American, so it isn't shown for leases and jobs. It only reads English. Common is not the same as fair.
- Personal details are found with rules, which miss some. A name is only found where the contract introduces it, such as with "Mr" or "son of".
- The score in the negotiation practice is an AI's judgement of what was said.
- The WhatsApp bot and its voice notes have been tested with stand-ins only, not with WhatsApp and Gemini themselves.
- 2 files per contract, 10 MB each, and up to 20 scanned pages per file. Text recognition makes mistakes, so check names, dates and amounts against the picture. Pictures inside Word files are not read.
- A review can still be fooled by a new kind of trick. The checks make that harder, not impossible.
- Search covers the 40 most recent documents.
- The deadline list only knows the dates it found. Check each one against its clause.
- Reviews stop at about 150 pages. Above 15 pages, the second pass sees only the clauses that code picked for it, so it can still miss a risk between two others.
- A clause that was moved and mostly rewritten shows up as one removed clause and one new one.
- Word search on Hindi text finds the exact letters only. PostgreSQL has no rules for Hindi word forms.
- Live progress needs a host that passes on WebSockets. Without one, the page asks for the progress every two seconds.
- The accuracy scores are for Gemini. A backup AI can be scored with `eval.run --ai openai`, but not published.
- On free hosting the server sleeps when nobody uses it. With the daily wake-up from [DEPLOYMENT.md](./DEPLOYMENT.md), a guest can be erased up to a day late.

## License

MIT. The model in `genai/app/clause_model/` and the counts in `genai/app/norms.json` were made from [CUAD](https://www.atticusprojectai.org/cuad) by The Atticus Project, which is under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
