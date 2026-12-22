export type Side = "customer" | "supplier";
export type Risk = "high" | "medium" | "low";

export interface documentT {
  _id: string;
  name: string;
}

export interface chat {
  _id: string;
  title: string;
  documents: documentT[];
}

export interface sourceT {
  number: number;
  document_id: string;
  file_name: string;
  page?: number | null;
  snippet: string;
}

export type stepT =
  | { kind: "search"; detail: string[] }
  | { kind: "read"; detail: number }
  | { kind: "check"; detail: null };

export interface messageT {
  _id: string;
  chatId: string;
  role: "user" | "assistant";
  content: string;
  metadata?: {
    sources?: sourceT[];
    steps?: stepT[];
    verdict?: "supported" | "corrected" | "not_found" | "unchecked";
  };
}

export interface findingT {
  label: string;
  risk: Risk;
  title: string;
  quote: string;
  page: number | null;
  why: string;
  suggestion: string;
}

export interface reviewT {
  findings: findingT[];
  missing: string[];
  rejected: number;
}

interface place {
  page: number | null;
  quote: string;
}

export interface changeT {
  id: number;
  kind: "changed" | "added" | "removed";
  old: place | null;
  new: place | null;
  words: { op: "same" | "removed" | "added"; text: string }[];
  // Missing when the AI could not explain this change.
  title?: string;
  effect?: "better" | "worse" | "neutral";
  risk?: Risk;
  why?: string;
}

export interface comparisonT {
  changes: changeT[];
  unchanged: number;
}

interface analysisBase {
  _id: string;
  chatId: string;
  documentIds: string[];
  side: Side;
}

export type analysisT = analysisBase &
  (
    | { kind: "review"; result: reviewT }
    | { kind: "compare"; result: comparisonT }
  );
