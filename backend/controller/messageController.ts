import type { Request, Response } from "express";
import ErrorHandler from "../utils/errorHandler";
import Message from "../models/MessageModel";
import { recordMetric } from "../models/metricModel";
import { openGenai, readEvents } from "../utils/genai";
import { findOwnChat } from "./chatController";

const MAX_QUESTION = 5000;
const HISTORY_LENGTH = 10;
const FAILURE = "The AI service could not answer. Please try again.";

/**
 * Asks the AI service, passes its events to `send`, and saves the question with
 * its answer. `ready` is called once the AI service has accepted the question.
 */
const answer = async (
  req: Request,
  chatId: unknown,
  question: unknown,
  send: (event: object) => void = () => {},
  ready: () => void = () => {},
) => {
  if (typeof question !== "string" || !question.trim()) throw new ErrorHandler("A question is required", 400);
  if (question.length > MAX_QUESTION) {
    throw new ErrorHandler(`Questions can be at most ${MAX_QUESTION} characters`, 400);
  }

  const chat = await findOwnChat(req, chatId);
  const askedAt = new Date();
  const recent = await Message.find({ chatId: chat._id }).sort({ createdAt: -1 }).limit(HISTORY_LENGTH);

  const upstream = await openGenai(
    "/message/ask",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat._id,
        question,
        history: recent.reverse().map(({ role, content }) => ({ role, content })),
      }),
    },
    FAILURE,
  );

  ready();

  let done: any = null;
  // Keeps reading if the visitor leaves, so the answer is there when they return.
  for await (const event of readEvents(upstream)) {
    if (event.type === "done") done = event;
    else if (event.type === "error") throw new Error("The AI service reported a failure");
    else send(event);
  }
  if (!done) throw new Error("The AI service stopped before finishing");

  // Saved together, so a failed answer doesn't leave a question hanging in the chat.
  const base = { chatId: chat._id, userId: req.user._id };
  const userMessage = await Message.create({ ...base, role: "user", content: question, createdAt: askedAt });
  const aiMessage = await Message.create({
    ...base,
    role: "assistant",
    content: done.answer,
    metadata: { sources: done.sources, steps: done.steps, verdict: done.verdict },
  });
  await recordMetric("answer", done.metrics, done.verdict);

  chat.lastMessageAt = new Date();
  chat.messageCount += 2;
  await chat.save();
  return { userMessage, aiMessage };
};

// Replies with one JSON event per line: the AI service's own events as they
// happen, then either {type: "saved", userMessage, aiMessage} or {type: "error"}.
const newQuestionAsked = async (req: Request, res: Response) => {
  const { chatId, question } = req.body ?? {};
  const send = (event: object) => res.writable && res.write(`${JSON.stringify(event)}\n`);
  try {
    const saved = await answer(req, chatId, question, send, () => {
      // no-transform stops proxies from holding the reply back to compress it.
      res.set({ "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache, no-transform" });
      res.flushHeaders();
    });
    send({ type: "saved", ...saved });
  } catch (error) {
    if (!res.headersSent) throw error;
    // The 200 status has already gone out, so the failure is sent as an event.
    console.error("Answering failed:", error);
    send({ type: "error", message: FAILURE });
  }
  res.end();
};

export { answer, newQuestionAsked };
