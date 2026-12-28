import fs from "fs/promises";
import http from "http";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Router } from "express";
import { WebSocket } from "ws";
import app from "../app";
import openapi from "../openapi";
import chatRouter from "../routers/chatRouter";
import messageRouter from "../routers/messageRouter";
import sharedRouter from "../routers/sharedRouter";
import userRouters from "../routers/userRouters";
import AppKey from "../models/appKeyModel";
import { goLive, LIVE_PATH, tell } from "../utils/live";
import Chat from "../models/chatModels";
import Message from "../models/MessageModel";
import User from "../models/userModel";
import Analysis from "../models/analysisModel";
import Comment from "../models/commentModel";
import Feedback from "../models/feedbackModel";
import Metric from "../models/metricModel";
import Rating from "../models/ratingModel";
import Practice from "../models/practiceModel";
import Share from "../models/shareModel";
import { decide, readCases, waitingRatings } from "../utils/cases";
import { eraseIdleGuests } from "../utils/guests";

// A stand-in for the FastAPI service that records what it was asked.
let calls: { method: string; url: string; auth?: string; body: string }[] = [];
let respond: (url: string) => { status: number; body: unknown; headers?: Record<string, string> };

const lines = (...events: object[]) => events.map((event) => JSON.stringify(event) + "\n").join("");
const metrics = { total_ms: 2000, first_word_ms: 500, cost_usd: 0.001 };
const source = { number: 1, document_id: "d", file_name: "a.pdf", page: 3, snippet: "text" };
const steps = [{ kind: "search", detail: ["trial length"] }, { kind: "read", detail: 5 }];
const done = { type: "done", answer: "Forty days [1].", verdict: "supported", steps, sources: [source], metrics };
const defaultRespond = (url: string) => {
  if (url.endsWith("/ask")) {
    return { status: 200, body: lines({ type: "step", ...steps[0] }, { type: "delta", text: "Forty" }, done) };
  }
  if (url.endsWith("/prepare")) return { status: 204, body: "" };
  if (url.includes("/contracts/")) return { status: 200, body: { result: { from: url }, metrics } };
  return { status: 200, body: { success: true } };
};

const genai = http.createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on("data", (part) => parts.push(part));
  req.on("end", () => {
    calls.push({
      method: req.method!,
      url: req.url!,
      auth: req.headers.authorization,
      body: Buffer.concat(parts).toString(),
    });
    const { status, body, headers } = respond(req.url!);
    res.writeHead(status, { "Content-Type": "application/json", ...headers }).end(typeof body === "string" ? body : JSON.stringify(body));
  });
});

let mongo: MongoMemoryServer;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await new Promise<void>((resolve) => genai.listen(0, "127.0.0.1", resolve));
  process.env.FASTAPI_URL = `http://127.0.0.1:${(genai.address() as AddressInfo).port}`;
  process.env.FASTAPI_KEY = "service-key";
  process.env.JWT_SECRET = "test-secret";
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
  genai.close();
});

beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
  calls = [];
  respond = defaultRespond;
});

const guest = async () => {
  const agent = request.agent(app);
  await agent.post("/api/v1/user/guest").expect(201);
  return agent;
};

const createChat = async (agent: Awaited<ReturnType<typeof guest>>) => {
  const res = await agent
    .post("/api/v1/chat")
    .field("title", "Trip")
    .attach("documents", Buffer.from("%PDF-fake"), "résumé.pdf")
    .expect(201);
  return res.body.chat;
};

const storedFiles = () => mongoose.connection.db!.collection("documents.files").countDocuments();

describe("accounts", () => {
  const ada = { name: "Ada", email: "ada@example.com", password: "correct horse" };

  it("registers and logs in without ever returning the password hash", async () => {
    const registered = await request(app).post("/api/v1/user/register").send(ada).expect(201);
    const loggedIn = await request(app).post("/api/v1/user/login").send(ada).expect(200);
    for (const res of [registered, loggedIn]) {
      expect(JSON.stringify(res.body)).not.toContain("$2b$");
      expect(res.body.user.email).toBe(ada.email);
    }
  });

  it("rejects wrong passwords, short passwords and query objects", async () => {
    await request(app).post("/api/v1/user/register").send(ada);
    await request(app).post("/api/v1/user/login").send({ ...ada, password: "nope" }).expect(401);
    await request(app).post("/api/v1/user/login").send({ ...ada, email: { $gt: "" } }).expect(400);
    await request(app).post("/api/v1/user/register").send({ ...ada, email: "b@x.y", password: "short" }).expect(400);
  });

  it("gives each guest a separate account and erases it on logout", async () => {
    const [first, second] = [await guest(), await guest()];
    await createChat(first);
    expect((await second.get("/api/v1/chat")).body.chats).toEqual([]);

    await first.put("/api/v1/user/logout").expect(200);
    expect(await User.countDocuments()).toBe(1);
    expect(await Chat.countDocuments()).toBe(0);
    await first.get("/api/v1/user/me").expect(401);
  });
});

