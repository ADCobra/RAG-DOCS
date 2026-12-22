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
} from "../controller/chatController";
import { compareDocuments, reviewDocument } from "../controller/analysisController";
import upload from "../config/multer";
import { authMiddleware } from "../middlewares/auth";
import { askLimiter, uploadLimiter } from "../middlewares/rateLimit";

const router = Router();

router.use(authMiddleware);

router.post("/", uploadLimiter, upload.array("documents"), createChat);
router.post("/sample", uploadLimiter, createSampleChat);
router.get("/", getAllChats);
router.post("/change-name/:id", changeChatName);
router.put("/delete-all", deleteAllChat);
router.get("/:id", getChatById);
router.get("/:id/documents/:documentId", getDocument);
router.get("/:id/documents/:documentId/text", getDocumentText);
router.post("/:id/review", askLimiter, reviewDocument);
router.post("/:id/compare", askLimiter, compareDocuments);
router.delete("/:id", deleteChat);

export default router;
