# Backend

Express API for accounts, chats, messages and stored files. See the [main README](../README.md) for setup.

The full description, with every field, is at `/api/v1/docs` when the app runs. It comes from [`openapi.ts`](./openapi.ts), and a test compares it with the real routes.

All paths start with `/api/v1`. Everything except signing in needs the login cookie, except `/stats`, `/terms` and `/shared`. In the code, a contract with its files and questions is called a chat.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/user/register`, `/user/login` | Email and password |
| POST | `/user/guest` | New private guest account |
| POST | `/user/google/register`, `/user/google/login` | Google sign-in |
| GET | `/user/me` | Current user |
| PUT | `/user/logout` | Log out; erases a guest and their contracts |
| GET, POST | `/chat` | List chats, or create one from files |
| POST | `/chat/sample` | Create a chat with the sample contract |
| GET, DELETE | `/chat/:id` | Open or delete a chat |
| GET | `/chat/:id/documents/:documentId` | Original file |
| GET | `/chat/:id/documents/:documentId/text` | Text of a Word or text file |
| POST | `/chat/:id/review` | Review a document for one side. With RabbitMQ and Redis: 202 and a job |
| GET | `/chat/:id/review/:jobId` | How far that job is, and the review once it is done |
| WebSocket | `/live` | The same progress, sent as it happens |
| POST | `/chat/:id/compare` | Compare two documents for one side |
| POST | `/chat/:id/law` | Compare a document with Indian law |
| POST | `/chat/:id/practice` | Start a practice negotiation about a reviewed document |
| POST | `/chat/:id/practice/:practiceId/message`, `/finish` | Say something in it, or end it and get the score |
| GET, POST | `/whatsapp` | The WhatsApp bot. Meta calls it; 404 until it is set up |
| POST | `/chat/:id/outline` | Find the kind of contract and its dates |
| PUT | `/chat/:id/kind` | Correct the kind |
| POST | `/chat/:id/explain`, `/chat/:id/email` | Explain every clause; draft an email |
| GET | `/chat/:id/report` | The review as a Word or PDF file |
| POST, DELETE | `/chat/:id/share` | Make or remove the private link |
| POST, DELETE | `/chat/:id/comments` | Add or delete a comment |
| PUT, DELETE | `/chat/:id/feedback` | Answer "Was this right?" for a finding, or take the answer back |
| GET | `/chat/deadlines` | Dates of all contracts |
| GET | `/chat/clauses?words=` | Clauses that contain some words |
| POST | `/chat/search` | One question for all contracts |
| GET, PUT | `/user/rules` | The user's own rules |
| GET, POST, DELETE | `/user/keys` | Keys for apps such as Claude |
| POST | `/mcp` | The MCP server. Needs such a key instead of the cookie |
| GET, POST | `/shared/:token` | What a private link opens: review, document, comments |
| POST | `/terms` | Review website terms, for the extension; stores no text |
| POST | `/chat/change-name/:id` | Rename a chat |
| PUT | `/chat/delete-all` | Delete all of the user's chats |
| POST | `/message/ask` | Ask a question; streams one JSON event per line |
| GET | `/stats` | Public totals: response time, cost, check results, right and wrong votes, also for each AI model |

`GET /health` is public and has no prefix.

**Guests** are erased with their contracts once they have been away for `GUEST_HOURS` (24 by default). This is checked when the server starts and every hour after that.

**Votes** are counted without a link to the user or the contract. The clause and the user's reason are kept only if the user chose to share them. `npm run cases` goes through the shared ones and adds those you accept to the accuracy tests.

Scripts: `npm run dev`, `npm run build`, `npm start`, `npm run typecheck`, `npm test`, `npm run cases`, `npm run whatsapp` (plays WhatsApp for a local try of the bot).