describe("guests who leave without logging out", () => {
  const HOUR = 60 * 60 * 1000;
  /** Makes everyone's last visit this long ago. */
  const wait = (hours: number) => {
    const then = new Date(Date.now() - hours * HOUR);
    return User.collection.updateMany({}, { $set: { createdAt: then, lastSeenAt: then } });
  };

  it("erases everything they added once they have been away for a day", async () => {
    respond = respondWithResults;
    const agent = await guest();
    const chat = await createChat(agent);
    const base = `/api/v1/chat/${chat._id}`;
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    await ask(agent, chat._id, "Hi");
    await agent.post(`${base}/review`).send(view).expect(200);
    await agent.post(`${base}/share`).send(view).expect(201);
    await agent.post(`${base}/comments`).send({ ...view, quote: "q", text: "t" }).expect(201);
    await agent.put(`${base}/feedback`).send({ ...view, ...finding("high"), correct: true }).expect(200);

    await wait(23);
    expect(await eraseIdleGuests()).toBe(0);
    await wait(25);
    expect(await eraseIdleGuests()).toBe(1);

    for (const model of [User, Chat, Message, Analysis, Share, Comment, Feedback] as mongoose.Model<any>[]) {
      expect([model.modelName, await model.countDocuments()]).toEqual([model.modelName, 0]);
    }
    expect(await storedFiles()).toBe(0);
    expect(calls.at(-1)).toMatchObject({ method: "DELETE" });
    expect(calls.at(-1)!.url).toContain("/documents/user-delete/");
    await agent.get("/api/v1/user/me").expect(401);
  });

  it("keeps guests who came back, and everyone with an account", async () => {
    const account = { name: "Ada", email: "ada@example.com", password: "correct horse" };
    await request(app).post("/api/v1/user/register").send(account).expect(201);
    const [active, away] = [await guest(), await guest()];
    await createChat(active);
    await createChat(away);
    await wait(25);
    const { user } = (await active.get("/api/v1/user/me").expect(200)).body; // any request counts as a visit
    expect(user.keptHours).toBe(24);

    expect(await eraseIdleGuests()).toBe(1);
    expect((await active.get("/api/v1/chat").expect(200)).body.chats).toHaveLength(1);
    await away.get("/api/v1/chat").expect(401);
    const loggedIn = await request(app).post("/api/v1/user/login").send(account).expect(200);
    expect(loggedIn.body.user.keptHours).toBeUndefined();
  });

  it("closes the account and tries again later when the search index can't be cleared", async () => {
    const agent = await guest();
    await createChat(agent);
    await wait(25);
    respond = () => ({ status: 500, body: {} });
    expect(await eraseIdleGuests()).toBe(0);
    await agent.get("/api/v1/chat").expect(401);
    expect(await Chat.countDocuments()).toBe(1);

    respond = defaultRespond;
    expect(await eraseIdleGuests()).toBe(1);
    expect([await Chat.countDocuments(), await storedFiles()]).toEqual([0, 0]);
  });
});

describe("privacy between users", () => {
  it("hides a chat, its documents and its answers from everyone else", async () => {
    const owner = await guest();
    const chat = await createChat(owner);
    const stranger = await guest();
    calls = [];

    await stranger.get(`/api/v1/chat/${chat._id}`).expect(404);
    await stranger.get(`/api/v1/chat/${chat._id}/documents/${chat.documents[0]._id}`).expect(404);
    await stranger.delete(`/api/v1/chat/${chat._id}`).expect(404);
    await stranger.post(`/api/v1/chat/change-name/${chat._id}`).send({ newName: "x" }).expect(404);
    const [documentId, side] = [chat.documents[0]._id, "customer"];
    await stranger.get(`/api/v1/chat/${chat._id}/documents/${documentId}/text`).expect(404);
    await stranger.post(`/api/v1/chat/${chat._id}/review`).send({ documentId, side }).expect(404);
    await stranger
      .post(`/api/v1/chat/${chat._id}/compare`)
      .send({ oldDocumentId: documentId, newDocumentId: documentId, side })
      .expect(404);
    await stranger.post("/api/v1/message/ask").send({ chatId: chat._id, question: "Secret?" }).expect(404);

    expect(calls).toEqual([]);
    expect(await Message.countDocuments()).toBe(0);
  });

  it("requires a login", async () => {
    await request(app).get("/api/v1/chat").expect(401);
    await request(app).post("/api/v1/message/ask").send({}).expect(401);
  });
});

describe("uploading", () => {
  it("indexes the file and serves the original back", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    expect(chat.documents[0].name).toBe("résumé.pdf");
    expect(calls.map((call) => call.url)).toEqual(["/api/v1/contracts/prepare", "/api/v1/documents/upload"]);
    expect(calls[1].auth).toBe("Bearer service-key");
    expect(calls[1].body).toContain(chat.documents[0]._id);

    const file = await agent.get(`/api/v1/chat/${chat._id}/documents/${chat.documents[0]._id}`).expect(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(file.body.toString()).toBe("%PDF-fake");
  });

  it("passes on why a file was rejected and keeps nothing", async () => {
    respond = () => ({ status: 422, body: { detail: '"a.pdf" has no readable text' } });
    const agent = await guest();
    const res = await agent.post("/api/v1/chat").field("title", "t").attach("documents", Buffer.from("x"), "a.pdf");
    expect(res.status).toBe(422);
    expect(res.body.message).toBe('"a.pdf" has no readable text');
    expect(await Chat.countDocuments()).toBe(0);
    expect(await storedFiles()).toBe(0);
  });

  it("refuses unsupported types and too many files", async () => {
    const agent = await guest();
    const post = () => agent.post("/api/v1/chat").field("title", "t");
    const file = Buffer.from("x");
    await post().attach("documents", file, "a.exe").expect(400);
    await post().attach("documents", file, "a.txt").attach("documents", file, "b.txt").attach("documents", file, "c.txt").expect(400);
    expect(calls).toEqual([]);
  });
});

const ask = async (agent: Awaited<ReturnType<typeof guest>>, chatId: string, question: string) => {
  const res = await agent
    .post("/api/v1/message/ask")
    .send({ chatId, question })
    .buffer(true)
    .parse((r, done) => {
      let text = "";
      r.on("data", (part) => (text += part));
      r.on("end", () => done(null, text));
    })
    .expect(200);
  return (res.body as string).trim().split("\n").map((line) => JSON.parse(line));
};

