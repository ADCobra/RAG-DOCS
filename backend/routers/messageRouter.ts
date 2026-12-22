import { Router } from "express";
import { newQuestionAsked } from "../controller/messageController";
import { authMiddleware } from "../middlewares/auth";
import { askLimiter } from "../middlewares/rateLimit";

const router = Router();

router.use(authMiddleware);

router.post("/ask", askLimiter, newQuestionAsked);

export default router;