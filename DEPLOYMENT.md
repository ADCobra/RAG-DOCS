# Put it online

Frontend on Vercel, the two APIs on Render, database on MongoDB Atlas. The code must be in a GitHub repository that your Render and Vercel accounts can open.

## 1. Get the credentials

| Value | Where | Notes |
| --- | --- | --- |
| `MONGO_URL` | [MongoDB Atlas](https://cloud.mongodb.com), free cluster | Under **Network Access** allow `0.0.0.0/0` so Render can connect. End the address with the database name: `...mongodb.net/rag-docs` |
| `PINECONE_API_KEY` | [Pinecone](https://app.pinecone.io) | Create an index named `genai-rag-docs`, **1024 dimensions**, **cosine** |
| `GOOGLE_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) | For Gemini |

`GOOGLE_CLIENT_ID` is only for "Continue with Google". Leave it blank to hide that button.

## 2. Render

1. Choose **New > Blueprint** and pick the repository. `render.yaml` sets up both services.
2. Fill in the values it asks for. `FASTAPI_URL` is the public address of `rag-docs-genai`, such as `https://rag-docs-genai.onrender.com`. If you don't know it yet, enter a placeholder and correct it afterwards.

`API_TOKEN` is copied from the backend's `FASTAPI_KEY` automatically.

## 3. Vercel

1. Choose **Add New > Project** and pick the repository.
2. Set **Root Directory** to `frontend`.
3. Set `BACKEND_URL` to the backend's Render address, without a slash at the end. It is fixed at build time, so redeploy after changing it.
4. Deploy.

The site forwards `/api` to Render, so visitors only ever connect to the Vercel address.

## 4. Check it

Open the site and choose **Try a sample contract**. When the review appears, click **Show on page** under a finding, then compare the two versions and ask a question.

- Free Render services sleep when idle, so the first request can take about a minute. Open the site shortly before an interview.
