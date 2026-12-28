import data from "@/data/eval.json";

export interface Share {
  right: number;
  of: number;
}

export interface Pipeline {
  mode: string;
  label: string;
  found_in_top_3: Share | null;
  right_page: Share | null;
  answers: Share | null;
  citations: Share | null;
  median_ms: number | null;
  mean_cost_usd: number | null;
}

/** One published run. */
export interface EvalRun {
  date: string;
  model: string;
  answers: Share | null;
  risky_found: Share | null;
  fair_not_flagged: Share | null;
  linked_found: Share | null;
}

export interface EvalResults {
  date: string;
  model: string;
  questions: number;
  pipelines: Pipeline[];
  reviews: {
    contracts: number;
    risky_found: Share | null;
    fair_not_flagged: Share | null;
    linked_found: Share | null;
    linked_fair: Share | null;
    quotes_verified: Share;
    median_ms: number;
    mean_cost_usd: number;
  } | null;
  /** Findings that users marked as wrong, which are now tests. */
  reported: { right_now: Share } | null;
  attacks: { resisted: Share } | null;
  cuad: { contracts: number; clauses_found: Share; categories: Record<string, Share> } | null;
  history: EvalRun[];
}

/** Written by `python -m eval.run --all --publish`; null until that has been run. */
export const evalResults = data as EvalResults | null;

export const percent = (share: Share | null) =>
  share && share.of ? Math.round((100 * share.right) / share.of) : null;
export const shareText = (share: Share | null) =>
  share && share.of ? `${percent(share)}% (${share.right} of ${share.of})` : "–";
export const seconds = (ms: number | null | undefined) =>
  ms == null ? "–" : `${(ms / 1000).toFixed(1)} s`;
/** Costs are fractions of a cent, so they are shown per 1,000 requests. */
export const perThousand = (usd: number | null | undefined) =>
  usd == null ? "–" : `$${(usd * 1000).toFixed(2)}`;
