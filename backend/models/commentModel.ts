import mongoose, { Document, Schema } from "mongoose";

export interface IComment extends Document {
  chatId: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  author: string;
  byOwner: boolean;
  /** The clause it is about. A quote still fits after the review is run again; a number wouldn't. */
  quote: string;
  text: string;
}

const commentSchema = new Schema<IComment>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: "Chat", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, required: true },
    author: { type: String, required: true, trim: true, maxlength: 60 },
    byOwner: { type: Boolean, required: true },
    quote: { type: String, required: true, maxlength: 2000 },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default mongoose.model<IComment>("Comment", commentSchema);