describe("asking", () => {
  it("relays events, then saves the exchange and sends it as history next time", async () => {
    const agent = await guest();
    const chat = await createChat(agent);

    const events = await ask(agent, chat._id, "How long?");
    expect(events.map((e: any) => e.type)).toEqual(["step", "delta", "saved"]);
    expect(events[2].aiMessage).toMatchObject({
      content: "Forty days [1].",
      metadata: { sources: [source], steps, verdict: "supported" },
    });

    await ask(agent, chat._id, "And after that?");
    expect(JSON.parse(calls.at(-1)!.body).history).toEqual([
      { role: "user", content: "How long?" },
      { role: "assistant", content: "Forty days [1]." },
    ]);
    const { messages } = (await agent.get(`/api/v1/chat/${chat._id}`)).body;
    expect(messages.map((m: any) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("stores nothing when the AI service fails before or during the answer", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    respond = () => ({ status: 500, body: { detail: "stack trace" } });
    const res = await agent.post("/api/v1/message/ask").send({ chatId: chat._id, question: "Hi" }).expect(502);
    expect(res.body.message).not.toContain("stack trace");

    for (const last of [{ type: "error" }, { type: "delta", text: "cut off" }]) {
      respond = () => ({ status: 200, body: lines({ type: "delta", text: "For" }, last) });
      expect((await ask(agent, chat._id, "Hi")).at(-1).type).toBe("error");
    }
    expect(await Message.countDocuments()).toBe(0);
  });

  it("rejects empty questions and malformed ids", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    await agent.post("/api/v1/message/ask").send({ chatId: chat._id, question: " " }).expect(400);
    await agent.post("/api/v1/message/ask").send({ chatId: "nope", question: "Hi" }).expect(404);
  });
});

describe("deleting", () => {
  it("deletes one chat with its messages, file and vectors", async () => {
    const agent = await guest();
    const [gone, kept] = [await createChat(agent), await createChat(agent)];
    await ask(agent, gone._id, "Hi");
    await agent.post(`/api/v1/chat/${gone._id}/review`).send({ documentId: gone.documents[0]._id, side: "customer" });
    await agent.delete(`/api/v1/chat/${gone._id}`).expect(200);

    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: `/api/v1/documents/delete/${gone._id}` });
    expect((await agent.get("/api/v1/chat")).body.chats.map((c: any) => c._id)).toEqual([kept._id]);
    expect(await Message.countDocuments()).toBe(0);
    expect(await Analysis.countDocuments()).toBe(0);
    expect(await storedFiles()).toBe(1);
  });

  it("deletes all of one user's chats and nobody else's", async () => {
    const [agent, other] = [await guest(), await guest()];
    await createChat(agent);
    await createChat(agent);
    await createChat(other);
    await agent.put("/api/v1/chat/delete-all").expect(200);
    expect((await agent.get("/api/v1/chat")).body.chats).toEqual([]);
    expect((await other.get("/api/v1/chat")).body.chats).toHaveLength(1);
    expect(await storedFiles()).toBe(1);
  });
});

describe("contracts", () => {
  it("opens the sample, reviews it and compares its versions", async () => {
    const agent = await guest();
    const { chat } = (await agent.post("/api/v1/chat/sample").expect(201)).body;
    const [v1, v2] = chat.documents.map((d: any) => d._id);
    const review = () => agent.post(`/api/v1/chat/${chat._id}/review`).send({ documentId: v1, side: "customer" });

    await review().expect(200);
    expect(calls.at(-1)!.body).toContain("%PDF");
    await review().expect(200); // replaces the first
    await agent
      .post(`/api/v1/chat/${chat._id}/compare`)
      .send({ oldDocumentId: v1, newDocumentId: v2, side: "supplier" })
      .expect(200);

    const { analyses } = (await agent.get(`/api/v1/chat/${chat._id}`)).body;
    expect(analyses.map((a: any) => [a.kind, a.side, a.documentIds])).toEqual([
      ["compare", "supplier", [v1, v2]],
      ["review", "customer", [v1]],
    ]);
  });

  it("rejects a bad side, an unknown document and comparing a file with itself", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    const id = chat.documents[0]._id;
    const post = (path: string, body: object) => agent.post(`/api/v1/chat/${chat._id}/${path}`).send(body);
    await post("review", { documentId: id, side: "judge" }).expect(400);
    await post("review", { documentId: chat._id, side: "customer" }).expect(404);
    await post("compare", { oldDocumentId: id, newDocumentId: id, side: "customer" }).expect(400);
  });
});

const finding = (risk: string, quote = "The fee may rise.") => ({ risk, quote, clause: "payment" });
const results: Record<string, object> = {
  outline: { kind: "rental", events: [{ title: "Rent", date: "2027-01-01" }], undated: [], warnings: [] },
  review: { kind: "rental", findings: [finding("high"), finding("low")], missing: [], rules: [{ rule: "secret rule" }] },
  explain: { clauses: [] },
  email: { subject: "Changes", body: "Hello," },
  terms: { findings: [] },
};
const respondWithResults = (url: string) => {
  const name = url.split("/").at(-1)!;
  if (url.includes("/report/")) return { status: 200, body: "REPORT" };
  return results[name] ? { status: 200, body: { result: results[name], metrics } } : defaultRespond(url);
};

