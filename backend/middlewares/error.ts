import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import multer from "multer";
import ErrorHandler from "../utils/errorHandler";
import { MAX_FILES } from "../config/multer";

const describe = (err: any): { status: number; message: string } => {
  if (err instanceof ErrorHandler) return { status: err.statusCode, message: err.message };
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") return { status: 400, message: "Each file can be at most 10 MB" };
    return { status: 400, message: `You can upload at most ${MAX_FILES} files` };
  }
  if (err instanceof mongoose.Error.CastError) return { status: 400, message: "Invalid id" };
  if (err instanceof mongoose.Error.ValidationError) return { status: 400, message: err.message };
  if (err?.type === "entity.too.large") return { status: 413, message: "That is too much text" };
  if (err?.type === "entity.parse.failed") return { status: 400, message: "Invalid JSON" };
  return { status: 500, message: "Internal Server Error" };
};

const errorMiddleware = (err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);

  const { status, message } = describe(err);
  if (status >= 500) console.error(err);
  res.status(status).json({ success: false, message });
};

export default errorMiddleware;
