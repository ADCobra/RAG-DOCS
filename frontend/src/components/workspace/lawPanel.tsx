import { documentT, lawPointT, lawT } from "@/store/types/chatTypes";
import Loader from "../loader";
import { Button } from "../ui/button";
import PageLink from "./pageLink";
import { Tag, Tone } from "./tags";
import { OpenQuote, RunAnalysis } from "./types";

const EFFECTS: Record<lawPointT["effect"], { label: string; tone: Tone }> = {
  conflicts: { label: "Conflicts with the law", tone: "high" },
  limits: { label: "Limited by the law", tone: "medium" },
  follows: { label: "Follows the law", tone: "low" },
};

const day = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

/** The clauses that a section of Indian law has something to say about. */
function LawPanel({
  document,
  kindLabel,
  law,
  running,
  busy,
  onRun,
  onOpen,
}: {
  document: documentT;
  kindLabel: string;
  law?: lawT;
  running: boolean;
  busy: boolean;
  onRun?: RunAnalysis;
  onOpen: OpenQuote;
}) {
  if (running) return <Loader label="Comparing every clause with the law. This can take a minute." />;
  if (!law) {
    return (
      <div className="space-y-5">
        <h2 className="display text-3xl">What does Indian law say?</h2>
        <p>
          Compare <strong className="break-words">{document.name}</strong> with the Indian laws that
          matter for a {kindLabel.toLowerCase()}. Each point shows the words of the clause next to
          the words of the law.
        </p>
        <Button onClick={() => onRun?.("law", [document._id])} disabled={busy || !onRun}>
          Compare with Indian law
        </Button>
        <Limits />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <h2 className="display text-3xl">What Indian law says</h2>
      {law.foreign_law && (
        <p className="rounded-lg bg-medium-soft px-4 py-3">
          This contract chooses the law of {law.foreign_law.law}, so Indian law may not decide a
          dispute about it.{" "}
          <PageLink
            page={law.foreign_law.page}
            onClick={() => onOpen({ documentId: document._id, ...law.foreign_law! })}
          />
        </p>
      )}
      {law.points.length === 0 && (
        <p>None of the sections that were checked says anything decisive about these clauses.</p>
      )}
      <ul className="space-y-4">
        {law.points.map((p, i) => (
          <li key={i} className="space-y-3 rounded-lg border-2 bg-paper p-4 sm:p-5">
            <Tag tone={EFFECTS[p.effect].tone}>{EFFECTS[p.effect].label}</Tag>
            <h3 className="font-serif text-xl leading-snug font-medium">{p.title}</h3>
            <p>{p.why}</p>
            <div>
              <blockquote className="line-clamp-3 font-serif leading-snug">{p.quote}</blockquote>
              <PageLink
                page={p.page}
                onClick={() => onOpen({ documentId: document._id, page: p.page, quote: p.quote })}
              />
            </div>
            <figure className="rounded-md bg-muted px-4 py-3">
              <blockquote className="font-serif text-[17px] leading-relaxed whitespace-pre-line">
                “{p.law_quote}”
              </blockquote>
              <figcaption className="mt-2 text-sm">
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-link underline underline-offset-4"
                >
                  {p.act}, section {p.section}
                </a>
                <span className="text-muted-foreground"> ({p.heading})</span>
              </figcaption>
            </figure>
            {p.since && (
              <p className="text-sm font-semibold">
                Not in force yet: it applies from {day(`${p.since}-01`, { month: "long", year: "numeric" })}.
              </p>
            )}
            {p.note && (
              <details className="text-sm">
                <summary className="font-semibold">How this section works</summary>
                <p className="mt-2 text-muted-foreground">{p.note}</p>
              </details>
            )}
          </li>
        ))}
      </ul>
      <details className="text-sm">
        <summary className="text-muted-foreground">
          {law.sections.length} sections were checked
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          {law.sections.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
        <p className="mt-2 text-muted-foreground">
          Their text was copied from India Code, the government&apos;s database, on{" "}
          {day(law.checked_on, { day: "numeric", month: "long", year: "numeric" })}.
          {law.rejected > 0 &&
            ` ${law.rejected} ${law.rejected === 1 ? "point was" : "points were"} left out because a quote could not be found.`}
        </p>
      </details>
      <Limits />
      {onRun && (
        <Button variant="ghost" size="sm" onClick={() => onRun("law", [document._id])} disabled={busy}>
          Compare again
        </Button>
      )}
    </div>
  );
}

const Limits = () => (
  <p className="text-sm text-muted-foreground">
    State laws, such as rent control and shop rules, are not covered. An AI matched the clauses to
    the law, and this is not legal advice.
  </p>
);

export default LawPanel;
