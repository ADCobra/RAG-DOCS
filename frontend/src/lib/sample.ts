import { analysisT, chat, messageT } from "@/store/types/chatTypes";
import data from "@/data/sample.json";

/** A real review of the sample contract, kept so that it can be shown without the AI. */
export interface SavedSample {
  savedOn: string;
  model: string;
  chat: chat;
  analyses: analysisT[];
  messages: messageT[];
}

/**
 * Written by `python -m samples.save`; null until that has been run. It is large,
 * so only pages that run on the server may import this file.
 */
export const savedSample = data as unknown as SavedSample | null;
