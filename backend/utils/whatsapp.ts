import { createHmac, timingSafeEqual } from "crypto";

/** The few requests to WhatsApp's Cloud API that the bot needs. */

const NEEDED = ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"];

export const whatsappIsOn = () => NEEDED.every((name) => process.env[name]);

const root = () => process.env.WHATSAPP_API_URL || "https://graph.facebook.com/v27.0";
const authorization = () => ({ Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` });

const call = async (url: string, init: RequestInit = {}) => {
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, ...authorization() },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`WhatsApp answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
};

const equal = (a: string, b: string) => {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Whether Meta sent this, going by the signature over the exact bytes of the request. */
export const isSigned = (body: Buffer, signature: unknown) => {
  if (typeof signature !== "string") return false;
  const expected = createHmac("sha256", process.env.WHATSAPP_APP_SECRET!).update(body).digest("hex");
  return equal(signature, `sha256=${expected}`);
};

export const isVerifyToken = (token: unknown) =>
  typeof token === "string" && equal(token, process.env.WHATSAPP_VERIFY_TOKEN!);

/** Stands for a phone number in the database, and can't be turned back into it without the secret. */
export const hashOf = (phone: string) => createHmac("sha256", process.env.JWT_SECRET!).update(phone).digest("hex");

const send = (to: string, message: object) =>
  call(`${root()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...message }),
  });

/** WhatsApp allows 4096 characters in one message. */
export const sendText = (to: string, body: string) =>
  send(to, { type: "text", text: { preview_url: false, body: body.length > 4096 ? `${body.slice(0, 4095)}…` : body } });

/** A question with at most three buttons, whose titles can have 20 characters. */
export const sendButtons = (to: string, text: string, buttons: { id: string; title: string }[]) =>
  send(to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: text.slice(0, 1024) },
      action: {
        buttons: buttons.map(({ id, title }) => ({ type: "reply", reply: { id, title: title.slice(0, 20) } })),
      },
    },
  });

export const sendVoiceNote = async (to: string, sound: Buffer) => {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "audio/ogg");
  form.append("file", new Blob([new Uint8Array(sound)], { type: "audio/ogg; codecs=opus" }), "note.ogg");
  const uploaded = await call(`${root()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/media`, { method: "POST", body: form });
  const { id } = (await uploaded.json()) as { id: string };
  await send(to, { type: "audio", audio: { id, voice: true } });
};

export class TooLarge extends Error {}

/** The file behind a media id. */
export const fetchMedia = async (id: string, largest: number): Promise<Buffer> => {
  const about = await call(`${root()}/${encodeURIComponent(id)}`);
  const { url, file_size } = (await about.json()) as { url: string; file_size?: number };
  if (Number(file_size) > largest) throw new TooLarge();
  const content = Buffer.from(await (await call(url)).arrayBuffer());
  if (content.length > largest) throw new TooLarge();
  return content;
};
