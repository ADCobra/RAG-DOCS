import { Language, Side } from "@/store/types/chatTypes";

/** Which document is being looked at, for whom, and in which language. */
export interface View {
  documentId: string;
  side: Side;
  language: Language;
}
