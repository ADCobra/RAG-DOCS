import { createHmac } from "crypto";
import http from "http";
import type { AddressInfo } from "net";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import app from "../app";
import { settled } from "../controller/whatsappController";
import Metric from "../models/metricModel";
import { Seen, Talk } from "../models/whatsappModels";

const PHONE = "919820012345";
const PHOTO = Buffer.from("a photo");
const NOTE = Buffer.from("OggS voice");
const metrics = { total_ms: 1, cost_usd: 0.001 };
const finding = (risk: string, title: string) => ({ risk, title, page: 1, why: "because", suggestion: "less", quote: "q" });

/** What the bot sent, and what it asked the AI service. */
let sent: any[] = [];
let asked: { url: string; body: string }[] = [];
let failing = "";
let readable = true;

const serve = (answer: (req: http.IncomingMessage, body: Buffer) => [number, unknown]) =>
  http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on("data", (part) => parts.push(part));
    req.on("end", () => {
      const [status, body] = answer(req, Buffer.concat(parts));
      res.writeHead(status).end(Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body));
    });
  });

const address = (server: http.Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const meta: http.Server = serve((req, body) => {
  if (req.headers.authorization !== "Bearer meta-token") return [401, {}];
  if (req.url === "/media-1") return [200, { url: `${address(meta)}/download`, file_size: PHOTO.length }];
  if (req.url === "/media-big") return [200, { url: `${address(meta)}/download`, file_size: 99_000_000 }];
  if (req.url === "/download") return [200, PHOTO];
  if (req.url === "/123/media") {
    sent.push({ type: "upload", body: body.toString("latin1") });
    return [200, { id: "note-1" }];
  }
  sent.push(JSON.parse(body.toString()));
  return [200, {}];
});

const genai = serve((req, body) => {
  asked.push({ url: req.url!, body: body.toString() });
  if (failing && req.url!.endsWith(failing)) return [500, {}];
  if (req.url!.endsWith("/prepare")) return readable ? [204, ""] : [422, { detail: "no readable text" }];
  if (req.url!.endsWith("/outline")) return [200, { result: { kind: "rental" }, metrics }];
  if (req.url!.endsWith("/spoken")) return [200, { result: { text: "t", audio: NOTE.toString("base64") }, metrics }];
  return [200, { result: { findings: [finding("high", "Big deposit"), finding("low", "Fine")] }, metrics }];
});

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  for (const server of [meta, genai]) await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  Object.assign(process.env, {
    FASTAPI_URL: address(genai),
    FASTAPI_KEY: "service-key",
    JWT_SECRET: "test-secret",
    WHATSAPP_API_URL: address(meta),
    WHATSAPP_TOKEN: "meta-token",
    WHATSAPP_PHONE_NUMBER_ID: "123",
    WHATSAPP_APP_SECRET: "app-secret",
    WHATSAPP_VERIFY_TOKEN: "verify-me",
  });
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
  meta.close();
  genai.close();
});
beforeEach(async () => {
  await Promise.all([Seen.deleteMany(), Talk.deleteMany(), Metric.deleteMany()]);
  [sent, asked, failing, readable] = [[], [], "", true];
});

let count = 0;
const post = (message: object, { signature, phone = "123" }: { signature?: string; phone?: string } = {}) => {
  const value = { metadata: { phone_number_id: phone }, messages: [{ id: `wamid.${++count}`, from: PHONE, ...message }] };
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value }] }] });
  const right = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;
  return request(app)
    .post("/api/v1/whatsapp")
    .set("Content-Type", "application/json")
    .set("X-Hub-Signature-256", signature ?? right)
    .send(body);
};
const write = async (message: object) => {
  await post(message).expect(200);
  await settled();
};
const text = (body: string) => ({ type: "text", text: { body } });
const photo = (id = "media-1") => ({ type: "image", image: { id, mime_type: "image/jpeg" } });
const press = (id: string) => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: "x" } } });
const texts = () => sent.map((m) => m.text?.body ?? m.interactive?.body.text ?? m.type);

it("answers Meta's check only with the right token", async () => {
  const query = { "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "42" };
  expect((await request(app).get("/api/v1/whatsapp").query(query).expect(200)).text).toBe("42");
  await request(app).get("/api/v1/whatsapp").query({ ...query, "hub.verify_token": "guess" }).expect(403);
});

it("ignores what Meta did not sign, and other phone numbers", async () => {
  await post(text("hi"), { signature: "sha256=00" }).expect(401);
  await post(text("hi"), { phone: "999" }).expect(200);
  await settled();
  expect(sent).toEqual([]);
});

it("reviews a photo and answers in writing and with a voice note, then forgets the file", async () => {
  await write(photo());
  const question = sent.at(-1);
  expect(question.to).toBe(PHONE);
  expect(question.interactive.action.buttons.map((b: any) => b.reply.title)).toEqual(["किराएदार", "मकान मालिक"]);
  expect((await Talk.findOne())!.file!.content!.toString()).toBe("a photo");

  await write(press("side:customer"));
  const review = asked.find(({ url }) => url.endsWith("/review"))!;
  for (const field of ["rental", "customer", "hi", "a photo"]) expect(review.body).toContain(field);
  const answer = sent.find((m) => m.text?.body.includes("Big deposit"));
  expect(answer.text.body).not.toContain("Fine");
  expect(sent.find((m) => m.type === "upload").body).toContain("OggS voice");
  expect(sent.at(-1).audio).toEqual({ id: "note-1", voice: true });
  expect((await Talk.findOne())!.file?.content).toBeUndefined();
  expect(await Metric.countDocuments()).toBe(3);

  // Pressing the button again must not pay for another review.
  await write(press("side:customer"));
  expect(asked.filter(({ url }) => url.endsWith("/review"))).toHaveLength(1);
});

it("handles a message once, even when WhatsApp delivers it twice", async () => {
  await write({ id: "wamid.same", ...text("hello") });
  await write({ id: "wamid.same", ...text("hello") });
  expect(sent).toHaveLength(1);
});

it("switches to English and back", async () => {
  await write(text("English"));
  await write(photo());
  expect(sent.at(-1).interactive.action.buttons[0].reply.title).toBe("Tenant");
  await write(text("हिंदी"));
  await write(text("?"));
  expect(texts().at(-1)).toContain("नमस्ते");
});

it("still sends the text when there is no voice", async () => {
  failing = "/spoken";
  await write(photo());
  await write(press("side:supplier"));
  expect(texts().some((body) => body.includes("Big deposit"))).toBe(true);
});

it("explains what is wrong with a file", async () => {
  await write(text("english"));
  await write(photo("media-big"));
  expect(texts().at(-1)).toContain("too large");
  await write({ type: "document", document: { id: "media-1", mime_type: "application/zip" } });
  expect(texts().at(-1)).toContain("can't read this kind");
  readable = false;
  await write(photo());
  expect(texts().at(-1)).toContain("couldn't read this");
});

it("limits the files of one person in a day, and never stores their number", async () => {
  for (let i = 0; i < 6; i++) await write(photo());
  expect(texts().at(-1)).toContain("कल");
  expect(asked.filter(({ url }) => url.endsWith("/outline"))).toHaveLength(5);
  const stored = JSON.stringify([await Seen.find().lean(), await Talk.find().select("-file").lean()]);
  expect(stored).not.toContain(PHONE);
});

it("does not exist until it is set up", async () => {
  delete process.env.WHATSAPP_TOKEN;
  await post(text("hi")).expect(404);
  process.env.WHATSAPP_TOKEN = "meta-token";
});
