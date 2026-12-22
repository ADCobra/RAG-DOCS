import mongoose, { Document, Schema } from "mongoose";

export interface IAnalysis extends Document {
  chatId: mongoose.Types.ObjectId;
  kind: "review" | "compare";
  /** One document for a review; the old then the new version for a comparison. */
  documentIds: mongoose.Types.ObjectId[];
  side: "customer" | "supplier";
  result: unknown;
}

// `result` is written and read as a whole; its shape is defined in genai/app/review.py and compare.py.
const analysisSchema = new Schema<IAnalysis>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, index: true },
    kind: { type: String, enum: ["review", "compare"], required: true },
    documentIds: { type: [Schema.Types.ObjectId], required: true },
    side: { type: String, enum: ["customer", "supplier"], required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true },
);

export default mongoose.model<IAnalysis>("Analysis", analysisSchema);
