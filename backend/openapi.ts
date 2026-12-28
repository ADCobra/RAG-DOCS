/**
 * The description of this API, shown at /api/v1/docs. A test compares it with
 * the real routes, so a route can't be added, renamed or removed without it.
 */

type Schema = Record<string, unknown>;

const text = (description?: string): Schema => ({ type: "string", ...(description && { description }) });
const whole = (description?: string): Schema => ({ type: "integer", ...(description && { description }) });
const choice = (...values: string[]): Schema => ({ type: "string", enum: values });
const list = (items: Schema): Schema => ({ type: "array", items });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
/** Every property is required, except those whose name ends in "?". */
const object = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  properties: Object.fromEntries(Object.entries(properties).map(([name, value]) => [name.replace(/\?$/, ""), value])),
  required: Object.keys(properties).filter((name) => !name.endsWith("?")),
});

const json = (schema: Schema) => ({ content: { "application/json": { schema } } });
const reply = (properties: Record<string, Schema> = {}, description = "Done") => ({
  description,
  ...json(object({ success: { type: "boolean" }, ...properties })),
});
const file = (description: string, type = "application/octet-stream") => ({
  description,
  content: { [type]: { schema: { type: "string", format: "binary" } } },
});

const PROBLEMS: Record<number, string> = {
  400: "Something in the request is missing or wrong",
  401: "Not logged in, or not signed",
  403: "Not allowed",
  409: "It changed in the meantime",
  404: "Not found, or it belongs to someone else",
  422: "The file can't be read or is too long",
  429: "Too many requests",
  502: "The AI service could not do it",
};

interface Route {
  tag: string;
  summary: string;
  about?: string;
  body?: Schema;
  bodyType?: string;
  query?: Record<string, Schema>;
  replies?: Record<number, object>;
  problems?: number[];
  /** Who may call it. A login cookie, unless it says otherwise. */
  access?: "anyone" | "key";
}

const describe = (path: string, route: Route) => {
  const access = route.access ?? "cookie";
  const problems = [...(route.problems ?? []), ...(access === "anyone" ? [] : [401])].sort();
  return {
    tags: [route.tag],
    summary: route.summary,
    ...(route.about && { description: route.about }),
    security: access === "anyone" ? [] : [{ [access]: [] }],
    parameters: [
      ...[...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: "path", required: true, schema: text() })),
      ...Object.entries(route.query ?? {}).map(([name, schema]) => ({
        name: name.replace(/\?$/, ""),
        in: "query",
        required: !name.endsWith("?"),
        schema,
      })),
    ],
    ...(route.body && {
      requestBody: { required: true, content: { [route.bodyType ?? "application/json"]: { schema: route.body } } },
    }),
    responses: {
      ...(route.replies ?? { 200: reply() }),
      ...Object.fromEntries(
        problems.map((status) => [status, { description: PROBLEMS[status], ...json(ref("Problem")) }]),
      ),
    },
  };
};

const side = choice("customer", "supplier");
const language = choice("en", "hi");
const view = { documentId: text(), side, "language?": language };
const user = { user: ref("User") };
const analysis = { analysis: ref("Analysis") };
const chat = { chat: ref("Contract") };
const AI = [400, 404, 422, 429, 502];

