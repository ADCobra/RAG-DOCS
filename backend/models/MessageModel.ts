import mongoose, { Document, Schema } from 'mongoose';

export interface IMessage extends Document {
  chatId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  content: string;
  role: 'user' | 'assistant';
  metadata?: {
    sources?: {
      number: number;
      document_id: string;
      file_name: string;
      page?: number;
      snippet: string;
    }[];
    steps?: { kind: string; detail: unknown }[];
    verdict?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const messageSchema = new Schema<IMessage>(
  {
    chatId: {
      type: Schema.Types.ObjectId,
      ref: 'Chat',
      required: [true, 'Chat ID is required'],
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      trim: true,
      maxlength: [20000, 'Message content cannot exceed 20000 characters'],
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: [true, 'Role is required'],
      default: 'user',
    },
    metadata: {
      sources: [
        {
          _id: false,
          number: Number,
          document_id: String,
          file_name: String,
          page: Number,
          snippet: String,
        },
      ],
      steps: [{ _id: false, kind: String, detail: Schema.Types.Mixed }],
      verdict: String,
    },
  },
  {
    timestamps: true,
  }
);

// Index for faster queries
messageSchema.index({ chatId: 1, createdAt: -1 });

const Message = mongoose.model<IMessage>('Message', messageSchema);

export default Message;
