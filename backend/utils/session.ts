import type mongoose from "mongoose";
import jwt from "jsonwebtoken";
import User from "../models/userModel";

const SEEN_EVERY = 5 * 60 * 1000;

/** The user with this id, whose visit is noted. Null when the account is gone or being erased. */
export const visit = async (userId: mongoose.Types.ObjectId | string) => {
  const user = await User.findOne({ _id: userId, erasing: { $ne: true } });
  if (!user || Date.now() - (user.lastSeenAt?.getTime() ?? 0) <= SEEN_EVERY) return user;
  // Checked again while writing, in case the account was marked for erasing just now.
  return User.findOneAndUpdate(
    { _id: user._id, erasing: { $ne: true } },
    { lastSeenAt: new Date() },
    { returnDocument: "after" },
  );
};

/** The user that a login cookie belongs to, or null. */
export const userOfCookie = async (token: string | undefined) => {
  if (!token) return null;
  try {
    const { _id } = jwt.verify(token, process.env.JWT_SECRET as string) as { _id: string };
    return await visit(_id);
  } catch {
    return null;
  }
};
