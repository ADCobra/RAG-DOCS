import mongoose, { Document, Schema } from "mongoose";

export const RISKS = ["high", "medium", "low"] as const;
/** What a wrong finding should have been. "explanation" means the risk was right but the reason wasn't. */
export const EXPECTED = ["none", "low", "medium", "high", "explanation"] as const;
export type Expected = (typeof EXPECTED)[number];

/** What the owner of a contract said about one finding of its review. Deleted with the contract. */
export interface IFeedback extends Document {
  chatId: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  /** Together these say which finding it is, also after the review is run again. */
  side: "customer" | "supplier";
  clause: string;
  risk: (typeof RISKS)[number];
  quote: string;
  correct: boolean;
  expected?: Expected;
  note?: string;
  /** Whether the clause may be used as a test. */
  shared: boolean;
  ratingId: mongoose.Types.ObjectId;
}

const feedbackSchema = new Schema<IFeedback>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, required: true },
    side: { type: String, enum: ["customer", "supplier"], required: true },
    clause: { type: String, required: true },
    risk: { type: String, enum: RISKS, required: true },
    quote: { type: String, required: true },
    correct: { type: Boolean, required: true },
    expected: { type: String, enum: EXPECTED },
    note: { type: String, maxlength: 500 },
    shared: { type: Boolean, default: false },
    ratingId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

export default mongoose.model<IFeedback>("Feedback", feedbackSchema);
