import path from "path";
import type { Request, Response } from "express";
import Analysis, { type AnalysisKind, type IAnalysis } from "../models/analysisModel";
import Chat, { type IChat } from "../models/chatModels";
import { recordMetric } from "../models/metricModel";
import { asBlob, readFile } from "../utils/documentFiles";
import ErrorHandler from "../utils/errorHandler";
import { CONTENT_TYPES } from "../utils/fileTypes";
import callGenai, { openGenai } from "../utils/genai";
import { asJob, findJob, inBackground, type Job, unfinishedJobs } from "../utils/jobs";
import { findOwnChat, findOwnDocument } from "./chatController";

const DEFAULT_KIND = "services";

export const readView = (body: any): { side: "customer" | "supplier"; language: "en" | "hi" } => {
  const { side, language = "en" } = body ?? {};
  if (side !== "customer" && side !== "supplier") throw new ErrorHandler("Choose which side you are on", 400);
  if (language !== "en" && language !== "hi") throw new ErrorHandler("Choose English or Hindi", 400);
  return { side, language };
};

const FAILURES: Record<AnalysisKind, string> = {
  outline: "The contract's type and dates could not be read. Please try again.",
  review: "The review could not be completed. Please try again.",
  explain: "The explanation could not be completed. Please try again.",
  compare: "The comparison could not be completed. Please try again.",
  email: "The email could not be written. Please try again.",
  law: "The comparison with the law could not be completed. Please try again.",
};

/** Runs one analysis in the AI service and stores it, replacing an earlier run of the same one. */
const analyse = async (kind: AnalysisKind, key: object, init: RequestInit) => {
  const { result, metrics } = await callGenai(`/contracts/${kind}`, { method: "POST", ...init }, FAILURES[kind]);
  await recordMetric(kind, metrics);
  const made = { result, writtenBy: metrics.model };
  return Analysis.findOneAndUpdate({ kind, ...key }, made, { upsert: true, returnDocument: "after" });
};

export const json = (body: object): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const formWith = async (files: Record<string, IChat["documents"][number]>, fields: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [field, document] of Object.entries(files)) {
    form.append(field, asBlob(await readFile(document._id)), document.name);
  }
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
};

const outlineDocument = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const document = findOwnDocument(chat, req.body?.documentId);
  const key = { chatId: chat._id, documentIds: [document._id] };
  // With its id, the AI service also puts the dates in the SQL database, for the timeline.
  const body = await formWith({ file: document }, { document_id: document._id.toString() });
  const analysis = await analyse("outline", key, { body });
  if (!chat.kind) {
    chat.kind = analysis.result.kind;
    await chat.save();
  }
  res.json({ success: true, analysis, chat });
};

/** Queues a review, or returns the same one that is already on its way. Null when the queue is not working. */
const queueReview = async (
  req: Request,
  chat: IChat,
  document: IChat["documents"][number],
  fields: { side: string; language: string; kind: string; rules: string },
): Promise<Job | null> => {
  const { side, language } = fields;
  const same = (job: Job) =>
    job.documentId === document._id.toString() && job.side === side && job.language === language;
  const running = (await unfinishedJobs(chat._id)).find(same);
  if (running) return running;
  const ids = { user_id: `${req.user._id}`, chat_id: `${chat._id}`, document_id: `${document._id}` };
  const body = await formWith({ file: document }, { ...fields, ...ids });
  try {
    const { job } = await callGenai("/contracts/review/jobs", { method: "POST", body }, FAILURES.review);
    return asJob(job);
  } catch (error) {
    if (error instanceof ErrorHandler && error.statusCode === 422) throw error; // the file is the problem
    console.error("The review could not be queued, so it runs now instead");
    return null;
  }
};

/** Either the finished review, or the background job that is working on it. */
export const startReview = async (
  req: Request,
  chat: IChat,
  documentId: unknown,
  view: ReturnType<typeof readView>,
): Promise<{ analysis: IAnalysis } | { job: Job }> => {
  const document = findOwnDocument(chat, documentId);
  const fields = { ...view, kind: chat.kind ?? DEFAULT_KIND, rules: JSON.stringify(req.user.rules) };
  const job = inBackground() && (await queueReview(req, chat, document, fields));
  if (job) return { job };
  const key = { chatId: chat._id, documentIds: [document._id], ...view };
  return { analysis: await analyse("review", key, { body: await formWith({ file: document }, fields) }) };
};

