# Backend

Express API for accounts, chats, messages and stored files. See the [main README](../README.md) for setup.

All paths start with `/api/v1`. Everything except signing in needs the login cookie, except `/stats`. In the code, a contract with its files and questions is called a chat.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/user/register`, `/user/login` | Email and password |
| POST | `/user/guest` | New private guest account |
| POST | `/user/google/register`, `/user/google/login` | Google sign-in |
| GET | `/user/me` | Current user |
| PUT | `/user/logout` | Log out; erases a guest's data |
| GET, POST | `/chat` | List chats, or create one from files |
| POST | `/chat/sample` | Create a chat with the sample contract |
| GET, DELETE | `/chat/:id` | Open or delete a chat |
| GET | `/chat/:id/documents/:documentId` | Original file |
| GET | `/chat/:id/documents/:documentId/text` | Text of a Word or text file |
| POST | `/chat/:id/review` | Review a document for one side |
| POST | `/chat/:id/compare` | Compare two documents for one side |
| POST | `/chat/change-name/:id` | Rename a chat |
| PUT | `/chat/delete-all` | Delete all of the user's chats |
| POST | `/message/ask` | Ask a question; streams one JSON event per line |
| GET | `/stats` | Public totals: response time, cost, check results |

`GET /health` is public and has no prefix.

Scripts: `npm run dev`, `npm run build`, `npm start`, `npm run typecheck`, `npm test`.
