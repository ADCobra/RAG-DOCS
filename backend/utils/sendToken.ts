import type { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { IUser } from "../models/userModel";
import { guestHours } from "./guests";

// The frontend forwards /api to this server, so the cookie is first-party.
export const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
});

const DAY = 24 * 60 * 60;

const sendToken = (res: Response, user: IUser, statusCode: number) => {
  const token = jwt.sign({ _id: user._id.toString() }, process.env.JWT_SECRET as string, {
    expiresIn: Number(process.env.JWT_EXPIRES_IN || 7) * DAY,
  });

  res
    .status(statusCode)
    .cookie("token", token, {
      ...cookieOptions(),
      maxAge: Number(process.env.COOKIE_EXPIRES_IN || 7) * DAY * 1000,
    })
    .json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        provider: user.provider,
        // Shown to guests, so they know how long their contracts are kept.
        ...(user.provider === "guest" && { keptHours: guestHours() }),
      },
    });
};

export default sendToken;
