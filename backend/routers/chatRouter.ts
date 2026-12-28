import { Router } from "express";
import {
  createChat,
  createSampleChat,
  getAllChats,
  getChatById,
  getDocument,
  getDocumentText,
  deleteChat,
  changeChatName,
  deleteAllChat,
  changeKind,
} from "../controller/chatController";
import {
  checkDocumentLaw,
  compareDocuments,
  downloadReport,
  explainDocument,
  findClauses,
  getDeadlines,
  getReviewJob,
  outlineDocument,
  reviewDocument,
  searchContracts,
  writeEmail,
} from "../controller/analysisController";
import { answerPractice, finishPractice, startPractice } from "../controller/practiceController";
import { removeFeedback, saveFeedback } from "../controller/feedbackController";
import { commentAsOwner, createShare, deleteComment, removeShare } from "../controller/shareController";
import upload from "../config/multer";
import { authMiddleware } from "../middlewares/auth";
import { askLimiter, commentLimiter, feedbackLimiter, outlineLimiter, statsLimiter, uploadLimiter } from "../middlewares/rateLimit";

const router = Router();

router.use(authMiddleware);

router.post("/", uploadLimiter, upload.array("documents"), createChat);
router.post("/sample", uploadLimiter, createSampleChat);
router.get("/", getAllChats);
router.post("/change-name/:id", changeChatName);
router.put("/delete-all", deleteAllChat);
router.get("/deadlines", getDeadlines);
router.get("/clauses", statsLimiter, findClauses);
router.post("/search", askLimiter, searchContracts);
router.get("/:id", getChatById);
router.put("/:id/kind", changeKind);
router.get("/:id/documents/:documentId", getDocument);
router.get("/:id/documents/:documentId/text", getDocumentText);
router.post("/:id/review", askLimiter, reviewDocument);
router.get("/:id/review/:jobId", getReviewJob);
router.post("/:id/compare", askLimiter, compareDocuments);
router.post("/:id/outline", outlineLimiter, outlineDocument);
router.post("/:id/explain", askLimiter, explainDocument);
router.post("/:id/law", askLimiter, checkDocumentLaw);
router.post("/:id/practice", askLimiter, startPractice);
router.post("/:id/practice/:practiceId/message", askLimiter, answerPractice);
router.post("/:id/practice/:practiceId/finish", askLimiter, finishPractice);
router.post("/:id/email", askLimiter, writeEmail);
router.get("/:id/report", statsLimiter, downloadReport);
router.post("/:id/share", createShare);
router.delete("/:id/share", removeShare);
router.post("/:id/comments", commentLimiter, commentAsOwner);
router.delete("/:id/comments/:commentId", deleteComment);
router.put("/:id/feedback", feedbackLimiter, saveFeedback);
router.delete("/:id/feedback/:feedbackId", removeFeedback);
router.delete("/:id", deleteChat);

export default router;
