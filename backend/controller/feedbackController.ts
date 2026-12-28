import type { Request, Response } from "express";
import mongoose from "mongoose";
import Analysis from "../models/analysisModel";
import Feedback, { EXPECTED } from "../models/feedbackModel";
import Rating from "../models/ratingModel";
import ErrorHandler from "../utils/errorHandler";
import { readView } from "./analysisController";
import { findOwnChat, findOwnDocument } from "./chatController";

const LONGEST_NOTE = 500;
const LONGEST_QUOTE = 2000;

const readVote = (body: any, risk: string) => {
  const { correct, expected, note = "" } = body ?? {};
  if (typeof correct !== "boolean") throw new ErrorHandler("Say whether the finding was right", 400);
  if (correct) return { correct, shared: false };
  if (!EXPECTED.includes(expected) || expected === risk) {
    throw new ErrorHandler("Choose what the finding should have been", 400);
  }
  if (typeof note !== "string" || note.length > LONGEST_NOTE) {
    throw new ErrorHandler(`A note can be at most ${LONGEST_NOTE} characters`, 400);
  }
  return { correct, expected, note: note.trim() || undefined, shared: body.shared === true };
};

/** The wording to keep as a test. The user can change it first, to take out names or amounts. */
const readQuotes = (quotes: unknown, count: number): string[] => {
  const valid = (quote: unknown) => typeof quote === "string" && quote.trim() && quote.length <= LONGEST_QUOTE;
  if (!Array.isArray(quotes) || quotes.length !== count || !quotes.every(valid)) {
    throw new ErrorHandler("The clause to share is missing or too long", 400);
  }
  return quotes.map((quote: string) => quote.trim());
};

const saveFeedback = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, req.body.documentId);
  const review = await Analysis.findOne({ chatId: chat._id, documentIds: [document._id], kind: "review", ...view });
  // Looked up rather than taken from the request, so a test records what the review really said.
  const finding = review?.result.findings.find(
    (f: any) => f.clause === req.body.clause && f.risk === req.body.risk && f.quote === req.body.quote,
  );
  if (!finding) throw new ErrorHandler("That finding is not in the review", 404);

  const { clause, risk, quote } = finding;
  const vote = readVote(req.body, risk);
  const quotes = vote.shared ? readQuotes(req.body.quotes, 1 + (finding.also?.length ?? 0)) : undefined;

  const about = { chatId: chat._id, documentId: document._id, side: view.side, clause, risk, quote };
  const earlier = await Feedback.findOne(about);
  const ratingId = earlier?.ratingId ?? new mongoose.Types.ObjectId();
  // Replaced as a whole, so a changed vote leaves nothing of the old one behind.
  await Rating.findOneAndReplace(
    { _id: ratingId },
    {
      kind: review!.result.kind,
      side: view.side,
      clause,
      risk,
      correct: vote.correct,
      expected: vote.expected,
      quotes,
      note: vote.shared ? vote.note : undefined,
      writtenBy: review!.writtenBy,
    },
    { upsert: true },
  );
  const feedback = await Feedback.findOneAndReplace(about, { ...about, ...vote, ratingId }, {
    upsert: true,
    returnDocument: "after",
  });
  res.json({ success: true, feedback });
};

const removeFeedback = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const { feedbackId } = req.params;
  if (!mongoose.isValidObjectId(feedbackId)) throw new ErrorHandler("Feedback not found", 404);
  const feedback = await Feedback.findOneAndDelete({ _id: feedbackId, chatId: chat._id });
  if (feedback) await Rating.deleteOne({ _id: feedback.ratingId });
  res.json({ success: true });
};

export { saveFeedback, removeFeedback };
