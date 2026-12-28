import type { Request, Response } from "express";
import mongoose from "mongoose";
import { recordMetric } from "../models/metricModel";
import Practice, { type IPractice } from "../models/practiceModel";
import ErrorHandler from "../utils/errorHandler";
import callGenai from "../utils/genai";
import { findReview, json, readView } from "./analysisController";
import { findOwnChat } from "./chatController";

const LEVELS = ["easy", "normal", "hard"] as const;
/** The same as MAX_TURNS in genai/app/practice.py. */
const MAX_TURNS = 12;
const FAILURE = "The other side did not answer. Please try again.";

const askGenai = async (step: "start" | "answer" | "finish", body: object) => {
  const { result, metrics } = await callGenai(`/practice/${step}`, { method: "POST", ...json(body) }, FAILURE);
  await recordMetric("practice", metrics);
  return result;
};

/** What may leave the server: everything but the other side's limits. */
const visible = (practice: IPractice) => {
  const { brief, ...rest } = practice.toObject();
  return rest;
};

const startPractice = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const { level = "normal" } = req.body;
  if (!LEVELS.includes(level)) throw new ErrorHandler("Choose easy, normal or hard", 400);
  const chat = await findOwnChat(req, req.params.id);
  const { document, review } = await findReview(chat, req.body.documentId, view);
  const findings = review.result.findings.filter((f: { risk: string }) => f.risk !== "low");
  if (findings.length === 0) throw new ErrorHandler("There is nothing to negotiate: every clause is low risk", 400);
  const about = { ...view, level, kind: review.result.kind };
  const { brief, points, message } = await askGenai("start", { ...about, document_id: document._id, findings });
  const practice = await Practice.create({
    ...about,
    chatId: chat._id,
    documentId: document._id,
    brief,
    points,
    messages: [{ role: "other", text: message }],
  });
  res.status(201).json({ success: true, practice: visible(practice) });
};

/** A talk that is still going on, with the other side's limits. */
const findOpen = async (req: Request) => {
  const chat = await findOwnChat(req, req.params.id);
  const { practiceId } = req.params;
  const practice =
    mongoose.isValidObjectId(practiceId) &&
    (await Practice.findOne({ _id: practiceId, chatId: chat._id }).select("+brief"));
  if (!practice) throw new ErrorHandler("Practice not found", 404);
  if (practice.result) throw new ErrorHandler("This practice is over. Start a new one", 400);
  return practice;
};

const talk = (practice: IPractice, messages = practice.messages) => ({
  document_id: practice.documentId,
  side: practice.side,
  kind: practice.kind,
  language: practice.language,
  level: practice.level,
  brief: practice.brief,
  points: practice.points,
  messages: messages.map(({ role, text }) => ({ role, text })),
});

const turns = (practice: IPractice) => practice.messages.filter((m) => m.role === "user").length;

/** Saves a change, unless the talk went on in another window in the meantime. */
const save = async (practice: IPractice, change: object) => {
  const same = { _id: practice._id, result: null, messages: { $size: practice.messages.length } };
  const saved = await Practice.findOneAndUpdate(same, change, { returnDocument: "after" });
  if (!saved) throw new ErrorHandler("This practice went on in another window. Open the contract again", 409);
  return saved;
};

const answerPractice = async (req: Request, res: Response) => {
  const { text } = req.body ?? {};
  if (typeof text !== "string" || !text.trim() || text.length > 1000) {
    throw new ErrorHandler("Say something of at most 1000 characters", 400);
  }
  const practice = await findOpen(req);
  if (turns(practice) >= MAX_TURNS) throw new ErrorHandler("That was the last message. See how you did", 400);
  const mine = { role: "user" as const, text: text.trim() };
  const { message, points } = await askGenai("answer", talk(practice, [...practice.messages, mine]));
  const theirs = { role: "other" as const, text: message };
  const saved = await save(practice, { points, $push: { messages: { $each: [mine, theirs] } } });
  res.json({ success: true, practice: visible(saved) });
};

const finishPractice = async (req: Request, res: Response) => {
  const practice = await findOpen(req);
  if (turns(practice) === 0) throw new ErrorHandler("Say something first", 400);
  const result = await askGenai("finish", talk(practice));
  res.json({ success: true, practice: visible(await save(practice, { result })) });
};

export { answerPractice, finishPractice, startPractice };
