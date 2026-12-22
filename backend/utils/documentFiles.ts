import mongoose from "mongoose";
import { buffer } from "stream/consumers";
import ErrorHandler from "./errorHandler";

// Originals live in GridFS, next to the rest of the data, so a citation can
// open the page it came from. Each file shares its id with chat.documents.
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "documents" });

type Id = mongoose.Types.ObjectId;
export type UploadedFile = Pick<Express.Multer.File, "originalname" | "mimetype" | "buffer">;

export const saveFile = (id: Id, chatId: Id, file: UploadedFile) =>
  new Promise<void>((resolve, reject) => {
    bucket()
      .openUploadStreamWithId(id, file.originalname, { metadata: { chatId } })
      .on("finish", () => resolve())
      .on("error", reject)
      .end(file.buffer);
  });

export const openFile = async (id: Id) => {
  const [info] = await bucket().find({ _id: id }).toArray();
  return info ? bucket().openDownloadStream(id) : null;
};

export const readFile = async (id: Id) => {
  const file = await openFile(id);
  if (!file) throw new ErrorHandler("Document not found", 404);
  return buffer(file);
};

export const asBlob = (content: Buffer, type?: string) => new Blob([new Uint8Array(content)], { type });

export const deleteFiles = async (chatIds: Id[]) => {
  const files = await bucket().find({ "metadata.chatId": { $in: chatIds } }).toArray();
  await Promise.all(files.map((file) => bucket().delete(file._id)));
};
