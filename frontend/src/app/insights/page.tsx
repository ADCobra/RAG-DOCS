"use client";

import { useEffect, useState } from "react";
import SiteHeader from "@/components/site/header";
import { evalResults, percent, perThousand, Pipeline, seconds, Share } from "@/lib/evalTypes";
import axios from "@/store/axios";

interface Stats {
  requests: {
    kind: "answer" | "review" | "compare";
    count: number;
    medianMs: number;
    p95Ms: number;
    medianFirstWordMs: number | null;
    meanCostUsd: number;
  }[];
  verdicts: Record<string, number>;
}

const KINDS = { answer: "Answers", review: "Reviews", compare: "Comparisons" };
const VERDICTS: [string, string][] = [
  ["supported", "Supported by the document"],
  ["corrected", "Corrected by the check"],
  ["not_found", "Said it found nothing"],
  ["unchecked", "Check did not run"],
];

const cell = "py-2.5 pr-4 text-left align-top whitespace-nowrap";

const shareText = (share: Share | null) =>
  share ? `${percent(share)}% (${share.right} of ${share.of})` : "–";

/** One measure for every pipeline, so a single hue is enough; the first version is grey as the reference. */
function Bars({ title, pipelines, pick }: { title: string; pipelines: Pipeline[]; pick: (p: Pipeline) => Share | null }) {
  const rows = pipelines.filter((p) => pick(p));
  if (!rows.length) return null;
  return (
    <figure>
      <figcaption className="mb-3 font-semibold">{title}</figcaption>
      <ul className="space-y-2">
        {rows.map((p) => {
          const share = pick(p)!;
          return (
            <li
              key={p.mode}
              title={`${p.label}: ${shareText(share)}`}
              className="grid grid-cols-[9.5rem_1fr_3rem] items-center gap-3 text-sm"
            >
              <span>{p.label}</span>
              <span className="h-4 bg-muted">
                <span
                  className={`block h-full rounded-r-[4px] ${p.mode === "baseline" ? "bg-[#8593a1]" : "bg-primary"}`}
                  style={{ width: `${percent(share)}%` }}
                />
              </span>
              <span className="text-right font-semibold tabular-nums">{percent(share)}%</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

function NotMeasured() {
  return (
    <div className="border-l-4 border-medium bg-medium-soft px-5 py-4">
      <p className="font-semibold">Not measured yet</p>
      <p className="mt-1">
        Nothing is shown until the test has been run against the real AI
        service. The command is <code>python -m eval.run --all --publish</code>.
      </p>
    </div>
  );
}

export default function InsightsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    axios
      .get("/stats")
      .then(({ data }) => setStats(data))
      .catch(() => setFailed(true));
  }, []);

  const answered = stats ? Object.values(stats.verdicts).reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-4xl space-y-14 px-5 py-12">
        <header>
          <h1 className="text-3xl font-bold tracking-tight">Accuracy, speed and cost</h1>
          <p className="mt-3 max-w-prose text-muted-foreground">
            How well this works on test questions with known answers, and how it
            performs for the people using it.
          </p>
        </header>

        <section className="space-y-6">
          <div>
            <h2 className="text-xl font-bold">Answering questions</h2>
            <p className="mt-1 max-w-prose text-muted-foreground">
              50 questions on 5 general documents, 8 of them with no answer in
              the documents. Fixed rules score them, not another AI. The first
              version of this project is the reference.
            </p>
          </div>
          {evalResults ? (
            <>
              <div className="grid gap-10 md:grid-cols-2">
                <Bars title="Correct answers" pipelines={evalResults.pipelines} pick={(p) => p.answers} />
                <Bars title="Right passage in the top 3" pipelines={evalResults.pipelines} pick={(p) => p.found_in_top_3} />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b">
                    <tr>
                      {["Version", "Correct answers", "Correct citations", "Right page", "Median time", "Cost per 1,000"].map((h) => (
                        <th key={h} className={`${cell} font-semibold`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {evalResults.pipelines.map((p) => (
                      <tr key={p.mode}>
                        <th className={`${cell} font-normal`}>{p.label}</th>
                        <td className={cell}>{shareText(p.answers)}</td>
                        <td className={cell}>{shareText(p.citations)}</td>
                        <td className={cell}>{shareText(p.right_page)}</td>
                        <td className={cell}>{seconds(p.median_ms)}</td>
                        <td className={cell}>{perThousand(p.mean_cost_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-muted-foreground">
                Measured on {evalResults.date} with {evalResults.model}.
              </p>
            </>
          ) : (
            <NotMeasured />
          )}
        </section>

        <section className="space-y-6">
          <div>
            <h2 className="text-xl font-bold">Reviewing contracts</h2>
            <p className="mt-1 max-w-prose text-muted-foreground">
              3 contracts written for this test, with 34 clauses labelled in
              advance: 23 risky and 11 fair.
            </p>
          </div>
          {evalResults?.reviews ? (
            <dl className="grid gap-6 sm:grid-cols-3">
              {(
                [
                  ["Risky clauses found", evalResults.reviews.risky_found],
                  ["Fair clauses not rated high risk", evalResults.reviews.fair_not_flagged],
                  ["Quotes found in the document", evalResults.reviews.quotes_verified],
                ] as const
              ).map(([label, share]) => (
                <div key={label} className="flex flex-col-reverse justify-end border-t-2 border-foreground pt-3">
                  <dt className="text-sm text-muted-foreground">
                    {label}
                    {share && ` (${share.right} of ${share.of})`}
                  </dt>
                  <dd className="text-3xl font-bold">{share && share.of ? `${percent(share)}%` : "–"}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <NotMeasured />
          )}
        </section>

        <section className="space-y-6">
          <div>
            <h2 className="text-xl font-bold">Live use of this site</h2>
            <p className="mt-1 max-w-prose text-muted-foreground">
              Every AI request made here, by anyone. Cost is worked out from
              the tokens used and Google&apos;s list price.
            </p>
          </div>
          {failed ? (
            <p>These figures could not be loaded.</p>
          ) : !stats ? (
            <p className="text-muted-foreground">Loading</p>
          ) : stats.requests.length === 0 ? (
            <p>No requests yet. Open the sample contract and figures will appear here.</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b">
                    <tr>
                      {["Request", "Count", "First words", "Median time", "Slowest 5%", "Cost per 1,000"].map((h) => (
                        <th key={h} className={`${cell} font-semibold`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {stats.requests.map((r) => (
                      <tr key={r.kind}>
                        <th className={`${cell} font-normal`}>{KINDS[r.kind]}</th>
                        <td className={cell}>{r.count}</td>
                        <td className={cell}>{seconds(r.medianFirstWordMs)}</td>
                        <td className={cell}>{seconds(r.medianMs)}</td>
                        <td className={cell}>over {seconds(r.p95Ms)}</td>
                        <td className={cell}>{perThousand(r.meanCostUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {answered > 0 && (
                <div>
                  <h3 className="mb-2 font-semibold">What the final check decided</h3>
                  <ul className="space-y-1 text-sm">
                    {VERDICTS.filter(([key]) => stats.verdicts[key]).map(([key, label]) => (
                      <li key={key}>
                        {label}: {stats.verdicts[key]} of {answered}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </>
  );
}
