import { Router } from "express";

import {
  registerUser,
  loginUser,
  loginAsGuest,
  loadUser,
  loginWithGoogle,
  registerWithGoogle,
  logoutUser,
  getRules,
  saveRules,
} from "../controller/userController";
import { createKey, listKeys, removeKey } from "../controller/keyController";
import { authMiddleware } from "../middlewares/auth";
import { authLimiter } from "../middlewares/rateLimit";

const router = Router();

router.get("/me", authMiddleware, loadUser);
router.get("/rules", authMiddleware, getRules);
router.put("/rules", authMiddleware, saveRules);
router.get("/keys", authMiddleware, listKeys);
router.post("/keys", authMiddleware, createKey);
router.delete("/keys/:keyId", authMiddleware, removeKey);
router.put("/logout", authMiddleware, logoutUser);
router.post("/register", authLimiter, registerUser);
router.post("/login", authLimiter, loginUser);
router.post("/guest", authLimiter, loginAsGuest);
router.post("/google/register", authLimiter, registerWithGoogle);
router.post("/google/login", authLimiter, loginWithGoogle);

export default router;
