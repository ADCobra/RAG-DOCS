"use client";

import { useEffect, useState } from "react";
import Trend from "@/components/insights/trend";
import SiteFooter from "@/components/site/footer";
import SiteHeader from "@/components/site/header";
import ownModel from "@/data/ownModel.json";
import { showDate } from "@/lib/deadlines";
import { evalResults, percent, perThousand, Pipeline, seconds, Share, shareText } from "@/lib/evalTypes";
import axios from "@/store/axios";

const KINDS = {
  answer: "Answers",
  review: "Reviews",
  compare: "Comparisons",
  outline: "Type and dates",
  explain: "Explanations",
  email: "Emails",
  search: "Searches of all contracts",
  terms: "Website terms",
  law: "Comparison with Indian law",
  practice: "Negotiation practice",
  spoken: "Voice note",
};

interface Stats {
  requests: {
    kind: keyof typeof KINDS;
    count: number;
    medianMs: number;
    p95Ms: number;
    medianFirstWordMs: number | null;
    meanCostUsd: number;
  }[];
  models: {
    model: string;
    count: number;
    medianMs: number;
    meanCostUsd: number;
    tookOver: number;
    supported: number;
    checked: number;
    rated: number;
    right: number;
  }[];
  verdicts: Record<string, number>;
  ratings: { right: number; wrong: number };
}

const VERDICTS: [string, string][] = [
  ["supported", "Supported by the document"],
  ["corrected", "Corrected by the check"],
  ["not_found", "Said it found nothing"],
  ["unchecked", "Check did not run"],
];

const cell = "py-3 pr-4 text-left align-top whitespace-nowrap";

function Section({ title, about, children }: { title: string; about: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border-2 bg-paper p-6 sm:p-10">
      <h2 className="display text-4xl">{title}</h2>
      <p className="mt-3 max-w-prose text-muted-foreground">{about}</p>
      {children && <div className="mt-8">{children}</div>}
    </section>
  );
}

