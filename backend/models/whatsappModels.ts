import mongoose, { Schema } from "mongoose";

const HOUR = 60 * 60;

// Both forget everything by themselves. MongoDB removes old records about once a minute.
// `person` is a keyed hash of the phone number, never the number itself.

/** Messages that were already handled, because WhatsApp can deliver one twice. */
const seenSchema = new Schema({
  _id: String,
  person: { type: String, required: true },
  /** Files count against the daily limit. */
  isFile: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now, expires: 24 * HOUR },
});
seenSchema.index({ person: 1, isFile: 1 });

/** Where a conversation stands. The file is only here until it has been reviewed. */
const talkSchema = new Schema({
  _id: String,
  language: { type: String, enum: ["en", "hi"], default: "hi" },
  file: { name: String, type: { type: String }, content: Buffer },
  kind: String,
  updatedAt: { type: Date, default: Date.now, expires: HOUR },
});

export const Seen = mongoose.model("WhatsappSeen", seenSchema);
export const Talk = mongoose.model("WhatsappTalk", talkSchema);
