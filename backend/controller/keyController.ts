import type { Request, Response } from "express";
import mongoose from "mongoose";
import AppKey, { hashKey, keyExpiry, newKey } from "../models/appKeyModel";
import ErrorHandler from "../utils/errorHandler";

const MAX_KEYS = 10;

const listKeys = async (req: Request, res: Response) => {
  res.json({ success: true, keys: await AppKey.find({ userId: req.user._id }).sort({ createdAt: -1 }) });
};

const createKey = async (req: Request, res: Response) => {
  const { name } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.length > 60) {
    throw new ErrorHandler("Give the key a name of at most 60 characters", 400);
  }
  if ((await AppKey.countDocuments({ userId: req.user._id })) >= MAX_KEYS) {
    throw new ErrorHandler(`You can have at most ${MAX_KEYS} keys. Remove one first`, 400);
  }
  const secret = newKey();
  const { _id } = await AppKey.create({
    userId: req.user._id,
    name: name.trim(),
    hash: hashKey(secret),
    expiresAt: keyExpiry(),
  });
  // The only time that the key itself leaves the server.
  res.status(201).json({ success: true, key: await AppKey.findById(_id), secret });
};

const removeKey = async (req: Request, res: Response) => {
  const { keyId } = req.params;
  if (!mongoose.isValidObjectId(keyId)) throw new ErrorHandler("Key not found", 404);
  const { deletedCount } = await AppKey.deleteOne({ _id: keyId, userId: req.user._id });
  if (!deletedCount) throw new ErrorHandler("Key not found", 404);
  res.json({ success: true });
};

export { listKeys, createKey, removeKey };
