import type { NextFunction, Request, Response } from "express";
import { recordMetric } from "../models/metricModel";
import { Seen, Talk } from "../models/whatsappModels";
import { asBlob } from "../utils/documentFiles";
import ErrorHandler from "../utils/errorHandler";
import { CONTENT_TYPES } from "../utils/fileTypes";
import callGenai from "../utils/genai";
import {
  fetchMedia,
  hashOf,
  isSigned,
  isVerifyToken,
  sendButtons,
  sendText,
  sendVoiceNote,
  TooLarge,
  whatsappIsOn,
} from "../utils/whatsapp";
import { json } from "./analysisController";
import { prepare } from "./chatController";

/**
 * A WhatsApp bot: send a photo of a contract, get its risks back as text and as
 * a voice note, in Hindi unless you ask for English.
 *
 * WhatsApp wants an answer within seconds and sends a message again without one.
 * So a message is noted down first, answered with 200, and handled after that.
 */

type Language = "en" | "hi";
type Side = "customer" | "supplier";

const LARGEST = 10 * 1024 * 1024;
const FILES_A_DAY = 5;
const MOST_FINDINGS = 5;

/** Extensions by content type. */
const TYPES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(CONTENT_TYPES).map(([extension, type]) => [type.split(";")[0], extension])),
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const SAY = {
  hi: {
    hello:
      "नमस्ते! अपने कॉन्ट्रैक्ट की साफ़ फ़ोटो या PDF भेजिए। मैं बताऊँगा कि उसमें क्या जोखिम है, लिखकर और बोलकर।\n\n" +
      "फ़ाइल AI से पढ़ी जाती है और जाँच के बाद, या एक घंटे में, मिटा दी जाती है। गोपनीय कागज़ न भेजें। यह कानूनी सलाह नहीं है।\n\n" +
      "For English, send: English",
    reading: "मिल गया। पढ़ रहा हूँ, एक मिनट दीजिए।",
    side: "आप इस कॉन्ट्रैक्ट में कौन हैं?",
    checking: "ठीक है। हर शर्त जाँच रहा हूँ।",
    again: "पहले कॉन्ट्रैक्ट की फ़ोटो या PDF भेजिए।",
    limit: `एक दिन में ${FILES_A_DAY} फ़ाइलें जाँची जा सकती हैं। कृपया कल फिर भेजें।`,
    large: "यह फ़ाइल बहुत बड़ी है। 10 MB तक की फ़ाइल भेजिए।",
    type: "यह फ़ाइल मैं नहीं पढ़ सकता। फ़ोटो, PDF या Word फ़ाइल भेजिए।",
    unreadable: "मैं इसे पढ़ नहीं पाया। सीधी, साफ़ और अच्छी रोशनी में फ़ोटो लेकर फिर भेजिए।",
    failed: "कुछ गड़बड़ हो गई। कृपया थोड़ी देर बाद फिर भेजें।",
    none: "कोई बड़ा जोखिम नहीं मिला। फिर भी साइन करने से पहले पूरा पढ़ लें।",
    risks: "मुख्य जोखिम",
    ask: "क्या माँगें",
    page: "पेज",
    advice: "यह AI ने लिखा है और कानूनी सलाह नहीं है।",
    language: "ठीक है, अब मैं हिंदी में जवाब दूँगा।",
  },
  en: {
    hello:
      "Hello! Send a clear photo or a PDF of your contract. I will tell you what is risky in it, in writing and as a voice note.\n\n" +
      "The file is read by an AI and erased after the check, or within an hour. Please don't send confidential papers. This is not legal advice.\n\n" +
      "हिंदी के लिए भेजें: Hindi",
    reading: "Got it. Give me a minute to read it.",
    side: "Which side of this contract are you on?",
    checking: "Thank you. I am checking every clause.",
    again: "Please send a photo or PDF of the contract first.",
    limit: `You can check ${FILES_A_DAY} files a day. Please try again tomorrow.`,
    large: "This file is too large. Please send one of at most 10 MB.",
    type: "I can't read this kind of file. Please send a photo, a PDF or a Word file.",
    unreadable: "I couldn't read this. Please take a straight, sharp photo in good light and send it again.",
    failed: "Something went wrong. Please try again in a little while.",
    none: "I found no big risk. Still, read all of it before you sign.",
    risks: "Main risks",
    ask: "Ask for",
    page: "page",
    advice: "Written by an AI. This is not legal advice.",
    language: "All right, I will answer in English from now on.",
  },
} as const;

