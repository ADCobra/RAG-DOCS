import { Router } from "express";
import {
  commentAsVisitor,
  getShared,
  getSharedDocument,
  getSharedDocumentText,
} from "../controller/shareController";
import { commentLimiter, statsLimiter } from "../middlewares/rateLimit";

// Open to anyone who has the link, so there is no login here.
const router = Router();

router.get("/:token", statsLimiter, getShared);
router.get("/:token/document", statsLimiter, getSharedDocument);
router.get("/:token/document/text", statsLimiter, getSharedDocumentText);
router.post("/:token/comments", commentLimiter, commentAsVisitor);

export default router;