const ROUTES: Record<string, Record<string, Route>> = {
  "/user/me": { get: { tag: "Accounts", summary: "Who is logged in", replies: { 200: reply(user) } } },
  "/user/register": {
    post: {
      tag: "Accounts",
      summary: "Create an account",
      access: "anyone",
      body: object({ name: text(), email: text(), password: text("At least 8 characters") }),
      replies: { 201: reply(user, "Created. A cookie keeps the user logged in") },
      problems: [400, 429],
    },
  },
  "/user/login": {
    post: {
      tag: "Accounts",
      summary: "Log in",
      access: "anyone",
      body: object({ email: text(), password: text() }),
      replies: { 200: reply(user) },
      problems: [400, 401, 429],
    },
  },
  "/user/guest": {
    post: {
      tag: "Accounts",
      summary: "Try it without an account",
      about: "Makes a private account that is erased, with its contracts, about a day after the last visit.",
      access: "anyone",
      replies: { 201: reply(user) },
      problems: [429],
    },
  },
  "/user/google/register": {
    post: {
      tag: "Accounts",
      summary: "Create an account with Google",
      access: "anyone",
      body: object({ token: text("Google's ID token") }),
      replies: { 201: reply(user) },
      problems: [400, 429],
    },
  },
  "/user/google/login": {
    post: {
      tag: "Accounts",
      summary: "Log in with Google",
      access: "anyone",
      body: object({ token: text("Google's ID token") }),
      replies: { 200: reply(user) },
      problems: [400, 404, 429],
    },
  },
  "/user/logout": { put: { tag: "Accounts", summary: "Log out", about: "Also erases a guest's account and contracts." } },
  "/user/rules": {
    get: { tag: "Accounts", summary: "The user's own rules", replies: { 200: reply({ rules: list(text()) }) } },
    put: {
      tag: "Accounts",
      summary: "Replace the rules",
      about: "Every review also checks the contract against these.",
      body: object({ rules: { ...list(text("At most 300 characters")), maxItems: 20 } }),
      replies: { 200: reply({ rules: list(text()) }) },
      problems: [400],
    },
  },
  "/user/keys": {
    get: { tag: "Connected apps", summary: "The user's app keys", replies: { 200: reply({ keys: list(ref("AppKey")) }) } },
    post: {
      tag: "Connected apps",
      summary: "Make a key for an app, such as Claude",
      about: "The secret is shown only here. It works for 90 days, or until it is removed.",
      body: object({ name: text("At most 60 characters") }),
      replies: { 201: reply({ key: ref("AppKey"), secret: text() }) },
      problems: [400],
    },
  },
  "/user/keys/{keyId}": {
    delete: { tag: "Connected apps", summary: "Remove a key, which stops the app at once", problems: [404] },
  },
  "/mcp": {
    post: {
      tag: "Connected apps",
      summary: "The MCP server",
      about:
        "For apps that speak the Model Context Protocol. Tools: list_contracts, read_contract, search_clauses, " +
        "list_deadlines, review_contract, check_indian_law and ask_contract.",
      access: "key",
      body: { type: "object", description: "One JSON-RPC message" },
      replies: { 200: { description: "A JSON-RPC reply, as JSON or as an event stream" } },
      problems: [400, 429],
    },
  },
  "/chat": {
    get: { tag: "Contracts", summary: "All contracts", replies: { 200: reply({ chats: list(ref("Contract")) }) } },
    post: {
      tag: "Contracts",
      summary: "Add a contract",
      about: "One PDF, Word, text or image file of at most 10 MB, or two versions of the same contract, oldest first.",
      bodyType: "multipart/form-data",
      body: object({ title: text(), documents: list({ type: "string", format: "binary" }) }),
      replies: { 201: reply(chat) },
      problems: [400, 422, 429, 502],
    },
  },
  "/chat/sample": {
    post: { tag: "Contracts", summary: "Add the sample contract", replies: { 201: reply(chat) }, problems: [429, 502] },
  },
  "/chat/change-name/{id}": {
    post: {
      tag: "Contracts",
      summary: "Rename a contract",
      body: object({ newName: text() }),
      replies: { 200: reply(chat) },
      problems: [400, 404],
    },
  },
  "/chat/delete-all": { put: { tag: "Contracts", summary: "Delete every contract", problems: [502] } },
  "/chat/deadlines": {
    get: {
      tag: "All contracts at once",
      summary: "Every date in every contract",
      about: "From PostgreSQL. Of two versions of a contract, only the last one counts.",
      replies: { 200: reply({ contracts: list(ref("Deadlines")) }) },
      problems: [502],
    },
  },
  "/chat/clauses": {
    get: {
      tag: "All contracts at once",
      summary: "Find clauses by their words",
      about: "PostgreSQL full-text search, best match first. No AI is involved.",
      query: { words: text('Such as: late payment, or "sole discretion"') },
      replies: { 200: reply({ clauses: list(ref("Clause")) }) },
      problems: [400, 429, 502],
    },
  },
  "/chat/search": {
    post: {
      tag: "All contracts at once",
      summary: "Ask every contract one question",
      body: object({ question: text("At most 500 characters") }),
      replies: {
        200: reply({ rows: list({ type: "object" }), skipped: whole("Older documents that were left out") }),
      },
      problems: [400, 429, 502],
    },
  },
  "/chat/{id}": {
    get: {
      tag: "Contracts",
      summary: "One contract with everything known about it",
      replies: {
        200: reply({
          ...chat,
          messages: list(ref("Message")),
          analyses: list(ref("Analysis")),
          comments: list({ type: "object" }),
          feedback: list({ type: "object" }),
          share: { type: ["object", "null"] },
          practices: { ...list(ref("Practice")), description: "Newest first" },
          jobs: { ...list(ref("Job")), description: "Reviews that are still running" },
        }),
      },
      problems: [404],
    },
    delete: { tag: "Contracts", summary: "Delete a contract and all that belongs to it", problems: [404, 502] },
  },
  "/chat/{id}/kind": {
    put: {
      tag: "Contracts",
      summary: "Correct the kind of contract",
      body: object({ kind: choice("services", "rental", "employment", "nda", "freelance") }),
      replies: { 200: reply(chat) },
      problems: [400, 404],
    },
  },
  "/chat/{id}/documents/{documentId}": {
    get: { tag: "Contracts", summary: "The original file", replies: { 200: file("The file") }, problems: [404] },
  },
  "/chat/{id}/documents/{documentId}/text": {
    get: {
      tag: "Contracts",
      summary: "The readable text",
      replies: { 200: reply({ pages: list({ type: "object" }) }) },
      problems: [404, 502],
    },
  },
  "/chat/{id}/outline": {
    post: {
      tag: "Analyses",
      summary: "Read the kind of contract, the parties and the dates",
      body: object({ documentId: text() }),
      replies: { 200: reply({ ...analysis, ...chat }) },
      problems: AI,
    },
  },
  "/chat/{id}/review": {
    post: {
      tag: "Analyses",
      summary: "Review a contract for one side",
      about:
        "With RabbitMQ and Redis, the review runs in the background: the reply is 202 with a job. Progress then arrives " +
        'on the WebSocket at /api/v1/live as {"type": "job", "job": …}, or from the address below. Without them, the ' +
        "reply is the finished review.",
      body: object(view),
      replies: { 200: reply(analysis, "The finished review"), 202: reply({ job: ref("Job") }, "Started in the background") },
      problems: AI,
    },
  },
  "/chat/{id}/review/{jobId}": {
    get: {
      tag: "Analyses",
      summary: "How far a background review is",
      replies: {
        200: reply({ job: ref("Job"), analysis: { anyOf: [ref("Analysis"), { type: "null" }] } }),
      },
      problems: [404],
    },
  },
  "/chat/{id}/explain": {
    post: {
      tag: "Analyses",
      summary: "Explain every clause in plain words",
      body: object(view),
      replies: { 200: reply(analysis) },
      problems: AI,
    },
  },
  "/chat/{id}/law": {
    post: {
      tag: "Analyses",
      summary: "Compare a contract with Indian law",
      about:
        "Only with sections copied from the government's India Code. Every point quotes the clause and the section, and " +
        "a point whose quotes can't be found is dropped.",
      body: object(view),
      replies: { 200: reply(analysis) },
      problems: AI,
    },
  },
  "/chat/{id}/practice": {
    post: {
      tag: "Negotiation practice",
      summary: "Start a practice talk",
      about: "The AI plays the other side. It needs a finished review for the same side and language.",
      body: object({ ...view, "level?": choice("easy", "normal", "hard") }),
      replies: { 201: reply({ practice: ref("Practice") }) },
      problems: AI,
    },
  },
  "/chat/{id}/practice/{practiceId}/message": {
    post: {
      tag: "Negotiation practice",
      summary: "Say something to the other side",
      body: object({ text: text("At most 1000 characters. A talk has at most 12 of these") }),
      replies: { 200: reply({ practice: ref("Practice") }) },
      problems: [400, 404, 409, 429, 502],
    },
  },
  "/chat/{id}/practice/{practiceId}/finish": {
    post: {
      tag: "Negotiation practice",
      summary: "End the talk and get a score",
      about: "The result also shows how far the other side would have gone.",
      replies: { 200: reply({ practice: ref("Practice") }) },
      problems: [400, 404, 409, 429, 502],
    },
  },
  "/chat/{id}/compare": {
    post: {
      tag: "Analyses",
      summary: "Compare two versions",
      body: object({ oldDocumentId: text(), newDocumentId: text(), side, "language?": language }),
      replies: { 200: reply(analysis) },
      problems: AI,
    },
  },
  "/chat/{id}/email": {
    post: {
      tag: "Analyses",
      summary: "Draft an email that asks for changes",
      body: object(view),
      replies: { 200: reply(analysis) },
      problems: AI,
    },
  },
  "/chat/{id}/report": {
    get: {
      tag: "Analyses",
      summary: "Download the review as a file",
      query: { documentId: text(), side, "language?": language, "format?": choice("pdf", "docx") },
      replies: { 200: file("The report") },
      problems: [400, 404, 429, 502],
    },
  },
  "/chat/{id}/share": {
    post: {
      tag: "Sharing",
      summary: "Make a link to one review",
      about: "Works for 30 days. A new link replaces the old one.",
      body: object(view),
      replies: { 201: reply({ share: { type: "object" } }) },
      problems: [400, 404],
    },
    delete: { tag: "Sharing", summary: "Stop sharing", problems: [404] },
  },
  "/chat/{id}/comments": {
    post: {
      tag: "Sharing",
      summary: "Comment on a clause as the owner",
      body: object({ documentId: text(), quote: text(), text: text() }),
      replies: { 201: reply({ comment: { type: "object" } }) },
      problems: [400, 404, 429],
    },
  },
  "/chat/{id}/comments/{commentId}": { delete: { tag: "Sharing", summary: "Remove a comment", problems: [404] } },
  "/chat/{id}/feedback": {
    put: {
      tag: "Analyses",
      summary: "Say whether a finding was right",
      body: object({
        ...view,
        clause: text(),
        risk: ref("Risk"),
        quote: text(),
        correct: { type: "boolean" },
        "expected?": choice("none", "high", "medium", "low", "explanation"),
        "note?": text(),
        "shared?": { type: "boolean", description: "Whether the clause may become a test" },
        "quotes?": list(text()),
      }),
      replies: { 200: reply({ feedback: { type: "object" } }) },
      problems: [400, 404, 429],
    },
  },
  "/chat/{id}/feedback/{feedbackId}": { delete: { tag: "Analyses", summary: "Take a vote back", problems: [404] } },
  "/message/ask": {
    post: {
      tag: "Questions",
      summary: "Ask about a contract",
      about:
        "The reply is a stream with one JSON object per line: `step` (a tool that the AI used), `delta` (more of the " +
        "answer), `replace` (a corrected answer), and at the end `saved` or `error`.",
      body: object({ chatId: text(), question: text("At most 5000 characters") }),
      replies: { 200: file("The events", "application/x-ndjson") },
      problems: [400, 404, 429, 502],
    },
  },
  "/shared/{token}": {
    get: {
      tag: "Sharing",
      summary: "What a link shows",
      access: "anyone",
      replies: { 200: reply({ title: text(), review: ref("Review"), comments: list({ type: "object" }) }) },
      problems: [404, 429],
    },
  },
  "/shared/{token}/document": {
    get: {
      tag: "Sharing",
      summary: "The shared file",
      access: "anyone",
      replies: { 200: file("The file") },
      problems: [404, 429],
    },
  },
  "/shared/{token}/document/text": {
    get: { tag: "Sharing", summary: "The shared file's text", access: "anyone", problems: [404, 429, 502] },
  },
  "/shared/{token}/comments": {
    post: {
      tag: "Sharing",
      summary: "Comment as a visitor",
      access: "anyone",
      body: object({ name: text(), quote: text(), text: text() }),
      replies: { 201: reply({ comment: { type: "object" } }) },
      problems: [400, 404, 429],
    },
  },
  "/terms": {
    post: {
      tag: "Public",
      summary: "Review a website's terms",
      about: "For the browser extension. The text is not stored.",
      access: "anyone",
      body: object({ text: text("200 to 400,000 characters"), "language?": language }),
      replies: { 200: reply({ result: ref("Review") }) },
      problems: [400, 429, 502],
    },
  },
  "/whatsapp": {
    get: {
      tag: "Public",
      summary: "Meta's check of the bot's address",
      access: "anyone",
      query: { "hub.mode": text(), "hub.verify_token": text(), "hub.challenge": text() },
      replies: { 200: { description: "The challenge, as text" } },
      problems: [403, 404],
    },
    post: {
      tag: "Public",
      summary: "Messages to the WhatsApp bot",
      about: "Only for Meta, whose signature is checked. 404 when the bot is not set up.",
      access: "anyone",
      body: { type: "object", description: "A WhatsApp webhook" },
      problems: [401, 404],
    },
  },
  "/stats": {
    get: {
      tag: "Public",
      summary: "Speed, cost and quality of the AI requests",
      access: "anyone",
      replies: {
        200: reply({
          requests: list({ type: "object" }),
          models: list({ type: "object", description: "The same for each AI model, with how often it took over" }),
          verdicts: { type: "object" },
          ratings: object({ right: whole(), wrong: whole() }),
        }),
      },
      problems: [429],
    },
  },
};

