import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import ErrorHandler from "../utils/errorHandler";
import User from "../models/userModel";
import sendToken, { cookieOptions } from "../utils/sendToken";
import getGoogleClient from "../config/googleClient";
import { deleteUser } from "../utils/deleteChats";

/** Reads required string fields. Rejecting objects also blocks MongoDB operator injection. */
const readStrings = (body: any, ...names: string[]) =>
  names.map((name) => {
    const value = body?.[name];
    if (typeof value !== "string" || !value.trim()) throw new ErrorHandler(`${name} is required`, 400);
    return value;
  });

const registerUser = async (req: Request, res: Response) => {
  const [name, email, password] = readStrings(req.body, "name", "email", "password");
  if (password.length < 8) throw new ErrorHandler("Password must be at least 8 characters", 400);
  if (await User.exists({ email })) throw new ErrorHandler("User already exists", 400);

  sendToken(res, await User.create({ name, email, password }), 201);
};

const loginUser = async (req: Request, res: Response) => {
  const [email, password] = readStrings(req.body, "email", "password");
  const user = await User.findOne({ email }).select("+password");

  if (user?.provider === "google") throw new ErrorHandler("Please login using Google", 400);
  if (!user?.password || !(await user.comparePassword(password))) {
    throw new ErrorHandler("Invalid email or password", 401);
  }

  sendToken(res, user, 200);
};

// Every guest gets a private throwaway account, so guests never see each
// other's documents. It has no password: only this browser's cookie opens it.
const loginAsGuest = async (_req: Request, res: Response) => {
  const user = await User.create({
    name: "Guest",
    email: `guest-${randomUUID()}@guest.invalid`,
    provider: "guest",
  });
  sendToken(res, user, 201);
};

const loadUser = async (req: Request, res: Response) => {
  sendToken(res, req.user, 200);
};

const readGoogleProfile = async (req: Request) => {
  const [idToken] = readStrings(req.body, "token");
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new ErrorHandler("Google sign-in is not configured", 503);

  const ticket = await getGoogleClient()
    .verifyIdToken({ idToken, audience })
    .catch(() => null);
  const profile = ticket?.getPayload();
  if (!profile?.email || !profile.email_verified) throw new ErrorHandler("Invalid Google token", 400);
  return { email: profile.email, name: profile.name || profile.email };
};

const loginWithGoogle = async (req: Request, res: Response) => {
  const { email } = await readGoogleProfile(req);
  const user = await User.findOne({ email });

  if (!user) throw new ErrorHandler("User not registered", 404);
  if (user.provider !== "google") throw new ErrorHandler("Please login using email and password", 400);

  sendToken(res, user, 200);
};

const registerWithGoogle = async (req: Request, res: Response) => {
  const { email, name } = await readGoogleProfile(req);
  if (await User.exists({ email })) throw new ErrorHandler("User already registered", 400);

  sendToken(res, await User.create({ name, email, provider: "google" }), 201);
};

const logoutUser = async (req: Request, res: Response) => {
  // Nobody can sign back in to a guest account, so its data goes with it.
  if (req.user.provider === "guest") await deleteUser(req.user);
  // Browsers only clear a cookie when these options match the ones that set it.
  res.clearCookie("token", cookieOptions());
  res.json({ success: true, message: "Logged out successfully" });
};

const MAX_RULES = 20;

const getRules = async (req: Request, res: Response) => {
  res.json({ success: true, rules: req.user.rules });
};

const saveRules = async (req: Request, res: Response) => {
  const { rules } = req.body ?? {};
  const valid = (rule: unknown) => typeof rule === "string" && rule.trim() && rule.length <= 300;
  if (!Array.isArray(rules) || rules.length > MAX_RULES || !rules.every(valid)) {
    throw new ErrorHandler(`Write up to ${MAX_RULES} rules of at most 300 characters each`, 400);
  }
  req.user.rules = rules.map((rule: string) => rule.trim());
  await req.user.save();
  res.json({ success: true, rules: req.user.rules });
};

export { getRules, saveRules, registerUser, loginUser, loginAsGuest, loadUser, loginWithGoogle, registerWithGoogle, logoutUser };
