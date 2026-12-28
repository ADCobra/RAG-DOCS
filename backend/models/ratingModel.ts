import mongoose, { Document, Schema } from "mongoose";
import { EXPECTED, type Expected, RISKS } from "./feedbackModel";

/**
 * The part of a vote that outlives the contract. It has no link to a user or a
 * contract, and holds the clause itself only when the user agreed to that.
 */
export interface IRating extends Document {
  kind: string;
  side: "customer" | "supplier";
  clause: string;
  risk: (typeof RISKS)[number];
  correct: boolean;
  expected?: Expected;
  /** The wording of the clause, or of each clause in a finding about several. */
  quotes?: string[];
  note?: string;
  /** Whether it became a test. Set by scripts/cases.ts. */
  decision?: "accepted" | "rejected";
  /** The AI model whose finding was judged. */
  writtenBy?: string;
  createdAt: Date;
}

const ratingSchema = new Schema<IRating>(
  {
    kind: { type: String, required: true },
    side: { type: String, enum: ["customer", "supplier"], required: true },
    clause: { type: String, required: true },
    risk: { type: String, enum: RISKS, required: true },
    correct: { type: Boolean, required: true },
    expected: { type: String, enum: EXPECTED },
    quotes: { type: [String], default: undefined },
    note: String,
    writtenBy: String,
    decision: { type: String, enum: ["accepted", "rejected"] },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default mongoose.model<IRating>("Rating", ratingSchema);
