import type mongoose from "mongoose";
import Chat from "../models/chatModels";
import Message from "../models/MessageModel";
import Analysis from "../models/analysisModel";
import Comment from "../models/commentModel";
import Feedback from "../models/feedbackModel";
import Practice from "../models/practiceModel";
import Share from "../models/shareModel";
import AppKey from "../models/appKeyModel";
import type { IUser } from "../models/userModel";
import callGenai from "./genai";
import { forgetJobs } from "./jobs";
import { deleteFiles } from "./documentFiles";

type Id = mongoose.Types.ObjectId;

const removeRecords = async (chatIds: Id[]) => {
  await forgetJobs(chatIds);
  await deleteFiles(chatIds);
  await Message.deleteMany({ chatId: { $in: chatIds } });
  await Analysis.deleteMany({ chatId: { $in: chatIds } });
  await Share.deleteMany({ chatId: { $in: chatIds } });
  await Comment.deleteMany({ chatId: { $in: chatIds } });
  await Feedback.deleteMany({ chatId: { $in: chatIds } });
  await Practice.deleteMany({ chatId: { $in: chatIds } });
  await Chat.deleteMany({ _id: { $in: chatIds } });
};

// Vectors go first: if that fails the chat is still listed and can be retried.
export const deleteOneChat = async (chatId: Id) => {
  await callGenai(`/documents/delete/${chatId}`, { method: "DELETE" }, "Failed to delete documents");
  await removeRecords([chatId]);
};

export const deleteUserChats = async (userId: Id) => {
  await callGenai(`/documents/user-delete/${userId}`, { method: "DELETE" }, "Failed to delete documents");
  const chats = await Chat.find({ userId }).select("_id");
  await removeRecords(chats.map((chat) => chat._id as Id));
};

/** Removes an account and everything in it. */
export const deleteUser = async (user: mongoose.HydratedDocument<IUser>) => {
  await deleteUserChats(user._id);
  await AppKey.deleteMany({ userId: user._id });
  await user.deleteOne();
};
