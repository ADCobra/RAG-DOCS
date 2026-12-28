import { Target } from "@/store/slices/chatSlice";
import { analysisT } from "@/store/types/chatTypes";

export type OpenQuote = (target: Target) => void;

export type RunAnalysis = (kind: analysisT["kind"], documentIds: string[]) => void;
