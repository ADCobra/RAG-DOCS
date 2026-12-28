/**
 * Background reviews with a real Redis and a real message broker. Set TEST_REDIS_URL
 * and TEST_RABBITMQ_URL to run these. GitHub does, with RabbitMQ.
 */
import amqp, { type ChannelModel, type ConfirmChannel } from "amqplib";
import http from "http";
import Redis from "ioredis";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import type { AddressInfo } from "net";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../app";
import Analysis from "../models/analysisModel";
import Metric from "../models/metricModel";
import { type Job, startJobs, stopJobs } from "../utils/jobs";

const { TEST_REDIS_URL, TEST_RABBITMQ_URL } = process.env;

describe.skipIf(!TEST_REDIS_URL || !TEST_RABBITMQ_URL)("background reviews", () => {
  let mongo: MongoMemoryServer;
  let redis: Redis;
  let broker: ChannelModel;
  let channel: ConfirmChannel;
  let queueWorks = true;
  let queued: Record<string, string>[] = [];
  const told: { userId: string; job: Job }[] = [];

  // Stands in for the AI service, and does to Redis what it does (genai/app/jobs.py).
  const genai = http.createServer((req, res) => {
    let body = "";
    req.on("data", (part) => (body += part));
    req.on("end", async () => {
      const send = (status: number, reply: object) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
      if (req.url!.endsWith("/prepare")) return res.writeHead(204).end();
      if (req.url!.endsWith("/review")) return send(200, { result: { findings: [] }, metrics: { total_ms: 1, cost_usd: 0 } });
      if (!req.url!.endsWith("/review/jobs")) return send(200, { success: true });
      if (!queueWorks) return send(503, {});
      const field = (name: string) => new RegExp(`name="${name}"\\r\\n\\r\\n(.*)\\r\\n`).exec(body)![1];
      const about = Object.fromEntries(["user_id", "chat_id", "document_id", "side", "language"].map((n) => [n, field(n)]));
      const job = { id: `job${queued.length}`, state: "waiting", done: "0", total: "0", found: "0", ...about };
      queued.push(job);
      await redis.hset(`review-job:${job.id}`, job);
      await redis.set(`review-job:${job.id}:work`, "the text of the contract");
      await redis.sadd(`chat-jobs:${about.chat_id}`, job.id);
      send(202, { job });
    });
  });

  beforeAll(async () => {
    process.env.REDIS_URL = TEST_REDIS_URL;
    process.env.RABBITMQ_URL = TEST_RABBITMQ_URL;
    process.env.JWT_SECRET = "test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await new Promise<void>((resolve) => genai.listen(0, "127.0.0.1", resolve));
    process.env.FASTAPI_URL = `http://127.0.0.1:${(genai.address() as AddressInfo).port}`;
    redis = new Redis(TEST_REDIS_URL!);
    broker = await amqp.connect(TEST_RABBITMQ_URL!);
    channel = await broker.createConfirmChannel();
    await channel.assertQueue("review-results", { durable: true });
    await channel.purgeQueue("review-results");
    await startJobs((userId, job) => told.push({ userId, job }));
  });

  afterAll(async () => {
    await stopJobs();
    await broker.close();
    redis.disconnect();
    await mongoose.disconnect();
    await mongo.stop();
    genai.close();
    delete process.env.REDIS_URL;
    delete process.env.RABBITMQ_URL;
  });

  beforeEach(async () => {
    await redis.flushdb();
    await mongoose.connection.db!.dropDatabase();
    queueWorks = true;
    queued = [];
    told.length = 0;
  });

  const until = async (check: () => Promise<unknown> | unknown) => {
    for (let i = 0; i < 200; i++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("It did not happen in time");
  };

  const open = async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/user/guest").expect(201);
    const { chat } = (
      await agent.post("/api/v1/chat").field("title", "Trip").attach("documents", Buffer.from("%PDF"), "a.pdf").expect(201)
    ).body;
    const base = `/api/v1/chat/${chat._id}`;
    const review = () => agent.post(`${base}/review`).send({ documentId: chat.documents[0]._id, side: "customer" });
    return { agent, chat, base, review };
  };

  /** What a worker sends when it is finished. */
  const finish = async (job: Record<string, string>, extra: object) => {
    channel.sendToQueue("review-results", Buffer.from(JSON.stringify({ ...job, ...extra })), { persistent: true });
    await channel.waitForConfirms();
  };
  const finished = { result: { kind: "services", findings: [] }, metrics: { total_ms: 5, cost_usd: 0.1, model: "m" } };

  it("start at once, can be found again, and are not started twice", async () => {
    const { agent, chat, base, review } = await open();
    const { job } = (await review().expect(202)).body;
    expect(job).toMatchObject({ state: "waiting", chatId: chat._id, side: "customer", done: 0 });
    expect((await review().expect(202)).body.job.id).toBe(job.id);
    expect(queued).toHaveLength(1);
    expect((await agent.get(base)).body.jobs).toMatchObject([{ id: job.id }]);
    expect((await agent.get(`${base}/review/${job.id}`).expect(200)).body).toMatchObject({ job: { id: job.id }, analysis: null });
    const other = await open();
    await other.agent.get(`${base}/review/${job.id}`).expect(404);
    await other.agent.get(`${other.base}/review/${job.id}`).expect(404);
  });

  it("are saved once, even when the result arrives twice, and the user is told", async () => {
    const { agent, chat, base, review } = await open();
    const { job } = (await review()).body;
    await finish(queued[0], finished);
    await finish(queued[0], finished);
    await until(() => told.some((update) => update.job.state === "done"));
    await until(async () => (await channel.checkQueue("review-results")).messageCount === 0);
    expect(told[0].userId).toBe(chat.userId);
    const reply = (await agent.get(`${base}/review/${job.id}`)).body;
    expect(reply).toMatchObject({ job: { state: "done" }, analysis: { result: finished.result, writtenBy: "m" } });
    expect([await Analysis.countDocuments(), await Metric.countDocuments()]).toEqual([1, 1]);
    expect((await agent.get(base)).body.jobs).toEqual([]);
    expect(await redis.exists(`review-job:${job.id}:work`)).toBe(0); // the text is not needed any more
  });

  it("say so when they fail", async () => {
    const { agent, base, review } = await open();
    const { job } = (await review()).body;
    await finish(queued[0], { failed: true });
    await until(() => told.some((update) => update.job.state === "failed"));
    expect((await agent.get(`${base}/review/${job.id}`)).body).toMatchObject({ job: { state: "failed" }, analysis: null });
    expect((await review().expect(202)).body.job.id).not.toBe(job.id);
  });

  it("leave nothing behind when the contract is deleted", async () => {
    const { agent, base, review } = await open();
    await review();
    await agent.delete(base).expect(200);
    expect(await redis.keys("*")).toEqual([]);
    await finish(queued[0], finished);
    await until(async () => (await channel.checkQueue("review-results")).messageCount === 0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await Analysis.countDocuments()).toBe(0);
  });

  it("run in the request when the queue is not working", async () => {
    const { review } = await open();
    queueWorks = false;
    expect((await review().expect(200)).body.analysis.kind).toBe("review");
  });
});
