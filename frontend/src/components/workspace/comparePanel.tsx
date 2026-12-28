"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { analysisT, changeT, documentT, Language, Side } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import Loader from "../loader";
import PageLink from "./pageLink";
import { Tag, Tone } from "./tags";
import { OpenQuote, RunAnalysis } from "./types";
import WordDiff from "./wordDiff";

const EFFECTS: Record<NonNullable<changeT["effect"]>, { label: string; tone: Tone }> = {
  better: { label: "Better for you", tone: "low" },
  worse: { label: "Worse for you", tone: "high" },
  neutral: { label: "Neutral", tone: "none" },
};
const KINDS = { changed: "Changed", added: "Added", removed: "Removed", moved: "Moved, same words" };

const kindOf = ({ kind, moved, clauses = 1 }: changeT) => {
  if (moved) return "Changed and moved";
  return kind === "moved" && clauses > 1 ? `${clauses} clauses moved together, same words` : KINDS[kind];
};

function Change({
  change,
  versions,
  onOpen,
}: {
  change: changeT;
  versions: [documentT, documentT];
  onOpen: OpenQuote;
}) {
  const [from, to] = [change.old?.section, change.new?.section];
  return (
    <li className="space-y-3 rounded-lg border-2 bg-paper p-4 sm:p-5">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
        {change.effect && <Tag tone={EFFECTS[change.effect].tone}>{EFFECTS[change.effect].label}</Tag>}
        <span className="text-muted-foreground">{kindOf(change)}</span>
      </p>
      {change.title && <h3 className="font-serif text-xl leading-snug font-medium">{change.title}</h3>}
      {(change.kind === "moved" || change.moved) && from && to && (
        <p className="text-sm">
          From <strong>{from}</strong> to <strong>{to}</strong>
        </p>
      )}
      <WordDiff words={change.words} />
      <p>{change.why ?? "This change could not be explained."}</p>
      <p className="flex flex-wrap gap-x-5 gap-y-1">
        {([change.old, change.new] as const).map(
          (place, i) =>
            place && (
              <PageLink
                key={i}
                onClick={() => onOpen({ documentId: versions[i]._id, page: place.page, quote: place.quote })}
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
  language,
  running,
  busy,
  onRun,
  onOpen,
}: {
  documents: documentT[];
  analyses: analysisT[];
  side: Side;
  language: Language;
  running: boolean;
  busy: boolean;
  onRun?: RunAnalysis;
  onOpen: OpenQuote;
}) {
  const [swapped, setSwapped] = useState(false);

  if (documents.length < 2) {
    return (
      <div className="space-y-3">
        <h2 className="display text-3xl">Two versions side by side</h2>
        <p>To compare two versions, start a new contract and choose both files at once.</p>
      </div>
    );
  }

  const versions = (
    swapped ? [documents[1], documents[0]] : [documents[0], documents[1]]
  ) as [documentT, documentT];
  const ids = versions.map((d) => d._id);
  const run = () => onRun?.("compare", ids);
  const found = analyses.find(
    (a) =>
      a.kind === "compare" &&
      a.side === side &&
      a.language === language &&
      a.documentIds.join() === ids.join(),
  );
  const result = found?.kind === "compare" ? found.result : undefined;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Old</dt>
          <dd className="truncate font-semibold">{versions[0].name}</dd>
          <dt className="text-muted-foreground">New</dt>
          <dd className="truncate font-semibold">{versions[1].name}</dd>
        </dl>
        {onRun && (
          <Button
            variant="outline"
            size="icon"
            aria-label="Swap old and new"
            disabled={busy}
            onClick={() => setSwapped(!swapped)}
          >
            <ArrowLeftRight className="rotate-90" />
          </Button>
        )}
      </div>

      {running ? (
        <Loader label="Comparing the versions. This can take a minute." />
      ) : !result ? (
        <Button onClick={run} disabled={busy}>
          Compare versions
        </Button>
      ) : (
        <>
          <div>
            <p className="display text-3xl">
              {result.changes.length} {result.changes.length === 1 ? "change" : "changes"}
              {["worse", "better"].map((effect) => {
                const count = result.changes.filter((c) => c.effect === effect).length;
                return count ? `, ${count} ${effect} for you` : "";
              })}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {result.unchanged} {result.unchanged === 1 ? "clause is" : "clauses are"} the same.
            </p>
          </div>
          {result.changes.length > 0 && (
            <ul className="space-y-4">
              {result.changes.map((change) => (
                <Change key={change.id} change={change} versions={versions} onOpen={onOpen} />
              ))}
            </ul>
          )}
          {onRun && (
            <Button variant="outline" size="sm" onClick={run} disabled={busy}>
              Compare again
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export default ComparePanel;
