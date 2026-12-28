"use client";

import { useState } from "react";
import { showDate } from "@/lib/deadlines";
import { EvalRun, percent, Share } from "@/lib/evalTypes";

const [WIDTH, HEIGHT] = [280, 130];
const EDGE = { top: 12, right: 14, bottom: 8, left: 34 };

type Score = "answers" | "risky_found" | "fair_not_flagged" | "linked_found";
const SCORES: [Score, string][] = [
  ["answers", "Correct answers"],
  ["risky_found", "Risky clauses found"],
  ["fair_not_flagged", "Fair clauses not rated high risk"],
  ["linked_found", "Risks across clauses found"],
];

const text = (share: Share | null) => (share && share.of ? `${percent(share)}%` : "–");

/** One score over all published runs. Every chart uses 0 to 100%, so that they can be compared. */
function Line({ label, runs, score }: { label: string; runs: EvalRun[]; score: Score }) {
  const [shown, setShown] = useState(runs.length - 1);
  const x = (i: number) =>
    EDGE.left + (runs.length > 1 ? (i / (runs.length - 1)) * (WIDTH - EDGE.left - EDGE.right) : 0);
  const y = (value: number) => EDGE.top + (1 - value / 100) * (HEIGHT - EDGE.top - EDGE.bottom);
  const points = runs.flatMap((run, i) => {
    const value = percent(run[score]);
    return value === null ? [] : [{ i, value }];
  });
  if (!points.length) return null;
  const step = (WIDTH - EDGE.left - EDGE.right) / Math.max(1, runs.length - 1);
  return (
    <figure>
      <figcaption>
        <span className="font-semibold">{label}</span>
        <span className="block text-sm text-muted-foreground">
          <strong className="text-foreground">{text(runs[shown][score])}</strong> on {showDate(runs[shown].date)}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${label}: ${points.map((p) => `${p.value}%`).join(", ")}`}
        className="mt-2 w-full"
        onPointerLeave={() => setShown(runs.length - 1)}
      >
        {[0, 50, 100].map((value) => (
          <g key={value}>
            <line x1={EDGE.left} x2={WIDTH} y1={y(value)} y2={y(value)} className="stroke-border" />
            <text x={EDGE.left - 6} y={y(value) + 3.5} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {value}%
            </text>
          </g>
        ))}
        <line x1={x(shown)} x2={x(shown)} y1={EDGE.top} y2={HEIGHT - EDGE.bottom} className="stroke-input" />
        <polyline
          points={points.map((p) => `${x(p.i)},${y(p.value)}`).join(" ")}
          fill="none"
          strokeWidth="2"
          strokeLinejoin="round"
          className="stroke-link"
        />
        {points.map((p) => (
          <circle
            key={p.i}
            cx={x(p.i)}
            cy={y(p.value)}
            r={p.i === shown ? 5 : 4}
            strokeWidth="2"
            className="fill-link stroke-paper"
          />
        ))}
        {runs.map((_, i) => (
          <rect
            key={i}
            x={x(i) - step / 2}
            y="0"
            width={step}
            height={HEIGHT}
            fill="transparent"
            onPointerEnter={() => setShown(i)}
          />
        ))}
      </svg>
    </figure>
  );
}

function Trend({ runs }: { runs: EvalRun[] }) {
  return (
    <>
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
        {SCORES.map(([score, label]) => (
          <Line key={score} label={label} runs={runs} score={score} />
        ))}
      </div>
      <details className="mt-6 text-sm">
        <summary className="font-semibold">Show as a table</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full tabular-nums">
            <thead className="border-b-2 text-left">
              <tr>
                {["Date", "Model", ...SCORES.map(([, label]) => label)].map((h) => (
                  <th key={h} className="py-2 pr-4 align-bottom font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y-2">
              {runs.map((run, i) => (
                <tr key={i}>
                  <td className="py-2 pr-4 whitespace-nowrap">{showDate(run.date)}</td>
                  <td className="py-2 pr-4">{run.model}</td>
                  {SCORES.map(([score]) => (
                    <td key={score} className="py-2 pr-4">
                      {text(run[score])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export default Trend;
