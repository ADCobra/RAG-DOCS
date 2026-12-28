import mongoose, { Document, Schema } from "mongoose";

export interface IPractice extends Document {
  chatId: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  side: "customer" | "supplier";
  language: "en" | "hi";
  level: "easy" | "normal" | "hard";
  kind: string;
  points: any[];
  /** What the other side wants and how far it would go. The user only sees it in the result. */
  brief?: any;
  messages: { role: "user" | "other"; text: string }[];
  result?: any;
}

// The shape of the points, the brief and the result is defined by genai/app/practice.py.
const practiceSchema = new Schema<IPractice>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, required: true },
    side: { type: String, enum: ["customer", "supplier"], required: true },
    language: { type: String, enum: ["en", "hi"], required: true },
    level: { type: String, enum: ["easy", "normal", "hard"], required: true },
    kind: { type: String, required: true },
    points: { type: Schema.Types.Mixed, required: true },
    // Left out of every query that doesn't ask for it, so it can't be sent to a browser by accident.
    brief: { type: Schema.Types.Mixed, required: true, select: false },
    messages: [{ _id: false, role: { type: String, enum: ["user", "other"] }, text: String }],
    result: Schema.Types.Mixed,
  },
  { timestamps: true },
);

export default mongoose.model<IPractice>("Practice", practiceSchema);