const schemas = {
  Problem: object({ success: { type: "boolean", const: false }, message: text("Can be shown to the user") }),
  User: object({
    _id: text(),
    name: text(),
    email: text(),
    provider: choice("local", "google", "guest"),
    "keptHours?": whole("For guests: how long they can stay away before they are erased"),
  }),
  AppKey: object({ _id: text(), name: text(), createdAt: text(), "lastUsedAt?": text(), expiresAt: text() }),
  Contract: object({
    _id: text(),
    title: text(),
    documents: list(object({ _id: text(), name: text(), scannedPages: whole("Pages read from a scan or photo") })),
    "kind?": choice("services", "rental", "employment", "nda", "freelance"),
  }),
  Risk: choice("high", "medium", "low"),
  Review: object({
    kind: text(),
    findings: list(ref("Finding")),
    missing: list(object({ label: text(), why: { type: ["string", "null"] } })),
    "rules?": list({ type: "object" }),
    "read_together?": { type: "boolean", description: "False when the check for risks between clauses failed" },
  }),
  Finding: object({
    clause: text(),
    label: text(),
    risk: ref("Risk"),
    title: text(),
    page: { type: ["integer", "null"] },
    quote: text("Word for word from the contract"),
    why: text(),
    suggestion: text(),
    wording: text("A fairer clause"),
    "also?": list({ type: "object", description: "The other clauses, when several are risky together" }),
  }),
  Analysis: object({
    _id: text(),
    chatId: text(),
    kind: choice("outline", "review", "explain", "compare", "email", "law"),
    documentIds: list(text()),
    "side?": side,
    language,
    result: { type: "object", description: "A Review when the kind is review" },
    "writtenBy?": text("The AI model"),
  }),
  Practice: object({
    _id: text(),
    chatId: text(),
    documentId: text(),
    side,
    language,
    level: choice("easy", "normal", "hard"),
    points: list(
      object({
        number: whole(),
        label: text(),
        title: text(),
        goal: text("What to ask for"),
        status: choice("open", "moving", "agreed", "refused"),
        terms: text("What is on the table"),
      }),
    ),
    messages: list(object({ role: choice("user", "other"), text: text() })),
    "result?": { type: "object", description: "Set at the end: score, results, skills, summary and better_line" },
  }),
  Job: object({
    id: text(),
    chatId: text(),
    documentId: text(),
    side,
    language,
    state: choice("waiting", "running", "done", "failed"),
    done: whole("AI requests that are finished"),
    total: whole("AI requests in all"),
    found: whole("Clauses reported so far"),
  }),
  Message: object({ _id: text(), role: choice("user", "assistant"), content: text(), "metadata?": { type: "object" } }),
  Deadlines: object({
    chatId: text(),
    title: text(),
    documentId: text(),
    name: text(),
    events: list(
      object({
        kind: choice("start", "renewal", "end", "notice", "payment", "other"),
        title: text(),
        date: { type: "string", format: "date" },
        every_months: whole("0 when it happens once"),
        working: { type: ["string", "null"], description: "How the date was worked out" },
        page: { type: ["integer", "null"] },
        quote: text(),
      }),
    ),
  }),
  Clause: object({
    chatId: text(),
    title: text(),
    documentId: text(),
    name: text(),
    heading: { type: ["string", "null"] },
    page: { type: ["integer", "null"] },
    text: text(),
    quote: text(),
  }),
};

const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Fineprint API",
    version: "1.0.0",
    description: "Reviews contracts, answers questions about them with citations, and keeps track of their dates.",
  },
  servers: [{ url: "/api/v1" }],
  paths: Object.fromEntries(
    Object.entries(ROUTES).map(([path, methods]) => [
      path,
      Object.fromEntries(Object.entries(methods).map(([method, route]) => [method, describe(path, route)])),
    ]),
  ),
  components: {
    schemas,
    securitySchemes: {
      cookie: { type: "apiKey", in: "cookie", name: "token", description: "Set by logging in" },
      key: { type: "http", scheme: "bearer", description: "An app key that starts with fp_" },
    },
  },
};

export const docsPage = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Fineprint API</title>
    <link rel="stylesheet" href="/api/v1/docs/swagger-ui.css" />
  </head>
  <body>
    <div id="docs"></div>
    <script src="/api/v1/docs/swagger-ui-bundle.js"></script>
    <script>SwaggerUIBundle({ url: "/api/v1/openapi.json", dom_id: "#docs", defaultModelsExpandDepth: 0 });</script>
  </body>
</html>
`;

export default openapi;
