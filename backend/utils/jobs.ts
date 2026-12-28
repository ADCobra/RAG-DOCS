import amqp, { type Channel, type ChannelModel, type RecoveringChannelModel } from "amqplib";
import Redis from "ioredis";
import mongoose from "mongoose";
import Analysis from "../models/analysisModel";
import Chat from "../models/chatModels";
import { recordMetric } from "../models/metricModel";

/**
 * Reviews that run in the background. The AI service puts a job in a RabbitMQ
 * queue and a worker does it (genai/app/jobs.py and worker.py). The worker
 * writes how far it is to Redis, and sends the result back through a second
 * queue, which is read here. Several backends can share the work: each result
 * goes to one of them, and each update goes to all, because any of them may
 * have the user's browser connected.
 *
 * Without REDIS_URL and RABBITMQ_URL, a review runs while the request waits.
 */

const RESULTS = "review-results";
const CHANNEL = "review-progress";

type Id = mongoose.Types.ObjectId;

export interface Job {
  id: string;
  chatId: string;
  documentId: string;
  side: "customer" | "supplier";
  language: "en" | "hi";
  state: "waiting" | "running" | "done" | "failed";
  /** Requests to the AI: finished, and in all. */
  done: number;
  total: number;
  /** Clauses reported so far, before their quotes are checked. */
  found: number;
}

let redis: Redis | undefined;
let updates: Redis | undefined;
let queue: RecoveringChannelModel | undefined;

export const inBackground = () => Boolean(process.env.REDIS_URL && process.env.RABBITMQ_URL);

const store = () => {
  if (!redis) {
    // Fails quickly when Redis is away. A page must not wait for a progress bar.
    redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 1 });
    redis.on("error", (error) => console.error("Redis:", error.message));
  }
  return redis;
};

const key = (id: string) => `review-job:${id}`;
const ofChat = (chatId: unknown) => `chat-jobs:${chatId}`;

export const asJob = (hash: Record<string, string>): Job => ({
  id: hash.id,
  chatId: hash.chat_id,
  documentId: hash.document_id,
  side: hash.side as Job["side"],
  language: hash.language as Job["language"],
  state: hash.state as Job["state"],
  done: Number(hash.done),
  total: Number(hash.total),
  found: Number(hash.found),
});

export const findJob = async (chatId: unknown, jobId: string): Promise<Job | null> => {
  if (!inBackground()) return null;
  const hash = await store().hgetall(key(jobId));
  // The caller has checked the chat, so a job of another chat stays hidden.
  return hash.id && hash.chat_id === String(chatId) ? asJob(hash) : null;
};

/** The reviews of a chat that are still waiting or running. */
export const unfinishedJobs = async (chatId: unknown): Promise<Job[]> => {
  if (!inBackground()) return [];
  try {
    const ids = await store().smembers(ofChat(chatId));
    const jobs = await Promise.all(ids.map((id) => findJob(chatId, id)));
    return jobs.filter((job): job is Job => job?.state === "waiting" || job?.state === "running");
  } catch (error) {
    console.error("Could not look up running reviews:", error);
    return [];
  }
};

/** Forgets the jobs of deleted chats. A worker that is busy with one notices, and stops. */
export const forgetJobs = async (chatIds: Id[]) => {
  if (!inBackground()) return;
  for (const chatId of chatIds) {
    const ids = await store().smembers(ofChat(chatId));
    await store().del(ofChat(chatId), ...ids.flatMap((id) => [key(id), `${key(id)}:work`, `${key(id)}:replies`]));
  }
};

const setState = async (id: string, state: Job["state"]) => {
  if (!(await store().exists(key(id)))) return;
  await store().hset(key(id), { state });
  await store().del(`${key(id)}:work`, `${key(id)}:replies`);
  await store().publish(CHANNEL, JSON.stringify(await store().hgetall(key(id))));
};

/** Stores a finished review. A message can arrive twice, so doing this again changes nothing. */
export const saveResult = async (message: any) => {
  const { id, chat_id, document_id, side, language, result, metrics, failed } = message;
  if ((await store().hget(key(id), "state")) === "done") return;
  if (failed) return setState(id, "failed");

  const wanted = { _id: chat_id, isDeleted: false, "documents._id": document_id };
  if (!(await Chat.exists(wanted))) return;
  const about = { chatId: chat_id, documentIds: [document_id], kind: "review" as const, side, language };
  await Analysis.findOneAndUpdate(about, { result, writtenBy: metrics.model }, { upsert: true });
  // The user may have deleted the contract in between.
  if (!(await Chat.exists(wanted))) await Analysis.deleteOne(about);
  await recordMetric("review", metrics);
  await setState(id, "done");
};

const readResults = async (channel: Channel) => {
  await channel.assertQueue(RESULTS, { durable: true });
  await channel.prefetch(1); // one after the other, so that a repeated message sees that the first was saved
  await channel.consume(RESULTS, async (message) => {
    if (!message) return;
    try {
      await saveResult(JSON.parse(message.content.toString()));
      channel.ack(message);
    } catch (error) {
      console.error("Could not save a review:", error);
      const useless = [SyntaxError, mongoose.Error.CastError, mongoose.Error.ValidationError].some((kind) => error instanceof kind);
      // Anything else, such as a database that is restarting, is worth another try.
      if (useless) channel.ack(message);
      else setTimeout(() => channel.nack(message), 3000);
    }
  });
};

/** Starts listening for results and progress. `tell` gets every update, with the user it belongs to. */
export const startJobs = async (tell: (userId: string, job: Job) => void) => {
  if (!inBackground()) return;
  updates = store().duplicate();
  updates.on("error", (error) => console.error("Redis:", error.message));
  updates.on("message", (_channel, text) => {
    const hash = JSON.parse(text);
    tell(hash.user_id, asJob(hash));
  });
  updates.subscribe(CHANNEL).catch((error) => console.error("Redis:", error.message));

  // Reconnects by itself, and `setup` runs again each time.
  queue = await amqp.connect(process.env.RABBITMQ_URL!, {
    recovery: { waitForConnect: false, setup: async (model: ChannelModel) => readResults(await model.createChannel()) },
  });
  queue.on("error", (error) => console.error("RabbitMQ:", error.message));
  queue.on("disconnect", () => console.error("RabbitMQ: connection lost, trying again"));
};

export const stopJobs = async () => {
  await queue?.close();
  updates?.disconnect();
  redis?.disconnect();
  redis = updates = queue = undefined;
};
