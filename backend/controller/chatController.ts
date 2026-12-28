import mongoose from "mongoose";
import fs from "fs/promises";
import path from "path";
import type { Request, Response } from "express";
import Chat, { CONTRACT_KINDS, type IChat } from "../models/chatModels";
import Message from "../models/MessageModel";
import ErrorHandler from "../utils/errorHandler";
import callGenai, { openGenai } from "../utils/genai";
import Analysis from "../models/analysisModel";
import Comment from "../models/commentModel";
import Feedback from "../models/feedbackModel";
import Practice from "../models/practiceModel";
import Share from "../models/shareModel";
import { sendDocument, sendDocumentText } from "../utils/sendDocument";
import { asBlob, deleteFiles, saveFile, type UploadedFile } from "../utils/documentFiles";
import { unfinishedJobs } from "../utils/jobs";
import { deleteOneChat, deleteUserChats } from "../utils/deleteChats";

// Express 5 forwards errors thrown in async handlers to the error middleware.

/** The chat, but only if it belongs to the signed-in user. */
export const findOwnChat = async (req: Request, chatId: unknown) => {
  if (typeof chatId !== "string" || !mongoose.isValidObjectId(chatId)) {
    throw new ErrorHandler("Chat not found", 404);
  }
  const chat = await Chat.findOne({ _id: chatId, userId: req.user._id, isDeleted: false });
  if (!chat) throw new ErrorHandler("Chat not found", 404);
  return chat;
};

export const findOwnDocument = (chat: IChat, documentId: unknown) => {
  const document = chat.documents.find((d) => d._id.toString() === documentId);
  if (!document) throw new ErrorHandler("Document not found", 404);
  return document;
};

/** Turns scans and photos into searchable PDFs, so that everything else can treat them as normal files. */
export const prepare = async (file: UploadedFile) => {
  const form = new FormData();
  form.append("file", asBlob(file.buffer, file.mimetype), file.originalname);
  const response = await openGenai(
    "/contracts/prepare",
    { method: "POST", body: form },
    `"${file.originalname}" could not be read`,
  );
  if (response.status === 204) return { file, scannedPages: 0 };
  return {
    file: {
      originalname: `${path.parse(file.originalname).name}.pdf`,
      mimetype: "application/pdf",
      buffer: Buffer.from(await response.arrayBuffer()),
    },
    scannedPages: Number(response.headers.get("x-scanned-pages")),
  };
};

const buildChat = async (userId: mongoose.Types.ObjectId, title: string, uploads: UploadedFile[]) => {
  const prepared = await Promise.all(uploads.map(prepare));
  const files = prepared.map(({ file }) => file);
  if (new Set(files.map((file) => file.originalname)).size < files.length) {
    throw new ErrorHandler("Give the two files different names so you can tell them apart", 400);
  }
  const chat = await Chat.create({
    userId,
    title: title.trim().slice(0, 200),
    lastMessageAt: new Date(),
    documents: prepared.map(({ file, scannedPages }) => ({ name: file.originalname, scannedPages })),
  });
  const chatId = chat._id as mongoose.Types.ObjectId;

  try {
    const form = new FormData();
    form.append("chat_id", chatId.toString());
    form.append("user_id", userId.toString());
    for (const [i, file] of files.entries()) {
      form.append("files", asBlob(file.buffer, file.mimetype), file.originalname);
      form.append("document_ids", chat.documents[i]._id.toString());
      await saveFile(chat.documents[i]._id, chatId, file);
    }
    await callGenai("/documents/upload", { method: "POST", body: form }, "Failed to process documents");
  } catch (error) {
    await deleteFiles([chatId]);
    await chat.deleteOne();
    throw error;
  }
  return chat;
};

const createChat = async (req: Request, res: Response) => {
  const { title } = req.body ?? {};
  const files = (req.files ?? []) as Express.Multer.File[];
  if (typeof title !== "string" || !title.trim()) throw new ErrorHandler("Title is required", 400);
  if (files.length === 0) throw new ErrorHandler("At least one document is required", 400);
  res.status(201).json({ success: true, chat: await buildChat(req.user._id, title, files) });
};

const SAMPLES = ["cloud-services-agreement-v1.pdf", "cloud-services-agreement-v2.pdf"];

const createSampleChat = async (req: Request, res: Response) => {
  const files = await Promise.all(
    SAMPLES.map(async (name) => ({
      originalname: name,
      mimetype: "application/pdf",
      // Found from the working directory, which is backend/ both in development and in Docker.
      buffer: await fs.readFile(path.resolve("samples", name)),
    })),
  );
  res.status(201).json({ success: true, chat: await buildChat(req.user._id, "Sample: cloud services", files) });
};

const getAllChats = async (req: Request, res: Response) => {
  const chats = await Chat.find({ userId: req.user._id, isDeleted: false }).sort({ lastMessageAt: -1 });
  res.json({ success: true, chats });
};

const getChatById = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const about = { chatId: chat._id };
  // Before the analyses, so that a review that finishes just now is in one of the two.
  const jobs = await unfinishedJobs(chat._id);
  const [messages, analyses, comments, feedback, share, practices] = await Promise.all([
    Message.find(about).sort({ createdAt: 1 }),
    Analysis.find(about).sort({ updatedAt: -1 }),
    Comment.find(about).sort({ createdAt: 1 }),
    Feedback.find(about),
    Share.findOne(about),
    Practice.find(about).sort({ createdAt: -1 }),
  ]);
  res.json({ success: true, chat, messages, analyses, comments, feedback, share, practices, jobs });
};

const getDocument = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  await sendDocument(res, findOwnDocument(chat, req.params.documentId));
};

const getDocumentText = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  await sendDocumentText(res, findOwnDocument(chat, req.params.documentId));
};

const deleteChat = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  await deleteOneChat(chat._id as mongoose.Types.ObjectId);
  res.json({ success: true, message: "Chat deleted successfully" });
};

const deleteAllChat = async (req: Request, res: Response) => {
  await deleteUserChats(req.user._id);
  res.json({ success: true, message: "All chats deleted successfully" });
};

const changeChatName = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const { newName } = req.body ?? {};
  if (typeof newName !== "string" || !newName.trim()) throw new ErrorHandler("A name is required", 400);

  chat.title = newName;
  await chat.save();
  res.json({ success: true, chat });
};

const changeKind = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const { kind } = req.body ?? {};
  if (!CONTRACT_KINDS.includes(kind)) throw new ErrorHandler("Choose a kind of contract", 400);
  chat.kind = kind;
  await chat.save();
  res.json({ success: true, chat });
};

export {
  changeKind,
  createChat,
  createSampleChat,
  getAllChats,
  getChatById,
  getDocument,
  getDocumentText,
  deleteChat,
  deleteAllChat,
  changeChatName,
};
