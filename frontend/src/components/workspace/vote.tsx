"use client";

import { useState } from "react";
import { Expected, feedbackT, findingT, placesOf } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";

const CHOICES: { value: Expected; label: string; said: string }[] = [
  { value: "none", label: "Not a risk", said: "this is not a risk" },
  { value: "low", label: "Low risk", said: "this should be low risk" },
  { value: "medium", label: "Medium risk", said: "this should be medium risk" },
  { value: "high", label: "High risk", said: "this should be high risk" },
  { value: "explanation", label: "Right risk, wrong reason", said: "the reason is wrong" },
];

export type VoteBody =
  | { correct: true }
  | { correct: false; expected: Expected; note: string; shared: boolean; quotes?: string[] };

const quiet =
  "rounded-full border-2 px-3 py-1 font-medium transition-colors hover:border-foreground aria-pressed:border-foreground aria-pressed:bg-primary";

/** Asks what a wrong finding should have been, and whether its clause may become a test. */
function Correction({
  finding,
  onSend,
  onCancel,
}: {
  finding: findingT;
  onSend: (vote: VoteBody) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [expected, setExpected] = useState<Expected | null>(null);
  const [note, setNote] = useState("");
  const [shared, setShared] = useState(false);
  const [quotes, setQuotes] = useState(() => placesOf(finding).map(({ quote }) => quote.replace(/\s+/g, " ")));
  const [sending, setSending] = useState(false);
  // Fixed rules can check a risk level but not a reason, so only levels become tests.
  const testable = expected !== null && expected !== "explanation";

  const send = async () => {
    if (!expected) return;
    setSending(true);
    const share = shared && testable;
    await onSend({ correct: false, expected, note, shared: share, ...(share && { quotes }) });
    setSending(false);
  };

  return (
    <form
      className="space-y-3 rounded-md bg-muted p-4"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <fieldset>
        <legend className="mb-2 font-semibold">What should it have said?</legend>
        <div className="flex flex-wrap gap-2">
          {CHOICES.filter((c) => c.value !== finding.risk).map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={expected === c.value}
              onClick={() => setExpected(c.value)}
              className={`${quiet} bg-paper`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block space-y-1">
        <span className="font-semibold">Why? (optional)</span>
        <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      {testable && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={shared}
            onChange={(e) => setShared(e.target.checked)}
            className="mt-1 size-4 accent-foreground"
          />
          <span>
            Share {quotes.length > 1 ? "these clauses" : "this clause"} so that later versions can be
            tested on {quotes.length > 1 ? "them" : "it"}. Your name and file are not kept with{" "}
            {quotes.length > 1 ? "them" : "it"}.
          </span>
        </label>
      )}
      {testable && shared && (
        <div className="space-y-2">
          {quotes.map((quote, i) => (
            <Textarea
              key={i}
              rows={3}
              required
              maxLength={2000}
              value={quote}
              aria-label={quotes.length > 1 ? `Clause ${i + 1} to share` : "Clause to share"}
              onChange={(e) => setQuotes(quotes.map((q, n) => (n === i ? e.target.value : q)))}
              className="font-serif md:text-base"
            />
          ))}
          <p className="text-muted-foreground">
            Take out any names or amounts that should stay private. You can undo this until the
            contract is deleted, but not afterwards.
          </p>
        </div>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!expected || sending}>
          Send
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** One question under each finding. The answers are counted, and shared mistakes can become tests. */
function Vote({
  finding,
  feedback,
  onVote,
  onUndo,
}: {
  finding: findingT;
  feedback?: feedbackT;
  /** Resolves to whether the vote was saved. */
  onVote: (vote: VoteBody) => Promise<boolean>;
  onUndo: (id: string) => void;
}) {
  const [correcting, setCorrecting] = useState(false);
  const about = <span className="sr-only"> ({finding.title})</span>;

  if (feedback) {
    const said = CHOICES.find((c) => c.value === feedback.expected)?.said;
    return (
      <p className="text-sm text-muted-foreground">
        You said {feedback.correct ? "this was right" : said}.
        {feedback.shared && " It may become a test."}{" "}
        <button
          type="button"
          onClick={() => onUndo(feedback._id)}
          className="font-semibold text-link underline underline-offset-4"
        >
          Undo{about}
        </button>
      </p>
    );
  }
  if (correcting) {
    return (
      <div className="text-sm">
        <Correction
          finding={finding}
          onSend={async (vote) => (await onVote(vote)) && setCorrecting(false)}
          onCancel={() => setCorrecting(false)}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="mr-1 text-muted-foreground">Was this right?</span>
      <button type="button" className={quiet} onClick={() => onVote({ correct: true })}>
        Yes{about}
      </button>
      <button type="button" className={quiet} onClick={() => setCorrecting(true)}>
        No{about}
      </button>
    </div>
  );
}

export default Vote;
