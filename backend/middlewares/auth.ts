import type { Request, Response, NextFunction } from "express";
import AppKey, { hashKey } from "../models/appKeyModel";
import ErrorHandler from "../utils/errorHandler";
import { userOfCookie, visit } from "../utils/session";

declare global {
  namespace Express {
    interface Request {
      user?: any;
    }
  }
}

const authMiddleware = async (req: Request, _res: Response, next: NextFunction) => {
  req.user = await userOfCookie(req.cookies.token);
  if (!req.user) throw new ErrorHandler("Please log in", 401);
  next();
};

/** For apps such as Claude, which send a key instead of a cookie. */
const keyMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  const [, key] = /^Bearer (fp_[\w-]+)$/.exec(req.headers.authorization ?? "") ?? [];
  // MongoDB can take a minute to delete an expired key, so the date is checked too.
  const found =
    key &&
    (await AppKey.findOneAndUpdate(
      { hash: hashKey(key), expiresAt: { $gt: new Date() } },
      { lastUsedAt: new Date() },
    ));
  req.user = found ? await visit(found.userId) : null;
  if (!req.user) {
    res.set("WWW-Authenticate", "Bearer");
    throw new ErrorHandler("This key is missing, wrong, expired or removed", 401);
  }
  next();
};

export { authMiddleware, keyMiddleware };
