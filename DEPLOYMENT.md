# Put it online

The website and the two APIs run on Render, with databases on MongoDB Atlas and Neon. All of them have free plans. The code must be in a GitHub repository that your Render account can open.

## 1. Get the credentials

| Value | Where | Notes |
| --- | --- | --- |
| `MONGO_URL` | [MongoDB Atlas](https://cloud.mongodb.com), free cluster | Under **Network Access** add the addresses that Render shows under **Connect > Outbound** on the backend. A free cluster is paused after a long time without use, and its address then stops working until you resume it. End the address with the database name: `...mongodb.net/rag-docs` |
| `DATABASE_URL` | [Neon](https://neon.com) or any other PostgreSQL | Copy the connection string. The tables are created when the service starts |
| `PINECONE_API_KEY` | [Pinecone](https://app.pinecone.io) | Create an index named `genai-rag-docs`, **1024 dimensions**, **cosine** |
| `GOOGLE_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) | For Gemini |

`OPENAI_API_KEY` ([OpenAI](https://platform.openai.com/api-keys)) and `ANTHROPIC_API_KEY` ([Claude](https://platform.claude.com)) are optional. With one of them, that AI takes over when Gemini fails. Both charge for use, so set a spending limit there.

`GOOGLE_CLIENT_ID` is only for "Continue with Google". Leave it blank to hide that button.

## 2. Measure the AI and save the sample review

Do this once on your own computer, with both keys in `genai/.env`:

```bash
cd genai
uv run python -m eval.run --all --publish
uv run python -m samples.save
```

The first command fills the `/insights` page and sets the scores that later changes are compared with. It makes about 300 AI requests. The second makes about 80 and saves a real review of the sample contract. **Try a sample contract** then opens that review at once, even when the server is asleep or your Gemini quota is used up. Google AI Studio shows your daily limit ([how the limits work](https://ai.google.dev/gemini-api/docs/rate-limits)).

Commit the three files they write: `frontend/src/data/eval.json`, `genai/eval/accepted.json` and `frontend/src/data/sample.json`.

The site also works without this step. The button then makes a live copy of the sample, and `/insights` says that nothing has been measured.

## 3. Render

1. Choose **New > Blueprint** and pick the repository. `render.yaml` sets up the three services from their Dockerfiles.
2. Fill in the values it asks for. `FASTAPI_URL` is the public address of `rag-docs-genai`, such as `https://rag-docs-genai.onrender.com`, and `BACKEND_URL` is the one of `rag-docs-backend`, without a slash at the end. If you don't know them yet, enter a placeholder and correct it afterwards. `BACKEND_URL` is fixed when the website is built, so deploy `fineprint-contracts` again after changing it.

`API_TOKEN` is copied from the backend's `FASTAPI_KEY` automatically.

Render deploys later commits by itself, but only once all of their GitHub checks have passed. If GitHub Actions is turned off for the repository, it deploys nothing new.

### Reviews in the background (optional)

Render has no free background workers, so `render.yaml` leaves this out and a review runs while the page waits. To add it, you need a RabbitMQ and a Redis address from any provider:

1. Set `RABBITMQ_URL` and `REDIS_URL` on both services.
2. Add a third service of the type **Background Worker** from `genai/Dockerfile`, with the command `python -m app.worker` and the same variables as `rag-docs-genai`.

The website shows the progress either way. If a WebSocket can't get through, the page asks every two seconds.

## 4. The website somewhere else (optional)

The website also runs on [Vercel](https://vercel.com). Pick the repository there, set **Root Directory** to `frontend` and `BACKEND_URL` to the backend's address, and leave out `fineprint-contracts` on Render. Either way the site forwards `/api` to the backend, so visitors only ever connect to one address.

## 5. GitHub

All of this is under the repository's **Settings**.

1. **Let the accuracy check run.** Under **Secrets and variables > Actions**, add the secrets `PINECONE_API_KEY` and `GOOGLE_API_KEY`. The check makes about 180 AI requests each time the AI code changes.
2. **Block changes that fail a check.** Under **Rules > Rulesets**, add a branch ruleset for `main`. Turn on **Require a pull request before merging** and **Require status checks to pass**, and add the checks `accuracy`, `genai`, `backend`, `frontend` and `docker`. On GitHub Free this needs a public repository.
3. **Erase guests on time.** A sleeping server can't erase the contracts of guests who left. On the **Variables** tab next to the secrets, set `BACKEND_URL` to the backend's Render address, and a daily job wakes it. In a public repository GitHub stops this job after 60 days without activity. You can turn it on again under **Actions > Wake the server**.

## 6. Check it

This uses the site the way a visitor would and stops at the first part that doesn't work. It makes about 20 AI requests:

```bash
node smoke-test.mjs https://fineprint-contracts.onrender.com
```

Then open the site and choose **Try a sample contract**. Click **Show on page** under a finding, compare the two versions and ask a question.

- To use the browser extension with the hosted site, put its address under **Server address** in its window.
- Free Render services sleep when idle, and the three wake up one after the other, so the first visit can take a minute or more. If you want to upload a contract in an interview, open the site shortly before.

## 7. The WhatsApp bot (optional)

People send the bot a photo or PDF of a contract. It asks which side they are on, and answers with the main risks as text and as a voice note, in Hindi or English. It has been tested with a stand-in for WhatsApp, not with WhatsApp itself.

1. At [Meta for Developers](https://developers.facebook.com/docs/whatsapp/cloud-api/get-started), create an app with WhatsApp. It comes with a test number that can write to a few phone numbers you list there.
2. On the backend's Render service, set these four values:

| Value | Where |
| --- | --- |
| `WHATSAPP_TOKEN` | An access token with the permission `whatsapp_business_messaging`. The one on the setup page stops working after a day, so make a permanent one for a system user |
| `WHATSAPP_PHONE_NUMBER_ID` | On the WhatsApp setup page. It is not the phone number itself |
| `WHATSAPP_APP_SECRET` | In the app's basic settings |
| `WHATSAPP_VERIFY_TOKEN` | Any long random text that you make up |

3. In the app's WhatsApp settings, enter `https://your-backend.onrender.com/api/v1/whatsapp` as the webhook with the same verify token, and subscribe to `messages`.
4. Send "Hello" to the number.

Each person can send 5 files a day. Voice notes use `GOOGLE_API_KEY` and a paid Gemini model, set in `genai/app/settings.py`. If the voice fails, the bot still sends the text.

To try the bot without Meta on a Mac, start the app with made-up values:

```bash
WHATSAPP_TOKEN=local WHATSAPP_PHONE_NUMBER_ID=local-phone WHATSAPP_APP_SECRET=local-secret WHATSAPP_VERIFY_TOKEN=local WHATSAPP_API_URL=http://127.0.0.1:4020 ./run-local.sh
```

Then send it a contract. This prints the conversation and saves the voice note:

```bash
cd backend && BACKEND_URL=http://localhost:5055 npm run whatsapp -- ../genai/tests/hindi-scan.png
```

## Changing the AI model

Google may switch off `gemini-3.1-flash-lite` from 7 May 2027 and recommends `gemini-3.5-flash-lite` instead ([dates](https://ai.google.dev/gemini-api/docs/deprecations), [prices](https://ai.google.dev/gemini-api/docs/pricing)). Change the name and the two prices in `genai/app/settings.py`, and open a pull request. The accuracy check then compares the new model with the old scores. Afterwards, repeat step 2 so that the scores and the saved sample come from the new model.