const reviewDocument = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  const started = await startReview(req, chat, req.body.documentId, view);
  res.status("job" in started ? 202 : 200).json({ success: true, ...started });
};

/** How far a background review is, for browsers that can't get live updates, and the review once it is done. */
const getReviewJob = async (req: Request, res: Response) => {
  const chat = await findOwnChat(req, req.params.id);
  const job = await findJob(chat._id, String(req.params.jobId));
  if (!job) throw new ErrorHandler("This review is no longer running. Please start it again", 404);
  const { side, language } = job;
  const documentIds = [findOwnDocument(chat, job.documentId)._id];
  const about = { chatId: chat._id, documentIds, kind: "review" as const, side, language };
  res.json({ success: true, job, analysis: job.state === "done" ? await Analysis.findOne(about) : null });
};

/** Goes through one document from one point of view. */
const readFor = async (what: "explain" | "law", chat: IChat, documentId: unknown, view: ReturnType<typeof readView>) => {
  const document = findOwnDocument(chat, documentId);
  const key = { chatId: chat._id, documentIds: [document._id], ...view };
  const body = await formWith({ file: document }, { ...view, kind: chat.kind ?? DEFAULT_KIND });
  return analyse(what, key, { body });
};

const explainDocument = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  res.json({ success: true, analysis: await readFor("explain", chat, req.body.documentId, view) });
};

/** Compares a contract with the sections of Indian law that matter for its kind. */
export const checkLaw = (chat: IChat, documentId: unknown, view: ReturnType<typeof readView>) =>
  readFor("law", chat, documentId, view);

const checkDocumentLaw = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  res.json({ success: true, analysis: await checkLaw(chat, req.body.documentId, view) });
};

const compareDocuments = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  const before = findOwnDocument(chat, req.body.oldDocumentId);
  const after = findOwnDocument(chat, req.body.newDocumentId);
  if (before === after) throw new ErrorHandler("Choose two different documents", 400);

  const key = { chatId: chat._id, documentIds: [before._id, after._id], ...view };
  const body = await formWith({ old: before, new: after }, { ...view, kind: chat.kind ?? DEFAULT_KIND });
  res.json({ success: true, analysis: await analyse("compare", key, { body }) });
};

/** Everything already known about a document from one point of view. */
export const findReview = async (chat: IChat, documentId: unknown, view: ReturnType<typeof readView>) => {
  const document = findOwnDocument(chat, documentId);
  const about = { chatId: chat._id, documentIds: [document._id] };
  const review = await Analysis.findOne({ ...about, kind: "review", ...view });
  if (!review) throw new ErrorHandler("Review the contract first", 400);
  return { document, about, review };
};

const writeEmail = async (req: Request, res: Response) => {
  const view = readView(req.body);
  const chat = await findOwnChat(req, req.params.id);
  const { document, about, review } = await findReview(chat, req.body.documentId, view);
  const findings = review.result.findings.filter((f: { risk: string }) => f.risk !== "low");
  if (findings.length === 0) throw new ErrorHandler("There is nothing to ask for: every clause is low risk", 400);
  const body = { document_id: document._id, findings, side: view.side, kind: review.result.kind };
  res.json({ success: true, analysis: await analyse("email", { ...about, ...view }, json(body)) });
};

const downloadReport = async (req: Request, res: Response) => {
  const view = readView(req.query);
  const format = req.query.format === "docx" ? "docx" : "pdf";
  const chat = await findOwnChat(req, req.params.id);
  const { document, about, review } = await findReview(chat, req.query.documentId, view);
  const outline = await Analysis.findOne({ ...about, kind: "outline" });
  const email = await Analysis.findOne({ ...about, kind: "email", ...view });
  const law = await Analysis.findOne({ ...about, kind: "law", ...view });
  const { kind, findings, missing, rules } = review.result;
  const response = await openGenai(
    `/contracts/report/${format}`,
    {
      method: "POST",
      ...json({
        title: chat.title,
        file_name: document.name,
        side: view.side,
        kind,
        findings,
        missing,
        rules,
        law: law?.result.kind === kind ? law?.result : null,
        events: outline?.result.events ?? [],
        warnings: outline?.result.warnings ?? [],
        email: email?.result ?? null,
      }),
    },
    "The report could not be written. Please try again.",
  );
  res.attachment(`${path.parse(document.name).name} review.${format}`);
  res.type(CONTENT_TYPES[`.${format}`]).send(Buffer.from(await response.arrayBuffer()));
};

