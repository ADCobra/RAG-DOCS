export type Side = "customer" | "supplier";
export type Risk = "high" | "medium" | "low";
export type Language = "en" | "hi";
export type ContractKind = "services" | "rental" | "employment" | "nda" | "freelance";

export interface documentT {
  _id: string;
  name: string;
  /** Pages read from a scan or photo, which can contain mistakes. */
  scannedPages: number;
}

export interface chat {
  _id: string;
  title: string;
  documents: documentT[];
  kind?: ContractKind;
}

export interface sourceT {
  number: number;
  document_id: string;
  file_name: string;
  page?: number | null;
  snippet: string;
}

export type stepT =
  /** A list in older answers. */
  | { kind: "search" | "words" | "clause"; detail: string | string[] }
  | { kind: "dates"; detail: null }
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

/** A quote and the page it is on. Word and text files have no pages. */
export interface placeT {
  page: number | null;
  quote: string;
}

export interface findingT extends placeT {
  clause: string;
  label: string;
  risk: Risk;
  title: string;
  why: string;
  suggestion: string;
  wording: string;
  /** The other quotes, when the risk only shows by reading several clauses together or has two sentences to show. */
  also?: placeT[];
}

export const placesOf = (f: findingT): placeT[] => [{ page: f.page, quote: f.quote }, ...(f.also ?? [])];

export interface reviewT {
  kind: ContractKind;
  findings: findingT[];
  /** `why` is set when leaving the clause out could hurt this side. */
  missing: { label: string; why: string | null }[];
  rules: ruleT[];
  rejected: number;
  /** False when the second pass, which reads clauses together, failed. Missing in older reviews. */
  read_together?: boolean;
  /** How many personal details of each kind the AI did not get to see. Missing in older reviews. */
  hidden?: Record<string, number>;
  /** Null for homes, jobs and contracts that are not in English. Missing in older reviews. */
  normal?: normalT | null;
}

/** One kind of clause, and how many of the real contracts have it. */
export interface normalClauseT {
  name: string;
  label: string;
  count: number;
  found: boolean;
  /** Set when it was found. `mentioned` says whether the review quotes the same passage. */
  page?: number | null;
  quote?: string;
  mentioned?: boolean;
}

export interface normalT {
  contracts: number;
  /** Rarest first. */
  clauses: normalClauseT[];
  notice: { length: string; contracts: number; shorter: number; same: number; longer: number } | null;
}

export interface lawPointT extends placeT {
  effect: "conflicts" | "limits" | "follows";
  title: string;
  why: string;
  act: string;
  section: string;
  heading: string;
  law_quote: string;
  note: string;
  url: string;
  /** Year and month, when the section only applies from then on. */
  since: string | null;
}

export interface lawT {
  kind: ContractKind;
  points: lawPointT[];
  sections: string[];
  rejected: number;
  checked_on: string;
  foreign_law: (placeT & { law: string }) | null;
}

export interface practicePointT {
  number: number;
  label: string;
  title: string;
  goal: string;
  status: "open" | "moving" | "agreed" | "refused";
  terms: string;
}

/** A practice negotiation, in which the AI plays the other side. */
export interface practiceT {
  _id: string;
  chatId: string;
  documentId: string;
  side: Side;
  language: Language;
  level: "easy" | "normal" | "hard";
  points: practicePointT[];
  messages: { role: "user" | "other"; text: string }[];
  createdAt: string;
  /** Set at the end. */
  result?: {
    score: number;
    for_result: number;
    for_skills: number;
    results: (Omit<practicePointT, "goal"> & { won: "all" | "part" | "nothing"; comment: string; limit: string })[];
    skills: { skill: string; shown: boolean; quote: string; advice: string }[];
    summary: string;
    better_line: string;
  };
}

/** A review that runs in the background. */
export interface jobT {
  id: string;
  chatId: string;
  documentId: string;
  side: Side;
  language: Language;
  state: "waiting" | "running" | "done" | "failed";
  done: number;
  total: number;
  found: number;
}

/** What a wrong finding should have been. "explanation" means that only the reason was wrong. */
export type Expected = "none" | Risk | "explanation";

export interface feedbackT {
  _id: string;
  chatId: string;
  documentId: string;
  side: Side;
  clause: string;
  risk: Risk;
  quote: string;
  correct: boolean;
  expected?: Expected;
  shared: boolean;
}

export interface ruleT extends placeT {
  rule: string;
  result: "broken" | "met" | "unclear" | "not_covered";
  why: string;
}

export interface eventT extends placeT {
  kind: "start" | "renewal" | "end" | "notice" | "payment" | "other";
  title: string;
  date: string;
  /** 0 when it happens once. */
  every_months: number;
  /** How the date was worked out, when the contract doesn't state it. */
  working: string | null;
}

export interface outlineT {
  kind: ContractKind;
  parties: string[];
  summary: string;
  events: eventT[];
  undated: Omit<eventT, "date" | "every_months">[];
  warnings: (placeT & { kind: "hidden" | "order" })[];
}

export interface explanationT {
  clauses: (placeT & { text: string; meaning: string | null })[];
}

export interface emailT {
  subject: string;
  body: string;
}

export interface commentT {
  _id: string;
  chatId: string;
  documentId: string;
  author: string;
  byOwner: boolean;
  quote: string;
  text: string;
  createdAt: string;
}

export interface shareT {
  token: string;
  chatId: string;
  documentId: string;
  side: Side;
  language: Language;
  expiresAt: string;
}

/** Also the heading that it comes under, such as "7. Liability". Missing in older comparisons. */
type versionPlace = placeT & { section?: string | null };

export interface changeT {
  id: number;
  kind: "changed" | "added" | "removed" | "moved";
  old: versionPlace | null;
  new: versionPlace | null;
  words: { op: "same" | "removed" | "added"; text: string }[];
  /** How many clauses moved together. */
  clauses?: number;
  /** Set on a changed clause that is also in another place. */
  moved?: boolean;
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
  side?: Side;
  language: Language;
}

export type analysisT = analysisBase &
  (
    | { kind: "review"; result: reviewT }
    | { kind: "compare"; result: comparisonT }
    | { kind: "outline"; result: outlineT }
    | { kind: "explain"; result: explanationT }
    | { kind: "email"; result: emailT }
    | { kind: "law"; result: lawT }
  );
