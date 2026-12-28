import type { Request, Response } from "express";
import Metric from "../models/metricModel";
import Rating from "../models/ratingModel";

const percentile = (input: string, p: number) => ({ $percentile: { input, p: [p], method: "approximate" as const } });

const countBy = (match: object, field: string) => [
  { $match: match },
  { $group: { _id: field, count: { $sum: 1 } } },
];
const asCounts = (groups: { _id: unknown; count: number }[]) =>
  Object.fromEntries(groups.map((group) => [String(group._id), group.count]));

const getStats = async (_req: Request, res: Response) => {
  const [kinds, verdicts, ratings, models, ratedModels] = await Promise.all([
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
    Metric.aggregate(countBy({ kind: "answer" }, "$verdict")),
    Rating.aggregate(countBy({}, "$correct")),
    Metric.aggregate([
      { $match: { writtenBy: { $ne: null } } },
      {
        $group: {
          _id: "$writtenBy",
          count: { $sum: 1 },
          median: percentile("$totalMs", 0.5),
          meanCostUsd: { $avg: "$costUsd" },
          tookOver: { $sum: { $cond: [{ $gt: ["$switches", 0] }, 1, 0] } },
          supported: { $sum: { $cond: [{ $eq: ["$verdict", "supported"] }, 1, 0] } },
          checked: { $sum: { $cond: [{ $in: ["$verdict", ["supported", "corrected"]] }, 1, 0] } },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Rating.aggregate([
      { $match: { writtenBy: { $ne: null } } },
      { $group: { _id: "$writtenBy", rated: { $sum: 1 }, right: { $sum: { $cond: ["$correct", 1, 0] } } } },
    ]),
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
    models: models.map(({ _id: model, median, ...m }) => {
      const { rated = 0, right = 0 } = ratedModels.find((r) => r._id === model) ?? {};
      return { model, medianMs: median[0], ...m, rated, right };
    }),
    verdicts: asCounts(verdicts),
    ratings: { right: asCounts(ratings).true ?? 0, wrong: asCounts(ratings).false ?? 0 },
  });
};

export { getStats };