interface Row {
  chat_id: string;
  document_id: string;
  file_name: string;
}

/** Rows from the SQL database, with the title of the contract that each belongs to. */
const withTitles = async (req: Request, answer: Promise<Row[]>) => {
  // Both databases are asked at the same time.
  const [rows, chats] = await Promise.all([
    answer,
    Chat.find({ userId: req.user._id, isDeleted: false }).select("title").lean(),
  ]);
  const titles = new Map(chats.map((chat) => [String(chat._id), chat.title]));
  // Also leaves out anything that isn't the user's, should the two databases ever disagree.
  return rows.flatMap(({ chat_id, document_id, file_name, ...rest }) => {
    const title = titles.get(chat_id);
    return title === undefined ? [] : [{ chatId: chat_id, title, documentId: document_id, name: file_name, ...rest }];
  });
};

/** The dates of all of the user's contracts. Of two versions, only the last one counts. */
export const deadlinesOf = async (req: Request) => {
  const query = new URLSearchParams({ user_id: String(req.user._id) });
  const failure = "The deadlines could not be loaded. Please try again.";
  const answer = callGenai(`/records/deadlines?${query}`, {}, failure);
  return withTitles(req, answer.then(({ contracts }) => contracts));
};

const getDeadlines = async (req: Request, res: Response) => {
  res.json({ success: true, contracts: await deadlinesOf(req) });
};

/** The clauses that contain some words, best match first. No AI is involved. */
export const clausesWith = async (req: Request, words: unknown) => {
  if (typeof words !== "string" || !words.trim() || words.length > 200) {
    throw new ErrorHandler("Search for at most 200 characters", 400);
  }
  const query = new URLSearchParams({ user_id: String(req.user._id), words });
  const failure = "The search could not be completed. Please try again.";
  const answer = callGenai(`/records/clauses?${query}`, {}, failure);
  return withTitles(req, answer.then(({ clauses }) => clauses));
};

const findClauses = async (req: Request, res: Response) => {
  res.json({ success: true, clauses: await clausesWith(req, req.query.words) });
};

const MAX_SEARCHED = 40;

const searchContracts = async (req: Request, res: Response) => {
  const { question } = req.body ?? {};
  if (typeof question !== "string" || !question.trim() || question.length > 500) {
    throw new ErrorHandler("Ask a question of at most 500 characters", 400);
  }
  const chats = await Chat.find({ userId: req.user._id, isDeleted: false }).sort({ lastMessageAt: -1 });
  const all = chats.flatMap((chat) => chat.documents.map((document) => ({ chat, document })));
  const searched = all.slice(0, MAX_SEARCHED);
  if (searched.length === 0) throw new ErrorHandler("Add a contract first", 400);

  const body = { question, document_ids: searched.map(({ document }) => document._id) };
  const { result, metrics } = await callGenai(
    "/contracts/across",
    { method: "POST", ...json(body) },
    "The search could not be completed. Please try again.",
  );
  await recordMetric("search", metrics);
  const rows = searched.map(({ chat, document }, i) => ({
    ...result.rows[i],
    chatId: chat._id,
    title: chat.title,
    documentId: document._id,
    name: document.name,
  }));
  res.json({ success: true, rows, skipped: all.length - searched.length });
};

/** For the browser extension. Nothing is stored except the time and cost. */
const reviewTerms = async (req: Request, res: Response) => {
  const { text, language = "en" } = req.body ?? {};
  if (typeof text !== "string" || text.length < 200) throw new ErrorHandler("There is too little text to review", 400);
  if (text.length > 400_000) throw new ErrorHandler("This page is too long to review", 400);
  if (language !== "en" && language !== "hi") throw new ErrorHandler("Choose English or Hindi", 400);
  const { result, metrics } = await callGenai(
    "/contracts/terms",
    { method: "POST", ...json({ text, language }) },
    "The terms could not be checked. Please try again.",
  );
  await recordMetric("terms", metrics);
  res.json({ success: true, result });
};

export {
  DEFAULT_KIND,
  outlineDocument,
  reviewDocument,
  explainDocument,
  checkDocumentLaw,
  compareDocuments,
  writeEmail,
  downloadReport,
  getReviewJob,
  getDeadlines,
  findClauses,
  searchContracts,
  reviewTerms,
};
