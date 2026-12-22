import express from "express";
import morgan from "morgan";
import cookieParser from "cookie-parser";

import userRouters from "./routers/userRouters";
import chatRouter from "./routers/chatRouter";
import messageRouter from "./routers/messageRouter";
import { getStats } from "./controller/statsController";
import { statsLimiter } from "./middlewares/rateLimit";
import errorMiddleware from "./middlewares/error";

const app = express();

// Rate limits need the visitor's IP, which is behind this many proxies.
if (process.env.TRUST_PROXY_HOPS) app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));

if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
app.use(express.json());
app.use(cookieParser());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/v1/user", userRouters);
app.use("/api/v1/chat", chatRouter);
app.use("/api/v1/message", messageRouter);
app.get("/api/v1/stats", statsLimiter, getStats);

app.use((_req, res) => {
  res.status(404).json({ success: false, message: "Invalid API Endpoint" });
});

app.use(errorMiddleware);

export default app;