describe("scans", () => {
  it("keeps the readable PDF in place of a photo", async () => {
    respond = (url) =>
      url.endsWith("/prepare")
        ? { status: 200, body: "%PDF-readable", headers: { "x-scanned-pages": "1" } }
        : defaultRespond(url);
    const agent = await guest();
    const post = () => agent.post("/api/v1/chat").field("title", "t").attach("documents", Buffer.from("x"), "lease.jpg");
    const { chat } = (await post().expect(201)).body;
    expect(chat.documents[0]).toMatchObject({ name: "lease.pdf", scannedPages: 1 });
    const file = await agent.get(`/api/v1/chat/${chat._id}/documents/${chat.documents[0]._id}`);
    expect(file.body.toString()).toBe("%PDF-readable");
    // Both would now be called lease.pdf.
    await post().attach("documents", Buffer.from("y"), "lease.png").expect(400);
  });
});

describe("Indian law and negotiation practice", () => {
  const LIMIT = "will accept sixty days";
  const point = (status: string) => ({ number: 1, label: "Renewal", title: "t", status, terms: "" });
  const open = async () => {
    respond = (url) => {
      const reply = (result: object) => ({ status: 200, body: { result, metrics } });
      if (url.endsWith("/law")) return reply({ kind: "services", points: [{ title: "No jobs for two years" }] });
      if (url.endsWith("/practice/start")) return reply({ brief: { limit: LIMIT }, points: [point("open")], message: "Hello" });
      if (url.endsWith("/practice/answer")) return reply({ message: "Why?", points: [point("moving")] });
      if (url.endsWith("/practice/finish")) return reply({ score: 40, results: [{ limit: LIMIT }] });
      return respondWithResults(url);
    };
    const agent = await guest();
    const chat = await createChat(agent);
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    const post = (path: string, body: object = view) => agent.post(`/api/v1/chat/${chat._id}/${path}`).send(body);
    return { agent, chat, view, post };
  };

  it("stores the comparison with the law, and passes it to the report", async () => {
    const { agent, chat, view, post } = await open();
    const { analysis } = (await post("law").expect(200)).body;
    expect(analysis).toMatchObject({ kind: "law", side: "customer", language: "en" });
    await post("review").expect(200);
    await agent.get(`/api/v1/chat/${chat._id}/report`).query(view).expect(200);
    expect(JSON.parse(calls.at(-1)!.body)).toHaveProperty("law");
  });

  it("keeps the other side's limits secret until the end", async () => {
    const { agent, chat, view, post } = await open();
    await post("practice").expect(400); // there is no review yet
    await post("review").expect(200);
    await post("practice", { ...view, level: "brutal" }).expect(400);
    const { practice } = (await post("practice").expect(201)).body;
    expect(practice.messages).toEqual([{ role: "other", text: "Hello" }]);

    const at = `practice/${practice._id}`;
    await post(`${at}/finish`, {}).expect(400); // nothing was said
    await post(`${at}/message`, { text: " " }).expect(400);
    const said = await post(`${at}/message`, { text: "Sixty days?" }).expect(200);
    expect(said.body.practice.messages.map((m: any) => m.text)).toEqual(["Hello", "Sixty days?", "Why?"]);
    expect(said.body.practice.points[0].status).toBe("moving");
    expect(JSON.parse(calls.at(-1)!.body).brief).toEqual({ limit: LIMIT });
    const opened = await agent.get(`/api/v1/chat/${chat._id}`).expect(200);
    expect(JSON.stringify([practice, said.body, opened.body])).not.toContain(LIMIT);

    const { body } = await post(`${at}/finish`, {}).expect(200);
    expect(body.practice.result).toMatchObject({ score: 40, results: [{ limit: LIMIT }] });
    await post(`${at}/message`, { text: "One more thing" }).expect(400);
  });

  it("does not lose a message when two arrive together", async () => {
    const { post } = await open();
    await post("review");
    const at = `practice/${(await post("practice")).body.practice._id}/message`;
    const both = await Promise.all([post(at, { text: "One" }), post(at, { text: "Two" })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await Practice.findOne())!.messages).toHaveLength(3);
  });

  it("ends after twelve messages, is private, and goes with the contract", async () => {
    const { agent, chat, post } = await open();
    await post("review");
    const { _id } = (await post("practice")).body.practice;
    for (let i = 0; i < 12; i++) await post(`practice/${_id}/message`, { text: "More" }).expect(200);
    await post(`practice/${_id}/message`, { text: "More" }).expect(400);
    const stranger = await guest();
    const own = await createChat(stranger);
    for (const id of [chat._id, own._id]) {
      await stranger.post(`/api/v1/chat/${id}/practice/${_id}/finish`).expect(404);
    }
    await agent.delete(`/api/v1/chat/${chat._id}`).expect(200);
    expect(await Practice.countDocuments()).toBe(0);
  });
});

