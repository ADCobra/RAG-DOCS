import mongoose, { Schema } from "mongoose";
import { ANALYSIS_KINDS } from "./analysisModel";

export const METRIC_KINDS = ["answer", ...ANALYSIS_KINDS, "search", "terms", "practice", "spoken"] as const;
type MetricKind = (typeof METRIC_KINDS)[number];

// Speed and cost of each AI request, for the dashboard. It deliberately has no
// link to a user, chat or question, so it can outlive them.
const metricSchema = new Schema(
  {
    kind: { type: String, enum: METRIC_KINDS, required: true },
    totalMs: { type: Number, required: true },
    firstWordMs: Number,
    costUsd: { type: Number, required: true },
    verdict: String,
    writtenBy: String,
    /** How often a backup AI had to take over during the request. */
    switches: Number,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
metricSchema.index({ kind: 1 });

const Metric = mongoose.model("Metric", metricSchema);

export const recordMetric = async (kind: MetricKind, metrics: any, verdict?: string) => {
  try {
    await Metric.create({
      kind,
      totalMs: metrics.total_ms,
      firstWordMs: metrics.first_word_ms ?? undefined,
      costUsd: metrics.cost_usd,
      verdict,
      writtenBy: metrics.model ?? undefined,
      switches: metrics.switches,
    });
  } catch (error) {
    console.error("Could not record a metric:", error); // never worth failing the request for
  }
};

export default Metric;
