import mongoose, { Document, Schema } from "mongoose";

const DAYS = 30;

/** Lets anyone with the link read one review and comment on it, until it expires or is removed. */
export interface IShare extends Document {
  token: string;
  chatId: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  side: "customer" | "supplier";
  language: "en" | "hi";
  expiresAt: Date;
}

const shareSchema = new Schema<IShare>({
  token: { type: String, required: true, unique: true },
  chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, unique: true },
  documentId: { type: Schema.Types.ObjectId, required: true },
  side: { type: String, enum: ["customer", "supplier"], required: true },
  language: { type: String, enum: ["en", "hi"], required: true },
  // MongoDB deletes the link itself once this has passed.
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const shareExpiry = () => new Date(Date.now() + DAYS * 24 * 60 * 60 * 1000);

export default mongoose.model<IShare>("Share", shareSchema);