/** The buttons for each kind of contract: the side that pays, then the side that is paid. */
const SIDES: Record<string, Record<Language, [string, string]>> = {
  services: { en: ["Customer", "Supplier"], hi: ["ग्राहक", "सेवा देने वाला"] },
  rental: { en: ["Tenant", "Landlord"], hi: ["किराएदार", "मकान मालिक"] },
  employment: { en: ["Employer", "Employee"], hi: ["कंपनी", "कर्मचारी"] },
  nda: { en: ["Receiving secrets", "Sharing secrets"], hi: ["जानकारी लेने वाला", "जानकारी देने वाला"] },
  freelance: { en: ["Client", "Freelancer"], hi: ["क्लाइंट", "फ्रीलांसर"] },
};

const postFile = async (path: string, file: { name: string; content: Buffer }, fields: Record<string, string>) => {
  const form = new FormData();
  form.append("file", asBlob(file.content), file.name);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return callGenai(`/contracts/${path}`, { method: "POST", body: form }, "The contract could not be read");
};

/** The hour after which a talk is forgotten starts with the file. */
const setTalk = (person: string, change: object) => Talk.updateOne({ _id: person }, change, { upsert: true });

const receiveFile = async (from: string, person: string, language: Language, message: any) => {
  const say = SAY[language];
  const media = message[message.type];
  const type = String(media.mime_type).split(";")[0];
  if (!TYPES[type]) return sendText(from, say.type);
  if ((await Seen.countDocuments({ person, isFile: true })) > FILES_A_DAY) return sendText(from, say.limit);

  await sendText(from, say.reading);
  const content = await fetchMedia(media.id, LARGEST);
  const { file } = await prepare({ originalname: `contract${TYPES[type]}`, mimetype: type, buffer: content });
  const readable = { name: file.originalname, content: Buffer.from(file.buffer) };
  const { result, metrics } = await postFile("outline", readable, {});
  await recordMetric("outline", metrics);
  await setTalk(person, { kind: result.kind, file: { ...readable, type: file.mimetype }, updatedAt: new Date() });
  const [customer, supplier] = SIDES[result.kind][language];
  await sendButtons(from, say.side, [
    { id: "side:customer", title: customer },
    { id: "side:supplier", title: supplier },
  ]);
};

const inWords = (findings: any[], language: Language) => {
  const say = SAY[language];
  const worst = findings.filter((f) => f.risk !== "low").slice(0, MOST_FINDINGS);
  if (worst.length === 0) return `${say.none}\n\n_${say.advice}_`;
  const points = worst.map(({ risk, title, page, why, suggestion }) => {
    const place = page ? ` (${say.page} ${page})` : "";
    return `${risk === "high" ? "🔴" : "🟠"} *${title}*${place}\n${why}\n${say.ask}: ${suggestion}`;
  });
  return [`*${say.risks}*`, ...points, `_${say.advice}_`].join("\n\n");
};

const reviewFile = async (from: string, person: string, language: Language, side: Side) => {
  const say = SAY[language];
  // Takes the file out at the same time, so that pressing the button twice doesn't pay for two reviews.
  const talk = await Talk.findOneAndUpdate(
    { _id: person, "file.content": { $exists: true } },
    { $unset: { file: 1 } },
    { returnDocument: "before" },
  );
  if (!talk?.file?.content) return sendText(from, say.again);
  await sendText(from, say.checking);
  const kind = talk.kind!;
  const file = { name: talk.file.name!, content: talk.file.content };
  const { result, metrics } = await postFile("review", file, { side, kind, language });
  await recordMetric("review", metrics);
  await sendText(from, inWords(result.findings, language));

  // The text has arrived by now, so without a voice nothing is lost.
  const body = { findings: result.findings, side, kind, language };
  const spoken = await callGenai("/contracts/spoken", { method: "POST", ...json(body) }, "No voice note");
  await recordMetric("spoken", spoken.metrics);
  if (spoken.result.audio) await sendVoiceNote(from, Buffer.from(spoken.result.audio, "base64"));
};

