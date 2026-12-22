import http from "http";
import type { AddressInfo } from "net";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../app";
import Chat from "../models/chatModels";
import Message from "../models/MessageModel";
import User from "../models/userModel";
import Analysis from "../models/analysisModel";
import Metric from "../models/metricModel";

// A stand-in for the FastAPI service that records what it was asked.
let calls: { method: string; url: string; auth?: string; body: string }[] = [];
let respond: (url: string) => { status: number; body: unknown };

const lines = (...events: object[]) => events.map((event) => JSON.stringify(event) + "\n").join("");
const metrics = { total_ms: 2000, first_word_ms: 500, cost_usd: 0.001 };
const source = { number: 1, document_id: "d", file_name: "a.pdf", page: 3, snippet: "text" };
const steps = [{ kind: "search", detail: ["trial length"] }, { kind: "read", detail: 5 }];
const done = { type: "done", answer: "Forty days [1].", verdict: "supported", steps, sources: [source], metrics };
const defaultRespond = (url: string) => {
  if (url.endsWith("/ask")) {
    return { status: 200, body: lines({ type: "step", ...steps[0] }, { type: "delta", text: "Forty" }, done) };
  }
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
    const { status, body } = respond(req.url!);
    res.writeHead(status, { "Content-Type": "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body));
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
    expect(calls[0]).toMatchObject({ url: "/api/v1/documents/upload", auth: "Bearer service-key" });
    expect(calls[0].body).toContain(chat.documents[0]._id);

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

  it("is empty before anyone has used it", async () => {
    expect((await request(app).get("/api/v1/stats")).body).toMatchObject({ requests: [], verdicts: {} });
  });
});
