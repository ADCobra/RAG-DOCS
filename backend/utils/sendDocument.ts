import path from "path";
import type { Response } from "express";
import type { IChat } from "../models/chatModels";
import { asBlob, openFile, readFile } from "./documentFiles";
import ErrorHandler from "./errorHandler";
import { CONTENT_TYPES } from "./fileTypes";
import callGenai from "./genai";

type StoredDocument = IChat["documents"][number];

export const sendDocument = async (res: Response, document: StoredDocument) => {
  const file = await openFile(document._id);
  if (!file) throw new ErrorHandler("Document not found", 404);
  res.attachment(document.name);
  res.type(CONTENT_TYPES[path.extname(document.name).toLowerCase()] ?? "application/octet-stream");
  res.set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" });
  file.on("error", (error) => res.destroy(error)).pipe(res);
};

/** For Word and text files, which the browser can't display itself. */
export const sendDocumentText = async (res: Response, document: StoredDocument) => {
  const form = new FormData();
  form.append("file", asBlob(await readFile(document._id)), document.name);
  const { pages } = await callGenai(
    "/contracts/text",
    { method: "POST", body: form },
    "The document could not be read",
  );
  res.json({ success: true, text: pages.map((page: { text: string }) => page.text).join("\n") });
};
