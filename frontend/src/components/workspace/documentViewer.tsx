"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { documentT, findingT, placesOf } from "@/store/types/chatTypes";
import { highlightPieces, Mark } from "@/lib/highlight";
import { Button } from "../ui/button";
import Loader from "../loader";
import { Target } from "@/store/slices/chatSlice";

// pdf.js needs browser APIs, so it can't render on the server.
const PdfPage = dynamic(() => import("./pdfPage"), {
  ssr: false,
  loading: () => <Loader label="Opening the document" />,
});

const MAX_WIDTH = 820;
const STRENGTH = { low: 0, medium: 1, high: 2 };
const isPdf = (name: string) => name.toLowerCase().endsWith(".pdf");

/** Word and text files have no fixed pages, so their text is shown as one sheet. */
function TextSheet({ text, marks }: { text: string; marks: Mark[] }) {
  const sheet = useRef<HTMLDivElement>(null);
  const [html] = highlightPieces([text], marks);
  useEffect(() => {
    sheet.current
      ?.querySelector("mark.active")
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [html]);
  return (
    <div
      ref={sheet}
      className="mx-auto max-w-[820px] rounded-sm bg-paper p-6 font-serif text-lg leading-relaxed whitespace-pre-wrap sm:p-10"
      // highlightPieces escapes the document's own text.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function OpenDocument({
  url,
  document: doc,
  target,
  findings,
  onPage,
}: {
  url: string;
  document: documentT;
  target: Target;
  findings: findingT[];
  onPage: (page: number) => void;
}) {
  const [content, setContent] = useState<Blob | string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [width, setWidth] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const page = target.page ?? 1;

  useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      const response = await fetch(isPdf(doc.name) ? url : `${url}/text`, { signal: request.signal });
      if (!response.ok) throw new Error(response.statusText);
      setContent(isPdf(doc.name) ? await response.blob() : (await response.json()).text);
    };
    load().catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [url, doc.name]);

  useEffect(() => {
    if (!body.current) return;
    const observer = new ResizeObserver(([entry]) =>
      // Hidden panels measure 0; keep the last real width.
      setWidth((old) => Math.floor(entry.contentRect.width) || old),
    );
    observer.observe(body.current);
    return () => observer.disconnect();
  }, []);

  const marks = useMemo(() => {
    const found: Mark[] = findings
      .toSorted((a, b) => STRENGTH[a.risk] - STRENGTH[b.risk]) // the later mark wins where two overlap
      .flatMap((f) =>
        placesOf(f)
          .filter((place) => place.page === null || place.page === page)
          .map((place) => ({ quote: place.quote, className: f.risk })),
      );
    if (target.quote) found.push({ quote: target.quote, className: "active" });
    return found;
  }, [findings, page, target.quote]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-desk">
      <div className="flex-1 overflow-y-auto p-3 pb-24 sm:p-6 sm:pb-24">
        <div ref={body} className="mx-auto" style={{ maxWidth: MAX_WIDTH }}>
          {failed ? (
            <p className="text-sm text-high">The document could not be loaded.</p>
          ) : content === null || !width ? (
            <Loader label="Opening the document" />
          ) : typeof content === "string" ? (
            <TextSheet text={content} marks={marks} />
          ) : (
            <PdfPage
              file={content}
              page={page}
              marks={marks}
              width={width}
              onPageCount={setPageCount}
            />
          )}
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-4 mx-auto flex w-fit items-center gap-1 rounded-lg border-2 border-foreground bg-background p-1 text-sm font-medium">
        {pageCount > 0 && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => onPage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="tabular-nums">
              Page {page} of {pageCount}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next page"
              disabled={page >= pageCount}
              onClick={() => onPage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </>
        )}
        <Button asChild variant="ghost" size="icon-sm">
          <a href={url} download={doc.name} aria-label={`Download ${doc.name}`}>
            <Download />
          </a>
        </Button>
      </div>
    </div>
  );
}

function DocumentViewer({
  urlOf,
  documents,
  target,
  findings,
  onTarget,
}: {
  /** The address of a document's file. */
  urlOf: (document: documentT) => string;
  documents: documentT[];
  target: Target;
  findings: findingT[];
  onTarget: (target: Target) => void;
}) {
  const current = documents.find((d) => d._id === target.documentId)!;
  return (
    <section
      aria-label="Document"
      className="flex h-full min-w-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 gap-2 overflow-x-auto border-b-2 p-3">
        {documents.map((d) => (
          <button
            key={d._id}
            type="button"
            aria-pressed={d === current}
            onClick={() => onTarget({ documentId: d._id, page: 1 })}
            className="h-10 max-w-72 truncate rounded-full border-2 border-transparent px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-border aria-pressed:bg-paper aria-pressed:text-foreground"
          >
            {d.name}
          </button>
        ))}
      </div>
      <OpenDocument
        key={current._id}
        url={urlOf(current)}
        document={current}
        target={target}
        findings={findings}
        onPage={(page) => onTarget({ documentId: current._id, page })}
      />
    </section>
  );
}

export default DocumentViewer;
