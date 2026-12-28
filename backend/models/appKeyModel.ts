import { createHash, randomBytes } from "crypto";
import mongoose, { Document, Schema } from "mongoose";

const DAYS = 90;

/** Lets another app, such as Claude, read this user's contracts. Only a hash is kept, so it can be shown once. */
export interface IAppKey extends Document {
  userId: mongoose.Types.ObjectId;
  name: string;
  hash: string;
  createdAt: Date;
  lastUsedAt?: Date;
  expiresAt: Date;
}

const appKeySchema = new Schema<IAppKey>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true },
    hash: { type: String, required: true, unique: true, select: false },
    lastUsedAt: Date,
    // MongoDB deletes the key itself once this has passed.
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A fast hash is enough here: a key is 32 random bytes, so nobody can guess it like a password.
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
export const newKey = () => `fp_${randomBytes(32).toString("base64url")}`;
export const keyExpiry = () => new Date(Date.now() + DAYS * 24 * 60 * 60 * 1000);

export default mongoose.model<IAppKey>("AppKey", appKeySchema);
