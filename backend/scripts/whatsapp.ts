/**
 * Try the WhatsApp bot without an account at Meta.
 *
 *     npm run whatsapp -- contract.jpg [customer|supplier] [folder]
 *
 * Plays the part of WhatsApp: sends the file to the running backend the way Meta
 * would, prints what the bot answers, and saves its voice note in the folder.
 * The backend must run with the four WHATSAPP_ values below and
 * WHATSAPP_API_URL=http://127.0.0.1:4020
 */
import { createHmac } from "crypto";
import fs from "fs/promises";
import http from "http";
import path from "path";

const [file, side = "customer", folder = "."] = process.argv.slice(2);
const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
};
const type = TYPES[path.extname(file ?? "").toLowerCase()];
if (!type) {
  console.error("Give a .jpg, .png or .pdf file");
  process.exit(1);
}

const backend = process.env.BACKEND_URL ?? "http://localhost:5000";
const secret = process.env.WHATSAPP_APP_SECRET ?? "local-secret";
const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID ?? "local-phone";
const PORT = 4020;

const deliver = async (message: object) => {
  const value = {
    metadata: { phone_number_id: phoneId },
    messages: [{ id: `wamid.${Date.now()}`, from: "910000000000", ...message }],
  };
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value }] }] });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  const response = await fetch(`${backend}/api/v1/whatsapp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": `sha256=${signature}` },
    body,
  });
  if (!response.ok) throw new Error(`The backend answered ${response.status}: ${await response.text()}`);
};

const server = http.createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  const body = Buffer.concat(parts);
  if (req.url === "/the-file") return res.end(JSON.stringify({ url: `http://127.0.0.1:${PORT}/download` }));
  if (req.url === "/download") return res.end(await fs.readFile(file));
  if (req.url?.endsWith("/media")) {
    // The sound sits between its own headers and the closing line of the form.
    const start = body.indexOf("OggS");
    const end = body.lastIndexOf("\r\n--");
    const saved = path.join(folder, "voice-note.ogg");
    await fs.writeFile(saved, body.subarray(start, end));
    console.log(`\n[voice note saved: ${saved}]`);
    return res.end(JSON.stringify({ id: "the-note" }));
  }
  res.end("{}");
  const message = JSON.parse(body.toString());
  if (message.type === "text") console.log(`\nBot: ${message.text.body}`);
  if (message.type === "interactive") {
    const { body: question, action } = message.interactive;
    const titles = action.buttons.map((b: any) => `[${b.reply.title}]`).join(" ");
    console.log(`\nBot: ${question.text} ${titles}\nYou: ${side}`);
    await deliver({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: `side:${side}` } } });
  }
  if (message.type === "audio") {
    console.log("Bot: (voice note)");
    server.close();
  }
});

server.listen(PORT, "127.0.0.1", async () => {
  console.log(`You: (${path.basename(file)})`);
  const media = { id: "the-file", mime_type: type };
  await deliver(type.startsWith("image/") ? { type: "image", image: media } : { type: "document", document: media });
});
