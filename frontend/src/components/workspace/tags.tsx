import { cn } from "@/lib/utils";
import { Risk } from "@/store/types/chatTypes";

const TONES = {
  high: "bg-high-soft text-high",
  medium: "bg-medium-soft text-medium",
  low: "bg-low-soft text-low",
  none: "bg-muted text-muted-foreground",
};
export type Tone = keyof typeof TONES;

export const RISK_LABELS: Record<Risk, string> = {
  high: "High risk",
  medium: "Medium risk",
  low: "Low risk",
};

/** A short verdict in the color that goes with it. */
export function Tag({ tone, className, children }: { tone: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-sm font-semibold", TONES[tone], className)}>
      {children}
    </span>
  );
}

export const RiskTag = ({ risk }: { risk: Risk }) => <Tag tone={risk}>{RISK_LABELS[risk]}</Tag>;
