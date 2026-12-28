import express from "express";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { absolutePath as swaggerFiles } from "swagger-ui-dist";

import userRouters from "./routers/userRouters";
import chatRouter from "./routers/chatRouter";
import messageRouter from "./routers/messageRouter";
import sharedRouter from "./routers/sharedRouter";
import { getStats } from "./controller/statsController";
import { reviewTerms } from "./controller/analysisController";
import { askLimiter, mcpLimiter, statsLimiter, termsLimiter } from "./middlewares/rateLimit";
import errorMiddleware from "./middlewares/error";
import { handleMcp, refuseBatches, spends } from "./controller/mcpController";
import { needsWhatsapp, receiveWhatsapp, verifyWhatsapp } from "./controller/whatsappController";
import { keyMiddleware } from "./middlewares/auth";
import openapi, { docsPage } from "./openapi";

const app = express();

// Rate limits need the visitor's IP, which is behind this many proxies.
if (process.env.TRUST_PROXY_HOPS) app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));

if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
// A page of website terms is longer than the default limit of 100 KB.
app.post("/api/v1/terms", termsLimiter, express.json({ limit: "2mb" }), reviewTerms);
// The signature is over the exact bytes, so they must not be parsed first.
app.post("/api/v1/whatsapp", needsWhatsapp, express.raw({ type: () => true, limit: "1mb" }), receiveWhatsapp);
app.get("/api/v1/whatsapp", needsWhatsapp, verifyWhatsapp);
app.use(express.json());
app.use(cookieParser());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/v1/user", userRouters);
app.use("/api/v1/chat", chatRouter);
app.use("/api/v1/message", messageRouter);
app.use("/api/v1/shared", sharedRouter);
app.get("/api/v1/stats", statsLimiter, getStats);
app.post(
  "/api/v1/mcp",
  keyMiddleware,
  mcpLimiter,
  refuseBatches,
  (req, res, next) => (spends(req.body) ? askLimiter(req, res, next) : next()),
  handleMcp,
);
// This server never starts a message of its own, so there is no stream to open and no session to end.
app.use("/api/v1/mcp", (_req, res) => {
  res.status(405).set("Allow", "POST").json({ success: false, message: "Use POST" });
});

app.get("/api/v1/openapi.json", (_req, res) => {
  res.json(openapi);
});
app.get("/api/v1/docs", (_req, res) => {
  res.type("html").send(docsPage);
});
app.use("/api/v1/docs", express.static(swaggerFiles(), { index: false }));

app.use((_req, res) => {
  res.status(404).json({ success: false, message: "Invalid API Endpoint" });
});

app.use(errorMiddleware);

export default app;