const handle = async (message: any) => {
  const from: string = message.from;
  const person = hashOf(from);
  let language: Language = (await Talk.findById(person).select("language"))?.language ?? "hi";
  try {
    if (message.type === "image" || message.type === "document") {
      return await receiveFile(from, person, language, message);
    }
    const pressed = message.interactive?.button_reply?.id;
    if (pressed === "side:customer" || pressed === "side:supplier") {
      return await reviewFile(from, person, language, pressed.slice(5));
    }
    const text = String(message.text?.body ?? "").trim().toLowerCase();
    if (["english", "hindi", "हिंदी", "हिन्दी"].includes(text)) {
      language = text === "english" ? "en" : "hi";
      await setTalk(person, { language });
      return await sendText(from, SAY[language].language);
    }
    await sendText(from, SAY[language].hello);
  } catch (error) {
    console.error("A WhatsApp message could not be handled:", error);
    const say = SAY[language];
    const unreadable = error instanceof ErrorHandler && error.statusCode === 422;
    const problem = error instanceof TooLarge ? say.large : unreadable ? say.unreadable : say.failed;
    await sendText(from, problem).catch((again) => console.error("Nor could the reply be sent:", again));
  }
};

/** Notes a message down. False when it was handled before. */
const isNew = async ({ id, from, type }: any) => {
  try {
    await Seen.create({ _id: id, person: hashOf(from), isFile: type === "image" || type === "document" });
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
};

const working = new Set<Promise<unknown>>();
/** For the tests: resolves once every message has been handled. */
export const settled = async () => {
  while (working.size > 0) await Promise.all(working);
};

const receiveWhatsapp = async (req: Request, res: Response) => {
  // With express.raw, the body is the exact bytes that were signed.
  if (!Buffer.isBuffer(req.body) || !isSigned(req.body, req.get("x-hub-signature-256"))) {
    throw new ErrorHandler("This request is not from WhatsApp", 401);
  }
  const body = JSON.parse(req.body.toString());
  const messages = (body.entry ?? [])
    .flatMap((entry: any) => entry.changes ?? [])
    // One Meta app can serve several phone numbers.
    .filter(({ value }: any) => value?.metadata?.phone_number_id === process.env.WHATSAPP_PHONE_NUMBER_ID)
    .flatMap(({ value }: any) => value.messages ?? [])
    // People can hide their number behind a username. The bot can't answer them yet.
    .filter(({ id, from }: any) => typeof id === "string" && typeof from === "string");
  const fresh = [];
  for (const message of messages) if (await isNew(message)) fresh.push(message);
  res.json({ success: true });
  for (const message of fresh) {
    const work = handle(message).catch((error) => console.error("A WhatsApp message failed:", error));
    working.add(work);
    work.finally(() => working.delete(work));
  }
};

/** Meta calls this once, when the webhook's address is entered there. */
const verifyWhatsapp = (req: Request, res: Response) => {
  if (req.query["hub.mode"] !== "subscribe" || !isVerifyToken(req.query["hub.verify_token"])) {
    throw new ErrorHandler("The verify token is wrong", 403);
  }
  res.type("text").send(String(req.query["hub.challenge"]));
};

const needsWhatsapp = (_req: Request, _res: Response, next: NextFunction) => {
  if (!whatsappIsOn()) throw new ErrorHandler("The WhatsApp bot is not set up", 404);
  next();
};

export { needsWhatsapp, receiveWhatsapp, verifyWhatsapp };
