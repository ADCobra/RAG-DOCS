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
export const statsLimiter = limiter(MINUTE, 60, "Too many requests. Please wait a moment.");
