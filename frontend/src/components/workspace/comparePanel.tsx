"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { analysisT, changeT, documentT, Side } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import Loader from "../loader";
import PageLink from "./pageLink";
import { OpenQuote, RunAnalysis } from "./types";
import WordDiff from "./wordDiff";

const EFFECTS = {
  better: { label: "Better for you", style: "bg-low-soft text-low" },
  worse: { label: "Worse for you", style: "bg-high-soft text-high" },
  neutral: { label: "Neutral", style: "bg-muted text-muted-foreground" },
};
const KINDS = { changed: "Changed", added: "Added", removed: "Removed" };

function Change({
  change,
  versions,
  onOpen,
}: {
  change: changeT;
  versions: [documentT, documentT];
  onOpen: OpenQuote;
}) {
  return (
    <li className="space-y-2 py-4">
      <p className="flex flex-wrap items-center gap-x-2 text-sm">
        {change.effect && (
          <span
            className={`rounded-sm px-1.5 py-0.5 font-semibold ${EFFECTS[change.effect].style}`}
          >
            {EFFECTS[change.effect].label}
          </span>
        )}
        <span className="text-muted-foreground">{KINDS[change.kind]}</span>
      </p>
      {change.title && <h3 className="font-semibold">{change.title}</h3>}
      <WordDiff words={change.words} />
      <p className="text-sm">
        {change.why ?? "This change could not be explained."}
      </p>
      <p className="flex gap-4">
        {([change.old, change.new] as const).map(
          (place, i) =>
            place && (
              <PageLink
                key={i}
                onClick={() =>
                  onOpen({ documentId: versions[i]._id, ...place })
                }
              >
                {i === 0 ? "Old" : "New"} version
                {place.page ? `, page ${place.page}` : ""}
              </PageLink>
            ),
        )}
      </p>
    </li>
  );
}

function ComparePanel({
  documents,
  analyses,
  side,
  running,
  busy,
  onRun,
  onOpen,
}: {
  documents: documentT[];
  analyses: analysisT[];
  side: Side;
  running: boolean;
  busy: boolean;
  onRun: RunAnalysis;
  onOpen: OpenQuote;
}) {
  const [swapped, setSwapped] = useState(false);

  if (documents.length < 2) {
    return (
      <p>
        To compare two versions, start a new contract and choose both files at
        once.
      </p>
    );
  }

  const versions = (
    swapped ? [documents[1], documents[0]] : [documents[0], documents[1]]
  ) as [documentT, documentT];
  const ids = versions.map((d) => d._id);
  const run = () => onRun("compare", ids);
  const found = analyses.find(
    (a) =>
      a.kind === "compare" &&
      a.side === side &&
      a.documentIds.join() === ids.join(),
  );
  const result = found?.kind === "compare" ? found.result : undefined;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Old</dt>
          <dd className="truncate font-semibold">{versions[0].name}</dd>
          <dt className="text-muted-foreground">New</dt>
          <dd className="truncate font-semibold">{versions[1].name}</dd>
        </dl>
        <Button
          variant="outline"
          size="icon"
          aria-label="Swap old and new"
          disabled={busy}
          onClick={() => setSwapped(!swapped)}
        >
          <ArrowLeftRight className="rotate-90" />
        </Button>
      </div>

      {running ? (
        <Loader label="Comparing the versions. This can take a minute." />
      ) : !result ? (
        <Button onClick={run} disabled={busy}>
          Compare versions
        </Button>
      ) : (
        <>
          <p className="text-sm">
            <strong>
              {result.changes.length}{" "}
              {result.changes.length === 1 ? "change" : "changes"}
            </strong>
            {["worse", "better"].map((effect) => {
              const count = result.changes.filter(
                (c) => c.effect === effect,
              ).length;
              return count ? `, ${count} ${effect} for you` : "";
            })}
            . {result.unchanged}{" "}
            {result.unchanged === 1 ? "clause is" : "clauses are"} the same.
          </p>
          {result.changes.length > 0 && (
            <ul className="divide-y border-y">
              {result.changes.map((change) => (
                <Change
                  key={change.id}
                  change={change}
                  versions={versions}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          )}
          <Button variant="outline" size="sm" onClick={run} disabled={busy}>
            Compare again
          </Button>
        </>
      )}
    </div>
  );
}

export default ComparePanel;
