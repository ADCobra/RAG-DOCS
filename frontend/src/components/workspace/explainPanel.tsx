import { documentT, explanationT } from "@/store/types/chatTypes";
import Loader from "../loader";
import { Button } from "../ui/button";
import PageLink from "./pageLink";
import { OpenQuote, RunAnalysis } from "./types";

function ExplainPanel({
  document,
  explanation,
  running,
  busy,
  onRun,
  onOpen,
}: {
  document: documentT;
  explanation?: explanationT;
  running: boolean;
  busy: boolean;
  onRun?: RunAnalysis;
  onOpen: OpenQuote;
}) {
  if (running) return <Loader label="Explaining every clause. This can take a minute." />;
  if (!explanation) {
    return (
      <div className="space-y-5">
        <h2 className="display text-3xl">In plain words</h2>
        <p>
          Read every clause of <strong className="break-words">{document.name}</strong> in everyday
          words. Choose English or Hindi above.
        </p>
        <Button onClick={() => onRun?.("explain", [document._id])} disabled={busy}>
          Explain every clause
        </Button>
      </div>
    );
  }
  return (
    <ul className="divide-y-2">
      {explanation.clauses.map((clause, i) => (
        <li key={i} className="space-y-2 py-5 first:pt-0">
          <p>{clause.meaning ?? "This clause could not be explained."}</p>
          <p className="line-clamp-2 font-serif text-muted-foreground">{clause.text}</p>
          <PageLink
            page={clause.page}
            onClick={() => onOpen({ documentId: document._id, page: clause.page, quote: clause.quote })}
          />
        </li>
      ))}
    </ul>
  );
}

export default ExplainPanel;
