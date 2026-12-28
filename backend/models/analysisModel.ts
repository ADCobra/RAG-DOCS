import mongoose, { Document, Schema } from "mongoose";

export const ANALYSIS_KINDS = ["outline", "review", "explain", "compare", "email", "law"] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

export interface IAnalysis extends Document {
  chatId: mongoose.Types.ObjectId;
  kind: AnalysisKind;
  /** The old then the new version for a comparison; one document for everything else. */
  documentIds: mongoose.Types.ObjectId[];
  /** The side that pays, or the side that is paid. An outline is the same for both. */
  side?: "customer" | "supplier";
  language: "en" | "hi";
  result: any;
  /** The AI model that wrote it. */
  writtenBy?: string;
}

// `result` is written and read as a whole; its shape is defined by the genai service.
const analysisSchema = new Schema<IAnalysis>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, index: true },
    kind: { type: String, enum: ANALYSIS_KINDS, required: true },
    documentIds: { type: [Schema.Types.ObjectId], required: true },
    side: { type: String, enum: ["customer", "supplier"] },
    language: { type: String, enum: ["en", "hi"], default: "en" },
    result: { type: Schema.Types.Mixed, required: true },
    writtenBy: String,
  },
  { timestamps: true },
);

export default mongoose.model<IAnalysis>("Analysis", analysisSchema);
