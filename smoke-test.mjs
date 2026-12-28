// Uses a running copy of the app the way a visitor would, to show that all its parts work together:
//   node smoke-test.mjs [http://localhost:3000]
// It signs in as a guest and erases that guest again at the end. Against the real AI it costs about 20 requests.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const site = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const SCAN = new URL("genai/tests/hindi-scan.png", import.meta.url);
let cookie = "";

const call = async (method, path, body) => {
  const isForm = body instanceof FormData;
  const response = await fetch(`${site}/api/v1${path}`, {
    method,
    headers: { cookie, ...(body && !isForm && { "Content-Type": "application/json" }) },
    body: isForm || !body ? body : JSON.stringify(body),
  });
  cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`);
  return response;
};
const json = async (...request) => (await call(...request)).json();

const step = async (name, work) => {
  const started = Date.now();
  const result = await work();
  console.log(`ok  ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  return result;
};

await step("every service answers", async () => {
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      const page = await fetch(site);
      assert.match(await page.text(), /<title>[^<]*Fineprint/);
      return await call("GET", "/stats");
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
});

await step("a guest can sign in", async () => {
  const { user } = await json("POST", "/user/guest");
  assert(user.keptHours > 0);
});

try {
  const { chat } = await step("the sample contract opens", () => json("POST", "/chat/sample"));
  const [first, second] = chat.documents.map((document) => document._id);
  const view = { documentId: first, side: "customer", language: "en" };

  await step("its file can be read", async () => {
    const file = await call("GET", `/chat/${chat._id}/documents/${first}`);
    assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
  });
  await step("its kind and dates are found", async () => {
    const { analysis } = await json("POST", `/chat/${chat._id}/outline`, { documentId: first });
    assert.equal(analysis.result.kind, "services");
    assert(analysis.result.events.length > 0);
  });
  await step("it is reviewed, also across clauses", async () => {
    let { analysis, job } = await json("POST", `/chat/${chat._id}/review`, view);
    if (job) {
      const updates = [];
      const headers = { cookie, origin: new URL(site).origin };
      const live = new WebSocket(`${site.replace(/^http/, "ws")}/api/v1/live`, { headers });
      live.onmessage = ({ data }) => updates.push(JSON.parse(data).job.state);
      const path = `/chat/${chat._id}/review/${job.id}`;
      const deadline = Date.now() + 180_000;
      while (!["done", "failed"].includes(job.state)) {
        assert(Date.now() < deadline, `The review is still ${job.state}`);
        await new Promise((resolve) => setTimeout(resolve, 500));
        ({ analysis, job } = await json("GET", path));
      }
      assert.equal(job.state, "done");
      for (let i = 0; i < 20 && !updates.includes("done"); i++) await new Promise((resolve) => setTimeout(resolve, 100));
      assert(updates.includes("done"), "No live update arrived");
      live.close();
    }
    assert(analysis.result.findings.every((finding) => finding.quote && finding.page));
    assert(analysis.result.findings.some((finding) => finding.also?.length));
  });
  await step("it is compared with Indian law", async () => {
    const { analysis } = await json("POST", `/chat/${chat._id}/law`, view);
    assert(analysis.result.points.every((point) => point.quote && point.law_quote && point.url));
    assert.match(analysis.result.foreign_law.law, /England/);
  });
  await step("a negotiation can be practised", async () => {
    const path = `/chat/${chat._id}/practice`;
    const { practice } = await json("POST", path, view);
    await json("POST", `${path}/${practice._id}/message`, { text: "What do you need so that we can agree on 30 days?" });
    const { practice: ended } = await json("POST", `${path}/${practice._id}/finish`);
    assert(ended.result.score >= 0 && ended.result.score <= 100);
  });
  await step("its dates and clauses are in the SQL database", async () => {
    const { contracts } = await json("GET", "/chat/deadlines");
    assert(contracts[0].events.length > 0);
    const { clauses } = await json("GET", "/chat/clauses?words=late+payments");
    assert(clauses.some(({ text }) => /late payments/i.test(text)));
  });
  await step("Claude can connect with a key", async () => {
    const { secret } = await json("POST", "/user/keys", { name: "Smoke test" });
    const reply = await fetch(`${site}/api/v1/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_contracts", arguments: {} } }),
    });
    const text = await reply.text();
    assert(text.includes(chat._id), text.slice(0, 500));
  });
  await step("the versions are compared, and a moved clause is noticed", async () => {
    const { analysis } = await json("POST", `/chat/${chat._id}/compare`, {
      oldDocumentId: first,
      newDocumentId: second,
      side: "customer",
      language: "en",
    });
    assert(analysis.result.changes.some((change) => change.kind === "moved"));
  });
  await step("a question is answered with its source", async () => {
    const question = "How much notice stops the renewal?";
    const reply = await (await call("POST", "/message/ask", { chatId: chat._id, question })).text();
    const events = reply.trim().split("\n").map((line) => JSON.parse(line));
    assert(JSON.stringify(events.at(-1)).includes("cloud-services-agreement"), reply.slice(-500));
  });
  await step("a report is made", async () => {
    const report = await call("GET", `/chat/${chat._id}/report?${new URLSearchParams({ ...view, format: "docx" })}`);
    assert.equal(Buffer.from(await report.arrayBuffer()).subarray(0, 2).toString(), "PK");
  });
  await step("a Hindi scan is read", async () => {
    const form = new FormData();
    form.append("title", "Scan");
    form.append("documents", new Blob([await readFile(SCAN)], { type: "image/png" }), "scan.png");
    const { chat: scanned } = await json("POST", "/chat", form);
    assert.equal(scanned.documents[0].scannedPages, 1);
    const about = { documentId: scanned.documents[0]._id, side: "customer", language: "hi" };
    const { analysis } = await json("POST", `/chat/${scanned._id}/explain`, about);
    const text = analysis.result.clauses.map((clause) => clause.text).join(" ");
    for (const words of ["अनुबंध", "18,000"]) assert(text.includes(words), `"${words}" is missing in: ${text}`);
  });
} finally {
  await step("the guest is erased", async () => {
    await call("PUT", "/user/logout");
    const after = await fetch(`${site}/api/v1/user/me`, { headers: { cookie } });
    assert.equal(after.status, 401);
  });
}
console.log("Everything works together.");
