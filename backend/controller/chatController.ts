import mongoose from "mongoose";
import fs from "fs/promises";
import path from "path";
import type { Request, Response } from "express";
import Chat, { type IChat } from "../models/chatModels";
import Message from "../models/MessageModel";
import ErrorHandler from "../utils/errorHandler";
import callGenai from "../utils/genai";
import Analysis from "../models/analysisModel";
import { asBlob, deleteFiles, openFile, readFile, saveFile, type UploadedFile } from "../utils/documentFiles";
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

const buildChat = async (userId: mongoose.Types.ObjectId, title: string, files: UploadedFile[]) => {
  const chat = await Chat.create({
    userId,
    title: title.trim().slice(0, 200),
    lastMessageAt: new Date(),
    documents: files.map((file) => ({ name: file.originalname })),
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
  if (new Set(files.map((file) => file.originalname)).size < files.length) {
    throw new ErrorHandler("Give the two files different names so you can tell them apart", 400);
  }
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
  const messages = await Message.find({ chatId: chat._id }).sort({ createdAt: 1 });
  const analyses = await Analysis.find({ chatId: chat._id }).sort({ updatedAt: -1 });
  res.json({ success: true, chat, messages, analyses });
};

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain; charset=utf-8",
};

const getDocument = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, req.params.documentId);
  const file = await openFile(document._id);
  if (!file) throw new ErrorHandler("Document not found", 404);

  res.attachment(document.name);
  res.type(CONTENT_TYPES[path.extname(document.name).toLowerCase()] ?? "application/octet-stream");
  res.set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" });
  file.on("error", (error) => res.destroy(error)).pipe(res);
};

// For Word and text files, which the browser can't display itself.
const getDocumentText = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, req.params.documentId);
  const form = new FormData();
  form.append("file", asBlob(await readFile(document._id)), document.name);
  const { pages } = await callGenai(
    "/contracts/text",
    { method: "POST", body: form },
    "The document could not be read",
  );
  res.json({ success: true, text: pages.map((page: { text: string }) => page.text).join("\n") });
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

export {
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
