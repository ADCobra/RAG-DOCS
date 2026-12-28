import { randomBytes } from "crypto";
import type { Request, Response } from "express";
import mongoose from "mongoose";
import Analysis from "../models/analysisModel";
import Chat, { type IChat } from "../models/chatModels";
import Comment from "../models/commentModel";
import Share, { shareExpiry } from "../models/shareModel";
import ErrorHandler from "../utils/errorHandler";
import { sendDocument, sendDocumentText } from "../utils/sendDocument";
import { readView } from "./analysisController";
import { findOwnChat, findOwnDocument } from "./chatController";

const MAX_COMMENTS = 200;

const readText = (value: unknown, name: string, longest: number) => {
  if (typeof value !== "string" || !value.trim()) throw new ErrorHandler(`${name} is required`, 400);
  if (value.length > longest) throw new ErrorHandler(`${name} can be at most ${longest} characters`, 400);
  return value.trim();
};

const createShare = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, req.body.documentId);
  const about = { chatId: chat._id, documentIds: [document._id], kind: "review" as const, ...view };
  if (!(await Analysis.exists(about))) throw new ErrorHandler("Review the contract first", 400);
  // A contract has one link at a time. Making another replaces it, so the old one stops working.
  const share = await Share.findOneAndUpdate(
    { chatId: chat._id },
    { token: randomBytes(24).toString("base64url"), documentId: document._id, ...view, expiresAt: shareExpiry() },
    { upsert: true, returnDocument: "after" },
  );
  res.status(201).json({ success: true, share });
};

const removeShare = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  await Share.deleteOne({ chatId: chat._id });
  res.json({ success: true });
};

const addComment = async (chat: IChat, documentId: unknown, body: any, author: string, byOwner: boolean) => {
  if ((await Comment.countDocuments({ chatId: chat._id })) >= MAX_COMMENTS) {
    throw new ErrorHandler("This review has reached its limit of comments", 400);
  }
  return Comment.create({
    chatId: chat._id,
    documentId: findOwnDocument(chat, String(documentId))._id,
    quote: readText(body?.quote, "The clause", 2000),
    text: readText(body?.text, "A comment", 1000),
    author,
    byOwner,
  });
};

const commentAsOwner = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const comment = await addComment(chat, req.body?.documentId, req.body, req.user.name.slice(0, 60), true);
  res.status(201).json({ success: true, comment });
};

const deleteComment = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const { commentId } = req.params;
  if (!mongoose.isValidObjectId(commentId)) throw new ErrorHandler("Comment not found", 404);
  await Comment.deleteOne({ _id: commentId, chatId: chat._id });
  res.json({ success: true });
};

/** What a link opens. The token is the only thing that grants access. */
const openShare = async (req: Request) => {
  const { token } = req.params;
  // MongoDB can take a minute to delete an expired link, so the date is checked too.
  const share = await Share.findOne({ token: String(token), expiresAt: { $gt: new Date() } });
  const chat = share && (await Chat.findOne({ _id: share.chatId, isDeleted: false }));
  if (!share || !chat) throw new ErrorHandler("This link has expired or was removed", 404);
  return { share, chat, document: findOwnDocument(chat, share.documentId.toString()) };
};

const getShared = async (req: Request, res: Response) => {
  const { share, chat, document } = await openShare(req);
  const { side, language, documentId, expiresAt } = share;
  const review = await Analysis.findOne({
    chatId: chat._id,
    kind: "review",
    documentIds: [documentId],
    side,
    language,
  });
  if (!review) throw new ErrorHandler("This link has expired or was removed", 404);
  const comments = await Comment.find({ chatId: chat._id, documentId }).sort({ createdAt: 1 });
  // The owner's rules are left out: they are private preferences, not part of the contract.
  const { kind, findings, missing, read_together } = review.result;
  res.json({
    success: true,
    title: chat.title,
    document,
    side,
    expiresAt,
    review: { kind, findings, missing, read_together },
    comments,
  });
};

const getSharedDocument = async (req: Request, res: Response) => {
  await sendDocument(res, (await openShare(req)).document);
};

const getSharedDocumentText = async (req: Request, res: Response) => {
  await sendDocumentText(res, (await openShare(req)).document);
};

const commentAsVisitor = async (req: Request, res: Response) => {
  const { share, chat } = await openShare(req);
  const name = readText(req.body?.name, "Your name", 60);
  const comment = await addComment(chat, share.documentId, req.body, name, false);
  res.status(201).json({ success: true, comment });
};

export {
  createShare,
  removeShare,
  commentAsOwner,
  deleteComment,
  getShared,
  getSharedDocument,
  getSharedDocumentText,
  commentAsVisitor,
};
