import mongoose, { Schema } from "mongoose";

// Speed and cost of each AI request, for the dashboard. It deliberately has no
// link to a user, chat or question, so it can outlive them.
const metricSchema = new Schema(
  {
    kind: { type: String, enum: ["answer", "review", "compare"], required: true },
    totalMs: { type: Number, required: true },
    firstWordMs: Number,
    costUsd: { type: Number, required: true },
    verdict: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
metricSchema.index({ kind: 1 });

const Metric = mongoose.model("Metric", metricSchema);

export const recordMetric = async (kind: "answer" | "review" | "compare", metrics: any, verdict?: string) => {
  try {
    await Metric.create({
      kind,
      totalMs: metrics.total_ms,
      firstWordMs: metrics.first_word_ms ?? undefined,
      costUsd: metrics.cost_usd,
      verdict,
    });
  } catch (error) {
    console.error("Could not record a metric:", error); // never worth failing the request for
  }
};

export default Metric;