describe("contract tools", () => {
  const open = async () => {
    respond = respondWithResults;
    const agent = await guest();
    const chat = await createChat(agent);
    const documentId = chat.documents[0]._id;
    const view = { documentId, side: "customer" };
    const post = (path: string, body: object = view) => agent.post(`/api/v1/chat/${chat._id}/${path}`).send(body);
    return { agent, chat, documentId, view, post };
  };

  it("detects the kind, keeps the user's choice, and uses it with their rules", async () => {
    const { agent, chat, documentId, view, post } = await open();
    expect((await post("outline", { documentId }).expect(200)).body.chat.kind).toBe("rental");
    await agent.put(`/api/v1/chat/${chat._id}/kind`).send({ kind: "nda" }).expect(200);
    await agent.put(`/api/v1/chat/${chat._id}/kind`).send({ kind: "terms" }).expect(400);
    expect((await post("outline", { documentId })).body.chat.kind).toBe("nda");

    await agent.put("/api/v1/user/rules").send({ rules: [" No exclusivity "] }).expect(200);
    for (const rules of ["x", [""], [{}], ["a".repeat(301)], Array(21).fill("a")]) {
      await agent.put("/api/v1/user/rules").send({ rules }).expect(400);
    }
    await post("review", { ...view, language: "hi" }).expect(200);
    const sent = calls.at(-1)!.body;
    for (const part of ["nda", "hi", '["No exclusivity"]']) expect(sent).toContain(part);
    await post("review", { ...view, language: "fr" }).expect(400);
  });

  it("keeps reviews in each language, and explanations, side by side", async () => {
    const { agent, chat, view, post } = await open();
    await post("review").expect(200);
    await post("review", { ...view, language: "hi" }).expect(200);
    await post("explain").expect(200);
    const { analyses } = (await agent.get(`/api/v1/chat/${chat._id}`)).body;
    expect(analyses.map((a: any) => [a.kind, a.language]).sort()).toEqual([
      ["explain", "en"],
      ["review", "en"],
      ["review", "hi"],
    ]);
  });

  it("writes an email and a report from the stored review", async () => {
    const { agent, chat, documentId, post } = await open();
    const report = `/api/v1/chat/${chat._id}/report?documentId=${documentId}&side=customer`;
    await post("email").expect(400);
    await agent.get(report).expect(400);

    await post("review");
    await post("email").expect(200);
    expect(JSON.parse(calls.at(-1)!.body).findings).toEqual([finding("high")]);
    const file = await agent.get(`${report}&format=docx`).buffer(true).expect(200);
    expect(file.headers["content-disposition"]).toContain("review.docx");
    expect(JSON.parse(calls.at(-1)!.body)).toMatchObject({ title: "Trip", kind: "rental", email: { subject: "Changes" } });
  });

  it("lists deadlines from the last version, and searches only the user's contracts", async () => {
    const { agent, chat, documentId, post } = await open();
    const other = await guest();
    await createChat(other);
    await post("outline", { documentId });
    expect(calls.at(-1)!.body).toContain(documentId); // so that the dates reach the SQL database
    const about = { chat_id: chat._id, document_id: documentId, file_name: "lease.pdf" };
    respond = (url) => {
      if (url.includes("/records/deadlines")) return { status: 200, body: { contracts: [{ ...about, events: [{ title: "Rent" }] }] } };
      return { status: 200, body: { clauses: [{ ...about, page: 2, text: "Late rent costs 5%." }] } };
    };
    const { contracts } = (await agent.get("/api/v1/chat/deadlines").expect(200)).body;
    expect(contracts).toEqual([{ chatId: chat._id, title: "Trip", documentId, name: "lease.pdf", events: [{ title: "Rent" }] }]);
    expect(calls.at(-1)!.url).toContain(`user_id=${chat.userId}`);
    const { clauses } = (await agent.get("/api/v1/chat/clauses").query({ words: "late & rent" }).expect(200)).body;
    expect(clauses).toMatchObject([{ chatId: chat._id, title: "Trip", text: "Late rent costs 5%." }]);
    expect(calls.at(-1)!.url).toContain("words=late+%26+rent");
    await agent.get("/api/v1/chat/clauses").expect(400);
    // Even if the SQL database answered with someone else's rows, they would not be shown.
    expect((await other.get("/api/v1/chat/deadlines")).body.contracts).toEqual([]);

    const row = { status: "found", answer: "Yes" };
    respond = () => ({ status: 200, body: { result: { rows: [row] }, metrics } });
    const { rows } = (await agent.post("/api/v1/chat/search").send({ question: "Renews?" }).expect(200)).body;
    expect(rows).toMatchObject([{ ...row, documentId, title: "Trip" }]);
    expect(JSON.parse(calls.at(-1)!.body).document_ids).toEqual([documentId]);
    await agent.post("/api/v1/chat/search").send({ question: "" }).expect(400);
  });

  it("is closed to other users", async () => {
    const { chat, documentId, view, post } = await open();
    await post("review");
    const stranger = await guest();
    calls = [];
    const base = `/api/v1/chat/${chat._id}`;
    for (const path of ["outline", "explain", "email", "share", "comments"]) {
      await stranger.post(`${base}/${path}`).send({ ...view, quote: "q", text: "t" }).expect(404);
    }
    await stranger.get(`${base}/report?documentId=${documentId}&side=customer`).expect(404);
    await stranger.put(`${base}/kind`).send({ kind: "nda" }).expect(404);
    await stranger.delete(`${base}/share`).expect(404);
    await stranger.put(`${base}/feedback`).send({ ...view, ...finding("high"), correct: true }).expect(404);
    expect(calls).toEqual([]);
  });
});

