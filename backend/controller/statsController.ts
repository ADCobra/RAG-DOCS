import type { Request, Response } from "express";
import Metric from "../models/metricModel";

const percentile = (input: string, p: number) => ({ $percentile: { input, p: [p], method: "approximate" as const } });

const getStats = async (_req: Request, res: Response) => {
  const [kinds, verdicts] = await Promise.all([
    Metric.aggregate([
      {
        $group: {
          _id: "$kind",
          count: { $sum: 1 },
          median: percentile("$totalMs", 0.5),
          slow: percentile("$totalMs", 0.95),
          firstWord: percentile("$firstWordMs", 0.5),
          meanCostUsd: { $avg: "$costUsd" },
        },
      },
    ]),
    Metric.aggregate([{ $match: { kind: "answer" } }, { $group: { _id: "$verdict", count: { $sum: 1 } } }]),
  ]);

  res.json({
    success: true,
    requests: kinds.map((k) => ({
      kind: k._id,
      count: k.count,
      medianMs: k.median[0],
      p95Ms: k.slow[0],
      medianFirstWordMs: k.firstWord[0],
      meanCostUsd: k.meanCostUsd,
    })),
    verdicts: Object.fromEntries(verdicts.map((v) => [v._id, v.count])),
  });
};

export { getStats };
