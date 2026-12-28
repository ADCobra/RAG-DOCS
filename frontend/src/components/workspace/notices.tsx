import { TriangleAlert } from "lucide-react";
import { documentT, outlineT } from "@/store/types/chatTypes";
import PageLink from "./pageLink";
import { OpenQuote } from "./types";

/** Things to know before trusting the review: hidden text, orders to the AI, and scanned pages. */
function Notices({
  document,
  warnings,
  onOpen,
}: {
  document: documentT;
  warnings: outlineT["warnings"];
  onOpen: OpenQuote;
}) {
  return (
    <>
      {warnings.length > 0 && (
        <details className="border-b-2 bg-high-soft px-4 py-3 text-sm sm:px-6">
          <summary className="font-semibold text-high">
            <TriangleAlert className="mr-1 inline size-4 align-text-bottom" aria-hidden />
            This document may be trying to mislead an AI review
          </summary>
          <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
            {warnings.map((w, i) => (
              <li key={i}>
                {w.kind === "hidden"
                  ? `Hidden text${w.page ? ` on page ${w.page}` : ""}, left out of the review: `
                  : "Text addressed to an AI: "}
                <q className="break-words">{w.quote}</q>{" "}
                {w.kind === "order" && (
                  <PageLink onClick={() => onOpen({ documentId: document._id, page: w.page, quote: w.quote })}>
                    Show
                  </PageLink>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {document.scannedPages > 0 && (
        <p className="border-b-2 bg-medium-soft px-4 py-2.5 text-sm sm:px-6">
          {document.scannedPages === 1 ? "1 page was" : `${document.scannedPages} pages were`} read
          from a picture, so check names, dates and amounts against it.
        </p>
      )}
    </>
  );
}

export default Notices;
