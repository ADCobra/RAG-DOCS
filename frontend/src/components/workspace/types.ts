import { Risk, Side } from "@/store/types/chatTypes";

/** What the document viewer shows, and the quote to point at. */
export interface Target {
  documentId: string;
  page: number | null;
  quote?: string;
}

export type OpenQuote = (target: Target) => void;

export type RunAnalysis = (
  kind: "review" | "compare",
  documentIds: string[],
) => void;

export const SIDE_LABELS: Record<Side, string> = {
  customer: "Customer",
  supplier: "Supplier",
};

export const RISK_STYLES: Record<Risk, string> = {
  high: "bg-high-soft text-high",
  medium: "bg-medium-soft text-medium",
  low: "bg-low-soft text-low",
};

export const RISK_LABELS: Record<Risk, string> = {
  high: "High risk",
  medium: "Medium risk",
  low: "Low risk",
};
