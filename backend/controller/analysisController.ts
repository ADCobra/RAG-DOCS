import type { Request, Response } from "express";
import Analysis from "../models/analysisModel";
import { recordMetric } from "../models/metricModel";
import ErrorHandler from "../utils/errorHandler";
import callGenai from "../utils/genai";
import { findOwnChat, findOwnDocument } from "./chatController";
import { asBlob, readFile } from "../utils/documentFiles";

const readSide = (value: unknown) => {
  if (value !== "customer" && value !== "supplier") throw new ErrorHandler("Choose which side you are on", 400);
  return value;
};

const save = async (key: object, result: unknown) =>
  // Running the same analysis again replaces the old result.
  Analysis.findOneAndUpdate(key, { result }, { upsert: true, returnDocument: "after" });

const reviewDocument = async (req: Request, res: Response) => {
  const { documentId, side: rawSide } = req.body ?? {};
  const side = readSide(rawSide);
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, documentId);

  const form = new FormData();
  form.append("file", asBlob(await readFile(document._id)), document.name);
  form.append("side", side);
  const { result, metrics } = await callGenai(
    "/contracts/review",
    { method: "POST", body: form },
    "The review could not be completed. Please try again.",
  );

  await recordMetric("review", metrics);
  const analysis = await save({ chatId: chat._id, kind: "review", documentIds: [document._id], side }, result);
  res.json({ success: true, analysis });
};

const compareDocuments = async (req: Request, res: Response) => {
  const { oldDocumentId, newDocumentId, side: rawSide } = req.body ?? {};
  const side = readSide(rawSide);
  const chat = await findOwnChat(req, req.params.id);
  const before = findOwnDocument(chat, oldDocumentId);
  const after = findOwnDocument(chat, newDocumentId);
  if (before === after) throw new ErrorHandler("Choose two different documents", 400);

  const form = new FormData();
  form.append("old", asBlob(await readFile(before._id)), before.name);
  form.append("new", asBlob(await readFile(after._id)), after.name);
  form.append("side", side);
  const { result, metrics } = await callGenai(
    "/contracts/compare",
    { method: "POST", body: form },
    "The comparison could not be completed. Please try again.",
  );

  await recordMetric("compare", metrics);
  const key = { chatId: chat._id, kind: "compare", documentIds: [before._id, after._id], side };
  res.json({ success: true, analysis: await save(key, result) });
};

export { reviewDocument, compareDocuments };