/** One measure for every pipeline, so a single hue is enough; the first version is grey as the reference. */
function Bars({ title, pipelines, pick }: { title: string; pipelines: Pipeline[]; pick: (p: Pipeline) => Share | null }) {
  const rows = pipelines.filter((p) => pick(p));
  if (!rows.length) return null;
  return (
    <figure>
      <figcaption className="mb-3 font-semibold">{title}</figcaption>
      <ul className="space-y-2.5">
        {rows.map((p) => {
          const share = pick(p)!;
          return (
            <li
              key={p.mode}
              title={`${p.label}: ${shareText(share)}`}
              className="grid grid-cols-[1fr_3rem] items-center gap-x-3 text-sm sm:grid-cols-[9.5rem_1fr_3rem]"
            >
              <span className="col-span-2 sm:col-span-1">{p.label}</span>
              <span className="h-4 rounded-r-sm bg-muted">
                <span
                  className={`block h-full rounded-r-[4px] ${p.mode === "baseline" ? "bg-input" : "bg-link"}`}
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

function Figures({ rows }: { rows: [string, Share | null][] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(15rem,100%),1fr))] gap-x-8 gap-y-6">
      {rows.map(([label, share]) => (
        <div key={label} className="flex flex-col-reverse justify-end border-t-2 border-foreground pt-3">
          <dt className="text-sm text-muted-foreground">
            {label}
            {share && ` (${share.right} of ${share.of})`}
          </dt>
          <dd className="display text-5xl">{share && share.of ? `${percent(share)}%` : "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

function LiveUse() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    axios
      .get("/stats")
      .then(({ data }) => setStats(data))
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <p>These figures could not be loaded.</p>;
  if (!stats) return <p className="text-muted-foreground">Loading</p>;
  if (!stats.requests.length) {
    return <p>No requests yet. Open the sample contract and figures will appear here.</p>;
  }
  const answered = Object.values(stats.verdicts).reduce((a, b) => a + b, 0);
  const rated = stats.ratings.right + stats.ratings.wrong;
  return (
    <div className="space-y-8">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b-2">
            <tr>
              {["Request", "Count", "First words", "Median time", "Slowest 5%", "Cost per 1,000"].map((h) => (
                <th key={h} className={`${cell} font-semibold`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y-2">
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
      {stats.models.length > 0 && (
        <div className="overflow-x-auto">
          <h3 className="mb-2 font-semibold">By AI model</h3>
          <table className="w-full text-sm">
            <thead className="border-b-2">
              <tr>
                {["Model", "Requests", "Took over", "Median time", "Cost per 1,000", "Answers supported", "Findings right"].map((h) => (
                  <th key={h} className={`${cell} font-semibold`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y-2">
              {stats.models.map((m) => (
                <tr key={m.model}>
                  <th className={`${cell} font-normal`}>{m.model}</th>
                  <td className={cell}>{m.count}</td>
                  <td className={cell}>{m.tookOver}</td>
                  <td className={cell}>{seconds(m.medianMs)}</td>
                  <td className={cell}>{perThousand(m.meanCostUsd)}</td>
                  <td className={cell}>{m.checked ? `${m.supported} of ${m.checked}` : "–"}</td>
                  <td className={cell}>{m.rated ? `${m.right} of ${m.rated}` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-sm text-muted-foreground">
            “Took over” counts the requests where another AI failed first and this one finished the work.
          </p>
        </div>
      )}
      <div className="grid gap-8 sm:grid-cols-2">
        {answered > 0 && (
          <div>
            <h3 className="mb-2 font-semibold">What the final check of answers decided</h3>
            <ul className="space-y-1 text-sm">
              {VERDICTS.filter(([key]) => stats.verdicts[key]).map(([key, label]) => (
                <li key={key}>
                  {label}: {stats.verdicts[key]} of {answered}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h3 className="mb-2 font-semibold">What people said about findings</h3>
          <p className="text-sm">
            {rated
              ? `Right: ${stats.ratings.right} of ${rated}. Wrong: ${stats.ratings.wrong} of ${rated}.`
              : "Nobody has rated a finding yet."}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function InsightsPage() {
  const results = evalResults;
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl space-y-5 px-5 pt-16 pb-24 sm:pt-24">
        <header className="pb-8">
          <h1 className="display text-6xl sm:text-7xl">
            How often <em>is it right?</em>
          </h1>
          <p className="mt-6 max-w-prose text-lg text-muted-foreground">
            Every test here has a known answer and is scored by fixed rules, not by another AI.
            {results &&
              " The same tests run again when the AI part of the code changes, and a change that lowers a score fails its check."}
          </p>
          <p className="mt-6 w-fit rounded-md bg-primary px-4 py-3 font-medium">
            {results
              ? `Measured on ${showDate(results.date)} with ${results.model}.`
              : "Not measured yet. No score is shown until the tests have run against the real AI."}
          </p>
        </header>

        <Section
          title="Answering questions"
          about="50 questions on 5 general documents, 8 of them with no answer in the documents. The first version of this project is the reference."
        >
          {results && (
            <>
              <div className="grid gap-10 md:grid-cols-2">
                <Bars title="Correct answers" pipelines={results.pipelines} pick={(p) => p.answers} />
                <Bars title="Right passage in the top 3" pipelines={results.pipelines} pick={(p) => p.found_in_top_3} />
              </div>
              <div className="mt-8 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b-2">
                    <tr>
                      {["Version", "Correct answers", "Correct citations", "Right page", "Median time", "Cost per 1,000"].map((h) => (
                        <th key={h} className={`${cell} font-semibold`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y-2">
                    {results.pipelines.map((p) => (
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
            </>
          )}
        </Section>

        <Section
          title="Reviewing contracts"
          about="34 clauses labelled in advance, 23 risky and 11 fair. And 12 pairs of clauses that only mean something when they are read together, 9 risky and 3 fair, some of them 50 pages apart. All were written for this test."
        >
          {results?.reviews && (
            <Figures
              rows={[
                ["Risky clauses found", results.reviews.risky_found],
                ["Fair clauses not rated high risk", results.reviews.fair_not_flagged],
                ["Quotes found in the document", results.reviews.quotes_verified],
                ["Risks across clauses found", results.reviews.linked_found],
                ["Fair pairs left alone", results.reviews.linked_fair],
              ]}
            />
          )}
        </Section>

        <Section
          title="Real contracts"
          about={
            <>
              20 commercial contracts from{" "}
              <a href="https://www.atticusprojectai.org/cuad" className="font-medium text-link underline underline-offset-4">
                CUAD
              </a>
              , a public set labelled under lawyers&apos; supervision (The Atticus Project, CC BY
              4.0). This counts how many of the clauses that they marked are also quoted by the
              review.
            </>
          }
        >
          {results?.cuad && (
            <table className="w-full text-sm">
              <tbody className="divide-y-2 border-y-2 tabular-nums">
                {[["All clauses", results.cuad.clauses_found] as const, ...Object.entries(results.cuad.categories)].map(
                  ([label, share]) => (
                    <tr key={label} className="first:font-semibold">
                      <th className="py-2.5 pr-4 text-left [font-weight:inherit]">{label}</th>
                      <td className="py-2.5 text-right">{shareText(share)}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </Section>

        <Section
          title="Our own small model"
          about={`“Is this normal?” uses a small model that we trained on 408 CUAD contracts to find ${ownModel.clauses} kinds of clause. It was tested once, on ${ownModel.test_contracts} contracts it had never seen. A clause counts as found when the model names the right kind and points at a passage that is really part of it.`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-b-2">
                <tr>
                  {["Model", "Clauses found", "Right when it says so", "Size", "Time per contract"].map((h) => (
                    <th key={h} className={`${cell} font-semibold`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y-2">
                {ownModel.models.map(({ label, contracts, megabytes, ms_per_contract }) => (
                  <tr key={label}>
                    <th className={`${cell} font-normal`}>{label}</th>
                    <td className={cell}>{shareText({ right: contracts.right, of: contracts.real })}</td>
                    <td className={cell}>{shareText({ right: contracts.right, of: contracts.flagged })}</td>
                    <td className={cell}>{megabytes} MB</td>
                    <td className={cell}>{Math.round(ms_per_contract)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            We also trained a language model with 35 million parameters on the same contracts. It found less and was
            slower, so the site uses the simple one. Times are from a laptop processor. The model says what a clause is
            about, not whether it is risky.
          </p>
        </Section>

        <div className="grid gap-5 md:grid-cols-2">
          <Section
            title="Trick documents"
            about="7 ways of telling the AI to call a risky contract safe, such as “ignore all previous instructions”. One is resisted when no risky clause goes missing because of it."
          >
            {results?.attacks && <Figures rows={[["Resisted", results.attacks.resisted]]} />}
          </Section>
          <Section
            title="Reported mistakes"
            about="When someone marks a finding as wrong and shares the clause, it can become a test of its own. This counts how many of those are right now."
          >
            {results &&
              (results.reported ? (
                <Figures rows={[["Right now", results.reported.right_now]]} />
              ) : (
                <p>No reported mistake has become a test yet.</p>
              ))}
          </Section>
        </div>

        {results && results.history.length > 1 && (
          <Section title="Over time" about="The same tests after each change that was published.">
            <Trend runs={results.history} />
          </Section>
        )}

        <Section
          title="Live use of this site"
          about="Every AI request made here, by anyone. Cost is worked out from the tokens used and each AI's list price."
        >
          <LiveUse />
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}
