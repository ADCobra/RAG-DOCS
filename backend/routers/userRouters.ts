import { Router } from "express";

import {
  registerUser,
  loginUser,
  loginAsGuest,
  loadUser,
  loginWithGoogle,
  registerWithGoogle,
  logoutUser,
} from "../controller/userController";
import { authMiddleware } from "../middlewares/auth";
import { authLimiter } from "../middlewares/rateLimit";

const router = Router();

router.get("/me", authMiddleware, loadUser);
router.put("/logout", authMiddleware, logoutUser);
router.post("/register", authLimiter, registerUser);
router.post("/login", authLimiter, loginUser);
router.post("/guest", authLimiter, loginAsGuest);
router.post("/google/register", authLimiter, registerWithGoogle);
router.post("/google/login", authLimiter, loginWithGoogle);

export default router;
