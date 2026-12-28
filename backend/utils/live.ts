import cookieParser from "cookie-parser";
import type { IncomingMessage, Server } from "http";
import { type WebSocket, WebSocketServer } from "ws";
import type { Job } from "./jobs";
import { userOfCookie } from "./session";

export const LIVE_PATH = "/api/v1/live";
const MAX_SOCKETS = 10; // for each user
const PING_EVERY = 30_000;

const sockets = new Map<string, Set<WebSocket>>();

/** Other websites can open a WebSocket to this one, with the user's cookie. Only our own pages may. */
const fromOurPage = ({ headers }: IncomingMessage) => {
  // The website passes requests on, and says here which address the browser used.
  const host = String(headers["x-forwarded-host"] ?? headers.host);
  return !!headers.origin && URL.canParse(headers.origin) && new URL(headers.origin).host === host;
};

const userOf = (req: IncomingMessage) => {
  cookieParser()(req as any, {} as any, () => {});
  return userOfCookie((req as any).cookies?.token);
};

/** Sends an update to every tab that this user has open. */
export const tell = (userId: string, job: Job) => {
  for (const socket of sockets.get(userId) ?? []) socket.send(JSON.stringify({ type: "job", job }));
};

/** Lets signed-in browsers connect. Updates only go out; nothing that a browser sends is used. */
export const goLive = (server: Server) => {
  const live = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const waiting = new WeakSet<WebSocket>(); // for the answer to a ping

  server.on("upgrade", async (req, socket, head) => {
    const refuse = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.on("error", () => socket.destroy());
    if (req.url?.split("?")[0] !== LIVE_PATH) return refuse("404 Not Found");
    if (!fromOurPage(req)) return refuse("403 Forbidden");
    const user = await userOf(req);
    if (!user) return refuse("401 Unauthorized");

    const id = user._id.toString();
    if ((sockets.get(id)?.size ?? 0) >= MAX_SOCKETS) return refuse("429 Too Many Requests");
    live.handleUpgrade(req, socket, head, (ws) => {
      const mine = sockets.get(id) ?? new Set();
      sockets.set(id, mine.add(ws));
      ws.on("pong", () => waiting.delete(ws));
      ws.on("error", () => ws.terminate());
      ws.on("close", () => {
        mine.delete(ws);
        if (!mine.size) sockets.delete(id);
      });
    });
  });

  // Keeps proxies from closing a quiet connection, and drops browsers that went away.
  setInterval(() => {
    for (const ws of live.clients) {
      if (waiting.has(ws)) ws.terminate();
      waiting.add(ws);
      ws.ping();
    }
  }, PING_EVERY).unref();
};
