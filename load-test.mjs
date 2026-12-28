// Measures how fast the app answers when many people use it at once:
//   node load-test.mjs [http://localhost:3000] [name for the saved result]
//
// Run it against ./run-local.sh without keys. The placeholder AI takes exactly one second per request,
// so the numbers show what the app adds and how well it uses the AI. They say nothing about a real model's speed.
// It signs in as guests and erases them again at the end.
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";

const site = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const name = process.argv[3];
const GUESTS = 10;
const CONTRACTS = 6; // for each guest, in two versions
const AT_ONCE = 30;
const SECONDS = 8;

class Guest {
  cookie = "";
  async call(method, path, body) {
    const isForm = body instanceof FormData;
    const response = await fetch(`${site}/api/v1${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body && !isForm && { "Content-Type": "application/json" }) },
      body: isForm || !body ? body : JSON.stringify(body),
    });
    this.cookie = response.headers.get("set-cookie")?.split(";")[0] ?? this.cookie;
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 200)}`);
    return text;
  }
  json = async (...request) => JSON.parse(await this.call(...request));
}

const percentile = (times, p) => {
  const sorted = [...times].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
};
const summary = (times) => ({ requests: times.length, p50: percentile(times, 0.5), p95: percentile(times, 0.95) });

const timed = async (work) => {
  const started = performance.now();
  await work();
  return performance.now() - started;
};

/** AT_ONCE visitors who each send the next request as soon as the last one is answered. */
const steady = async (request) => {
  const times = [];
  const until = performance.now() + SECONDS * 1000;
  let failed = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async (_, i) => {
      while (performance.now() < until) {
        try {
          times.push(await timed(() => request(guests[i % guests.length])));
        } catch {
          failed++;
        }
      }
    }),
  );
  return { ...summary(times), perSecond: Math.round(times.length / SECONDS), failed };
};

/** About 130 pages of clauses, a few of them risky. */
const longContract = () => {
  const lines = ["SERVICES AGREEMENT", ""];
  for (let n = 1; lines.join("\n").length < 330_000; n++) {
    lines.push(
      `${n}. Service schedule ${n}`,
      `${n}.1 The Supplier will provide service ${n} to the Customer in line with the description in this schedule and with reasonable skill and care.`,
      `${n}.2 The Customer will give the Supplier the access and information that service ${n} needs within ${(n % 9) + 2} working days of a request.`,
      n % 7 === 0
        ? `${n}.3 Late payments for service ${n} are charged interest of ${(n % 5) + 1} percent for each month.`
        : `${n}.3 Each party will name one contact person for service ${n} and will tell the other when that person changes.`,
      "",
    );
  }
  return lines.join("\n");
};

/** Runs a review to its end, whether the app answers at once or works in the background. */
const review = async (guest, chatId, documentId) => {
  const started = Date.now();
  const about = { documentId, side: "customer", language: "en" };
  const first = await guest.json("POST", `/chat/${chatId}/review`, about);
  if (first.analysis) return first.analysis;
  for (;;) {
    const { job, analysis } = await guest.json("GET", `/chat/${chatId}/review/${first.job.id}`);
    if (analysis) return analysis;
    if (job.state === "failed" || Date.now() - started > 300_000) throw new Error("The review did not finish");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};

const results = {};
const measure = async (label, work) => {
  results[label] = await work();
  console.log(label.padEnd(48), JSON.stringify(results[label]));
};

const guests = Array.from({ length: GUESTS }, () => new Guest());
try {
  console.log(`Preparing ${GUESTS} guests with ${CONTRACTS} contracts each`);
  await Promise.all(
    guests.map(async (guest) => {
      await guest.json("POST", "/user/guest");
      for (let i = 0; i < CONTRACTS; i++) {
        const { chat } = await guest.json("POST", "/chat/sample");
        guest.chat = chat;
        await guest.json("POST", `/chat/${chat._id}/outline`, { documentId: chat.documents[1]._id });
      }
    }),
  );
  await Promise.all(guests.map((g) => review(g, g.chat._id, g.chat.documents[0]._id)));

  await measure("Open the list of contracts", () => steady((g) => g.call("GET", "/chat")));
  await measure("Open one contract", () => steady((g) => g.call("GET", `/chat/${g.chat._id}`)));
  await measure("Open the timeline", () => steady((g) => g.call("GET", "/chat/deadlines")));
  await measure("Ask a question (10 at once)", async () =>
    summary(
      await Promise.all(
        guests.map((g) =>
          timed(async () => {
            const reply = await g.call("POST", "/message/ask", {
              chatId: g.chat._id,
              question: "How much notice stops the renewal?",
            });
            if (!reply.includes('"saved"')) throw new Error("The question was not answered");
          }),
        ),
      ),
    ),
  );

  const long = async (guest) => {
    const form = new FormData();
    form.append("title", "Long contract");
    // Different for every guest, so that nothing can be answered from an earlier review.
    form.append("documents", new Blob([`${guest.cookie.slice(-20)}\n${longContract()}`]), "long.txt");
    const { chat } = await guest.json("POST", "/chat", form);
    return () => review(guest, chat._id, chat.documents[0]._id);
  };
  const one = await long(guests[0]);
  await measure("Review a 130-page contract", async () => ({ ms: Math.round(await timed(one)) }));
  const several = await Promise.all(guests.slice(1, 6).map(long));
  await measure("Review five 130-page contracts at once", async () => ({
    ms: Math.round(await timed(() => Promise.all(several.map((run) => run())))),
  }));
} finally {
  await Promise.allSettled(guests.map((guest) => guest.call("PUT", "/user/logout")));
}

if (name) {
  await mkdir("load-tests", { recursive: true });
  const about = {
    date: new Date().toISOString().slice(0, 10),
    computer: `${os.cpus()[0].model}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB`,
    ai: "placeholder that takes 1 second per request",
  };
  await writeFile(`load-tests/${name}.json`, JSON.stringify({ ...about, results }, null, 2) + "\n");
}