describe("sharing", () => {
  it("shows one review to anyone with the link, until it is removed", async () => {
    respond = respondWithResults;
    const agent = await guest();
    const chat = await createChat(agent);
    const base = `/api/v1/chat/${chat._id}`;
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    await agent.post(`${base}/share`).send(view).expect(400); // nothing to share yet
    await agent.post(`${base}/review`).send(view);
    const share = async () => (await agent.post(`${base}/share`).send(view).expect(201)).body.share.token;
    const old = await share();
    const link = `/api/v1/shared/${await share()}`;
    await request(app).get(`/api/v1/shared/${old}`).expect(404);

    const shared = await request(app).get(link).expect(200);
    expect(shared.body.review.findings).toHaveLength(2);
    for (const hidden of ["secret rule", "userId", "email"]) expect(shared.text).not.toContain(hidden);
    expect((await request(app).get(`${link}/document`).expect(200)).body.toString()).toBe("%PDF-fake");

    const comment = { name: "Ravi", quote: "The fee may rise.", text: "Ask for a cap." };
    await request(app).post(`${link}/comments`).send(comment).expect(201);
    await request(app).post(`${link}/comments`).send({ ...comment, text: { $gt: "" } }).expect(400);
    await agent.post(`${base}/comments`).send({ ...view, quote: comment.quote, text: "Agreed." }).expect(201);
    const { comments } = (await agent.get(base)).body;
    expect(comments.map((c: any) => [c.author, c.byOwner])).toEqual([["Ravi", false], ["Guest", true]]);
    await agent.delete(`${base}/comments/${comments[0]._id}`).expect(200);
    await agent.delete(`${base}/comments/nope`).expect(404);
    expect((await request(app).get(link)).body.comments).toHaveLength(1);

    await agent.delete(`${base}/share`).expect(200);
    for (const path of ["", "/document", "/document/text"]) await request(app).get(link + path).expect(404);
    await request(app).post(`${link}/comments`).send(comment).expect(404);
  });

  it("stops working when it expires, and goes when the contract is deleted", async () => {
    respond = respondWithResults;
    const agent = await guest();
    const chat = await createChat(agent);
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    await agent.post(`/api/v1/chat/${chat._id}/review`).send(view);
    const { token } = (await agent.post(`/api/v1/chat/${chat._id}/share`).send(view)).body.share;
    await Share.updateOne({ token }, { expiresAt: new Date(Date.now() - 1000) });
    await request(app).get(`/api/v1/shared/${token}`).expect(404);
    await agent.delete(`/api/v1/chat/${chat._id}`).expect(200);
    expect(await Share.countDocuments()).toBe(0);
  });
});

describe("was this right?", () => {
  const open = async () => {
    respond = respondWithResults;
    const agent = await guest();
    const chat = await createChat(agent);
    const base = `/api/v1/chat/${chat._id}`;
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    await agent.post(`${base}/review`).send(view).expect(200);
    const vote = (body: object) => agent.put(`${base}/feedback`).send({ ...view, ...finding("high"), ...body });
    return { agent, chat, base, vote };
  };

  it("counts a vote without keeping the clause or who voted", async () => {
    const { agent, chat, base, vote } = await open();
    await vote({ correct: true }).expect(200);
    await vote({ correct: false, expected: "low", note: "Usual in Pune" }).expect(200); // changes the first
    expect((await agent.get(base)).body.feedback).toMatchObject([{ correct: false, expected: "low" }]);

    const [rating] = await Rating.find().lean();
    expect(rating).toMatchObject({ kind: "rental", side: "customer", clause: "payment", risk: "high", expected: "low" });
    for (const hidden of ["The fee may rise", "Pune", chat._id, chat.userId]) {
      expect(JSON.stringify(rating)).not.toContain(hidden);
    }
    await agent.delete(base).expect(200);
    expect([await Feedback.countDocuments(), await Rating.countDocuments()]).toEqual([0, 1]);
    expect((await request(app).get("/api/v1/stats")).body.ratings).toEqual({ right: 0, wrong: 1 });
  });

  it("can be taken back", async () => {
    const { agent, base, vote } = await open();
    const { feedback } = (await vote({ correct: true })).body;
    await agent.delete(`${base}/feedback/${feedback._id}`).expect(200);
    expect([await Feedback.countDocuments(), await Rating.countDocuments()]).toEqual([0, 0]);
  });

  it("refuses votes that make no sense", async () => {
    const { vote } = await open();
    await vote({ correct: "yes" }).expect(400);
    await vote({ correct: false }).expect(400);
    await vote({ correct: false, expected: "high" }).expect(400); // what the review already said
    await vote({ correct: false, expected: "low", note: "x".repeat(501) }).expect(400);
    await vote({ correct: false, expected: "low", shared: true }).expect(400); // no clause to share
    await vote({ quote: "Not in the review", correct: true }).expect(404);
    expect(await Rating.countDocuments()).toBe(0);
  });

  it("turns a shared mistake into a test once the owner of the site accepts it", async () => {
    const file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), "cases-")), "cases.json");
    await fs.writeFile(file, "[]");
    const { agent, base, vote } = await open();
    const share = { correct: false, shared: true, quotes: [" The fee may rise by [amount]. "] };
    await vote({ ...share, expected: "explanation" }).expect(200);
    expect(await waitingRatings()).toEqual([]); // no rule can check an explanation
    await vote({ ...share, expected: "low", note: "Usual here" }).expect(200);
    await agent.delete(base).expect(200);

    const [rating] = await waitingRatings();
    await decide(rating!, true, file);
    expect(await waitingRatings()).toEqual([]);
    expect(await readCases(file)).toMatchObject([
      { kind: "rental", side: "customer", clauses: ["The fee may rise by [amount]."], given: "high", expected: "low", note: "Usual here" },
    ]);
  });
});

describe("website terms", () => {
  it("reviews a long page without a login and stores no text", async () => {
    respond = respondWithResults;
    const text = "We may change these terms. ".repeat(8000); // over the usual 100 KB limit
    const { result } = (await request(app).post("/api/v1/terms").send({ text }).expect(200)).body;
    expect(result).toEqual({ findings: [] });
    expect(JSON.stringify(await Metric.find().lean())).not.toContain("change these");
    await request(app).post("/api/v1/terms").send({ text: "short" }).expect(400);
  });
});

