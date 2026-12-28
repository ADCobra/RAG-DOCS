# Frontend

Next.js app. See the [main README](../README.md) for setup.

| Variable (`.env.local`) | Default | Purpose |
| --- | --- | --- |
| `BACKEND_URL` | `http://localhost:5000` | Where `/api` requests are forwarded |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | none | Shows the Google button when set |

Both are fixed when the app is built, so rebuild after changing them.

| Folder | Contents |
| --- | --- |
| `src/components/workspace/` | The document viewer and the panels beside it |
| `src/lib/highlight.ts` | Finds a quote in a page and highlights it |
| `src/lib/deadlines.ts` | Coming dates and the calendar file |
| `src/lib/useReviewJobs.ts` | Follows background reviews, live or by asking |
| `src/lib/askStream.ts` | Reads an answer as it arrives |
| `src/data/eval.json` | Test scores, written by `eval.run --publish`; `null` until then |
| `src/data/sample.json` | The saved review behind `/sample`, written by `samples.save`; `null` until then, and the sample button makes a live copy |
| `src/app/globals.css` | Colors and type |
| `src/lib/brand.ts` | The product name |

Scripts: `npm run dev`, `npm run build`, `npm run lint`, `npm test`.
