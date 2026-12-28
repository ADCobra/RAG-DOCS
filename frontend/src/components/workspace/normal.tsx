import { normalClauseT, normalT } from "@/store/types/chatTypes";
import PageLink from "./pageLink";
import { Tag } from "./tags";
import { OpenQuote } from "./types";

// Shares of the real contracts.
const RARE = 0.25;
const COMMON = 0.5;

/** How this contract compares with real ones, and clauses that the review above didn't quote. */
function Normal({
  normal,
  documentId,
  onOpen,
}: {
  normal: normalT;
  documentId: string;
  onOpen: OpenQuote;
}) {
  const { contracts, clauses, notice } = normal;
  const share = (c: normalClauseT) => `${Math.round((100 * c.count) / contracts)}%`;
  const found = clauses.filter((c) => c.found);
  const rare = found.filter((c) => c.count < RARE * contracts);
  const overlooked = found.filter((c) => !c.mentioned && !rare.includes(c));
  const absent = clauses.filter((c) => !c.found && c.count > COMMON * contracts).reverse();
  const link = (c: normalClauseT) => (
    <PageLink page={c.page} onClick={() => onOpen({ documentId, page: c.page ?? null, quote: c.quote ?? "" })} />
  );

  return (
    <section className="space-y-5 rounded-lg border-2 bg-paper p-4 sm:p-5">
      <div>
        <h3 className="font-serif text-xl font-medium">Is this normal?</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Compared with {contracts} real business contracts, most of them American. This shows how
          common a clause is, not whether it is fair.
        </p>
      </div>
      {notice && (
        <p>
          <strong>To stop the renewal you need {notice.length} of notice.</strong> Of{" "}
          {notice.contracts} contracts that state a length, {notice.shorter} ask for less,{" "}
          {notice.same} for the same and {notice.longer} for more.
        </p>
      )}
      {rare.length > 0 && (
        <div>
          <h4 className="font-semibold">Unusual clauses in this contract</h4>
          <ul className="mt-2 divide-y-2">
            {rare.map((c) => (
              <li key={c.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
                <span className="grow">
                  {c.label} <span className="text-muted-foreground">(in {share(c)} of contracts)</span>
                </span>
                {!c.mentioned && <Tag tone="medium">Not in the review above</Tag>}
                {link(c)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {overlooked.length > 0 && (
        <div>
          <h4 className="font-semibold">Also worth reading</h4>
          <p className="text-sm text-muted-foreground">The review above doesn&apos;t quote these passages.</p>
          <ul className="mt-2 divide-y-2">
            {overlooked.map((c) => (
              <li key={c.name} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
                {c.label} {link(c)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {absent.length > 0 && (
        <p>
          <strong>Not found here, though most contracts have it:</strong>{" "}
          {absent.map((c) => `${c.label.toLowerCase()} (${share(c)})`).join(", ")}.
        </p>
      )}
      <details className="text-sm text-muted-foreground">
        <summary>All {clauses.length} kinds of clause, and where this comes from</summary>
        <ul className="mt-2 space-y-1">
          {[...clauses].reverse().map((c) => (
            <li key={c.name} className="flex justify-between gap-3">
              <span>
                {c.label}
                {c.found && <strong className="text-foreground"> (in this contract)</strong>}
              </span>
              <span className="tabular-nums">{share(c)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3">
          The percentages are counted from CUAD, a public collection in which lawyers marked the
          clauses. In your contract, a small model that we trained ourselves looks for them. It runs
          on our own server and can miss or mix up clauses.
        </p>
      </details>
    </section>
  );
}

export default Normal;
