import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const limiter = (windowMs: number, limit: number, message: string) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    // Per account once signed in, otherwise per address.
    keyGenerator: (req: Request) => req.user?._id?.toString() ?? ipKeyGenerator(req.ip ?? ""),
    message: { success: false, message },
    skip: () => process.env.NODE_ENV === "test",
  });

const MINUTE = 60 * 1000;

export const authLimiter = limiter(15 * MINUTE, 100, "Too many attempts. Please try again later.");
// Uploads and questions spend Pinecone and Gemini quota.
export const uploadLimiter = limiter(60 * MINUTE, 20, "Upload limit reached. Please try again later.");
export const askLimiter = limiter(MINUTE, 15, "You're asking too quickly. Please wait a moment.");
// Runs by itself when a contract is opened, so it must not use up the limit above.
export const outlineLimiter = limiter(MINUTE, 20, "You're opening contracts too quickly. Please wait a moment.");
export const commentLimiter = limiter(10 * MINUTE, 30, "Too many comments. Please try again later.");
// A long review has dozens of findings to judge.
export const feedbackLimiter = limiter(10 * MINUTE, 100, "Too many votes. Please try again later.");
// The extension has no login, so its limit is per address.
export const termsLimiter = limiter(60 * MINUTE, 20, "You have checked many pages. Please try again later.");
export const mcpLimiter = limiter(MINUTE, 60, "Too many requests. Please wait a moment.");
export const statsLimiter = limiter(MINUTE, 60, "Too many requests. Please wait a moment.");