describe("stats", () => {
  it("reports speed, cost and verdicts, and survives the chat being deleted", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    await ask(agent, chat._id, "Hi");
    await agent.post(`/api/v1/chat/${chat._id}/review`).send({ documentId: chat.documents[0]._id, side: "customer" });
    await agent.put("/api/v1/user/logout");

    const { requests, verdicts } = (await request(app).get("/api/v1/stats").expect(200)).body;
    expect(verdicts).toEqual({ supported: 1 });
    expect(requests.find((r: any) => r.kind === "answer")).toMatchObject({
      count: 1,
      medianMs: 2000,
      medianFirstWordMs: 500,
      meanCostUsd: 0.001,
    });
    expect(Object.keys((await Metric.findOne().lean())!)).not.toContain("userId");
  });

  it("compares the AI models", async () => {
    respond = (url) => {
      const reply = respondWithResults(url);
      const backup = { ...metrics, model: "backup-1", switches: 1, cost_usd: 0.003 };
      if (url.endsWith("/ask")) return { status: 200, body: lines({ ...done, metrics: { ...metrics, model: "main-1", switches: 0 } }) };
      return url.endsWith("/review") ? { status: 200, body: { result: results.review, metrics: backup } } : reply;
    };
    const agent = await guest();
    const chat = await createChat(agent);
    const view = { documentId: chat.documents[0]._id, side: "customer" };
    await ask(agent, chat._id, "Hi");
    await agent.post(`/api/v1/chat/${chat._id}/review`).send(view).expect(200);
    await agent.put(`/api/v1/chat/${chat._id}/feedback`).send({ ...view, ...finding("high"), correct: true }).expect(200);
    const { models } = (await request(app).get("/api/v1/stats")).body;
    expect(models.sort((a: any, b: any) => a.model.localeCompare(b.model))).toEqual([
      { model: "backup-1", count: 1, medianMs: 2000, meanCostUsd: 0.003, tookOver: 1, supported: 0, checked: 0, rated: 1, right: 1 },
      { model: "main-1", count: 1, medianMs: 2000, meanCostUsd: 0.001, tookOver: 0, supported: 1, checked: 1, rated: 0, right: 0 },
    ]);
  });

  it("is empty before anyone has used it", async () => {
    expect((await request(app).get("/api/v1/stats")).body).toMatchObject({ requests: [], verdicts: {} });
  });
});

