import { documentT, reviewT, Risk } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import Loader from "../loader";
import PageLink from "./pageLink";
import { OpenQuote, RISK_LABELS, RISK_STYLES, RunAnalysis } from "./types";

const RISKS: Risk[] = ["high", "medium", "low"];

function ReviewPanel({
  document,
  review,
  running,
  busy,
  onRun,
  onOpen,
}: {
  document: documentT;
  review?: reviewT;
  running: boolean;
  busy: boolean;
  onRun: RunAnalysis;
  onOpen: OpenQuote;
}) {
  const run = () => onRun("review", [document._id]);

  if (running) {
    return <Loader label="Reading every clause. This can take a minute." />;
  }
  if (!review) {
    return (
      <div className="space-y-4">
        <p>
          Check <strong className="break-words">{document.name}</strong> against
          12 kinds of clause, from renewal to liability, and see which ones work
          against you.
        </p>
        <Button onClick={run} disabled={busy}>
          Review this contract
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-bold break-words">{document.name}</h2>
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {RISKS.map((risk) => (
            <li
              key={risk}
              className={`rounded-sm px-2 py-0.5 font-semibold ${RISK_STYLES[risk]}`}
            >
              {review.findings.filter((f) => f.risk === risk).length}{" "}
              {risk}
            </li>
          ))}
        </ul>
      </div>

      <ul className="divide-y border-y">
        {review.findings.map((f, i) => (
          <li key={i} className="space-y-2 py-4">
            <p className="flex flex-wrap items-center gap-x-2 text-sm">
              <span
                className={`rounded-sm px-1.5 py-0.5 font-semibold ${RISK_STYLES[f.risk]}`}
              >
                {RISK_LABELS[f.risk]}
              </span>
              <span className="text-muted-foreground">{f.label}</span>
            </p>
            <h3 className="font-semibold">{f.title}</h3>
            <p className="text-sm">{f.why}</p>
            {f.suggestion && (
              <p className="text-sm">
                <strong>Ask for:</strong> {f.suggestion}
              </p>
            )}
            <PageLink
              onClick={() =>
                onOpen({
                  documentId: document._id,
                  page: f.page,
                  quote: f.quote,
                })
              }
            >
              {f.page ? `Show on page ${f.page}` : "Show in the document"}
            </PageLink>
          </li>
        ))}
      </ul>

      {review.missing.length > 0 && (
        <div>
          <h3 className="font-semibold">Not found in this contract</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Ask whether these were left out on purpose:{" "}
            {review.missing.join(", ")}.
          </p>
        </div>
      )}
      {review.rejected > 0 && (
        <p className="text-sm text-muted-foreground">
          {review.rejected === 1
            ? "1 finding was left out because its quote isn't"
            : `${review.rejected} findings were left out because their quotes aren't`}{" "}
          in the document.
        </p>
      )}
      <Button variant="outline" size="sm" onClick={run} disabled={busy}>
        Review again
      </Button>
    </div>
  );
}

export default ReviewPanel;