describe("connected apps", () => {
  const keyFor = async (agent: Awaited<ReturnType<typeof guest>>) =>
    (await agent.post("/api/v1/user/keys").send({ name: "Claude" }).expect(201)).body;

  /** Runs with a real MCP client, over real HTTP. */
  const withClient = async (secret: string, use: (client: Client, call: (name: string, args?: object) => Promise<any>) => Promise<void>) => {
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/mcp`);
    const client = new Client({ name: "test", version: "1" });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }),
      );
      await use(client, async (name, args = {}) => {
        const { content, isError } = (await client.callTool({ name, arguments: args as any })) as any;
        return isError ? { error: content[0].text } : JSON.parse(content[0].text);
      });
    } finally {
      await client.close();
      server.close();
    }
  };

  it("shows a key once, stores only its hash, and stops it when it is removed or expired", async () => {
    const agent = await guest();
    const { key, secret } = await keyFor(agent);
    const listed = await agent.get("/api/v1/user/keys").expect(200);
    expect(listed.body.keys).toMatchObject([{ _id: key._id, name: "Claude" }]);
    expect(listed.text).not.toContain("hash");
    expect(JSON.stringify(await AppKey.collection.find().toArray())).not.toContain(secret);

    const use = (value: string) => request(app).post("/api/v1/mcp").set("Authorization", value).send({});
    for (const wrong of ["", "Bearer fp_wrong", secret]) await use(wrong).expect(401);
    expect((await use(`Bearer ${secret}`)).status).not.toBe(401);
    await AppKey.updateOne({ _id: key._id }, { expiresAt: new Date(Date.now() - 1000) });
    await use(`Bearer ${secret}`).expect(401);
    await AppKey.updateOne({ _id: key._id }, { expiresAt: new Date(Date.now() + 1000 * 60) });

    await (await guest()).delete(`/api/v1/user/keys/${key._id}`).expect(404);
    await agent.delete(`/api/v1/user/keys/${key._id}`).expect(200);
    await use(`Bearer ${secret}`).expect(401);
    await agent.post("/api/v1/user/keys").send({ name: " " }).expect(400);
  });

  it("goes with the guest account, and a cookie is not enough", async () => {
    const agent = await guest();
    const { secret } = await keyFor(agent);
    await agent.post("/api/v1/mcp").send({}).expect(401);
    await agent.put("/api/v1/user/logout").expect(200);
    expect(await AppKey.countDocuments()).toBe(0);
    await request(app).post("/api/v1/mcp").set("Authorization", `Bearer ${secret}`).send({}).expect(401);
  });

  it("lets Claude list, read, search, review and ask", async () => {
    const agent = await guest();
    const chat = await createChat(agent);
    const document_id = chat.documents[0]._id;
    const clause = { chat_id: chat._id, document_id, file_name: "a.pdf", heading: null, page: 1, text: "Rent is due.", quote: "" };
    respond = (url) => {
      if (url.includes("/clauses")) return { status: 200, body: { clauses: [clause] } };
      if (url.includes("/records/deadlines")) return { status: 200, body: { contracts: [] } };
      if (url.endsWith("/review")) return { status: 200, body: { result: { ...results.review, kind: "services" }, metrics } };
      return defaultRespond(url);
    };
    const { secret } = await keyFor(agent);
    await withClient(secret, async (client, call) => {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual([
        "list_contracts", "read_contract", "search_clauses", "list_deadlines", "review_contract", "check_indian_law", "ask_contract",
      ]);
      const [contract] = await call("list_contracts");
      expect(contract).toMatchObject({ contract_id: chat._id, title: "Trip", documents: [{ document_id }] });
      const about = { contract_id: chat._id, document_id };
      expect(await call("read_contract", about)).toMatchObject({ clauses: [{ page: 1, text: "Rent is due." }], next: null });
      expect(await call("search_clauses", { words: "rent" })).toMatchObject([{ contract_id: chat._id, text: "Rent is due." }]);
      expect(await call("list_deadlines")).toEqual([]);
      const reviews = () => calls.filter((c) => c.url.endsWith("/review")).length;
      expect(await call("review_contract", { ...about, side: "customer" })).toMatchObject({ state: "done", kind: "services" });
      await call("review_contract", { ...about, side: "customer" });
      expect(reviews()).toBe(1); // the second time, it gives the saved one
      expect(await call("ask_contract", { contract_id: chat._id, question: "How long?" })).toMatchObject({
        answer: "Forty days [1].",
        check: "supported",
      });
    });
    expect((await AppKey.findOne())!.lastUsedAt).toBeTruthy();
  });

  it("can't reach the contracts of anyone else", async () => {
    const chat = await createChat(await guest());
    const { secret } = await keyFor(await guest());
    const about = { contract_id: chat._id, document_id: chat.documents[0]._id };
    calls = [];
    await withClient(secret, async (_client, call) => {
      expect(await call("list_contracts")).toEqual([]);
      for (const [name, args] of [
        ["read_contract", about],
        ["review_contract", { ...about, side: "customer" }],
        ["ask_contract", { contract_id: chat._id, question: "Secret?" }],
      ] as const) {
        expect(await call(name, args)).toEqual({ error: "Chat not found" });
      }
    });
    expect(calls).toEqual([]);
  });

  it("refuses several calls in one request", async () => {
    const { secret } = await keyFor(await guest());
    await request(app).post("/api/v1/mcp").set("Authorization", `Bearer ${secret}`).send([{}, {}]).expect(400);
    await request(app).get("/api/v1/mcp").expect(405);
  });
});

describe("live updates", () => {
  const server = http.createServer(app);
  let port: number;
  beforeAll(async () => {
    goLive(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  const cookieOf = async () => {
    const res = await request(app).post("/api/v1/user/guest").expect(201);
    return { id: res.body.user._id as string, cookie: res.headers["set-cookie"][0].split(";")[0] };
  };
  /** The open socket, or the status that refused it. */
  const connect = (cookie: string, headers: object = {}, path = LIVE_PATH) =>
    new Promise<WebSocket | number>((resolve) => {
      const all = { Cookie: cookie, Origin: `http://127.0.0.1:${port}`, ...headers };
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: all });
      socket.on("open", () => resolve(socket));
      socket.on("unexpected-response", (_req, res) => resolve(res.statusCode!));
      socket.on("error", () => {});
    });

  it("reach only the user that they are about", async () => {
    const [mine, theirs] = [await cookieOf(), await cookieOf()];
    const sockets = [await connect(mine.cookie), await connect(theirs.cookie)] as WebSocket[];
    const heard: string[] = [];
    sockets.forEach((socket, i) => socket.on("message", (data) => heard.push(`${i}: ${data}`)));
    const arrived = new Promise((resolve) => sockets[0].once("message", resolve));
    tell(mine.id, { id: "j1" } as any);
    await arrived;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(heard).toEqual(['0: {"type":"job","job":{"id":"j1"}}']);
    sockets.forEach((socket) => socket.terminate());
  });

  it("are refused without a login, from another website, and at another address", async () => {
    const { cookie } = await cookieOf();
    expect(await connect("")).toBe(401);
    expect(await connect("token=forged")).toBe(401);
    expect(await connect(cookie, { Origin: "https://evil.example" })).toBe(403);
    expect(await connect(cookie, {}, "/api/v1/else")).toBe(404);
    // Behind the website, the browser's address is in this header.
    const proxied = await connect(cookie, { Origin: "https://app.example", "X-Forwarded-Host": "app.example" });
    expect(proxied).toBeInstanceOf(WebSocket);
    (proxied as WebSocket).terminate();
  });
});

describe("API docs", () => {
  it("describe every route, and only routes that exist", async () => {
    const mounted: [string, Router][] = [
      ["", app.router as unknown as Router],
      ["/api/v1/user", userRouters],
      ["/api/v1/chat", chatRouter],
      ["/api/v1/message", messageRouter],
      ["/api/v1/shared", sharedRouter],
    ];
    const real = mounted.flatMap(([base, router]) =>
      router.stack.flatMap(({ route }: any) =>
        route ? Object.keys(route.methods).map((method) => `${method} ${base}${route.path === "/" ? "" : route.path}`) : [],
      ),
    );
    const undescribed = ["get /health", "get /api/v1/openapi.json", "get /api/v1/docs"];
    const described = Object.entries(openapi.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method} /api/v1${path.replace(/\{(\w+)\}/g, ":$1")}`),
    );
    expect(described.sort()).toEqual(real.filter((route) => !undescribed.includes(route)).sort());
  });

  it("are served with their page, and every reference in them exists", async () => {
    const { text } = await request(app).get("/api/v1/openapi.json").expect(200);
    for (const [, name] of text.matchAll(/#\/components\/schemas\/(\w+)/g)) {
      expect(Object.keys(openapi.components.schemas)).toContain(name);
    }
    expect((await request(app).get("/api/v1/docs").expect(200)).text).toContain("openapi.json");
    await request(app).get("/api/v1/docs/swagger-ui-bundle.js").expect(200);
  });
});
