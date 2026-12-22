"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import axios from "@/store/axios";
import { documentT, findingT } from "@/store/types/chatTypes";
import { highlightPieces, Mark } from "@/lib/highlight";
import { Button } from "../ui/button";
import Loader from "../loader";
import { Target } from "./types";

// pdf.js needs browser APIs, so it can't render on the server.
const PdfPage = dynamic(() => import("./pdfPage"), {
  ssr: false,
  loading: () => <Loader label="Opening the document" />,
});

const MAX_WIDTH = 820;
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
      className="mx-auto max-w-[820px] bg-paper p-6 font-contract leading-relaxed whitespace-pre-wrap shadow-sm sm:p-10"
      // highlightPieces escapes the document's own text.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function OpenDocument({
  chatId,
  document: doc,
  target,
  findings,
  onPage,
}: {
  chatId: string;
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
  const url = `/chat/${chatId}/documents/${doc._id}`;

  useEffect(() => {
    const request = new AbortController();
    const load = isPdf(doc.name)
      ? axios.get(url, { responseType: "blob", signal: request.signal })
      : axios.get(`${url}/text`, { signal: request.signal });
    load
      .then(({ data }) => setContent(isPdf(doc.name) ? data : data.text))
      .catch(() => {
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
      .filter((f) => f.page === null || f.page === page)
      .map((f) => ({ quote: f.quote, className: f.risk }));
    // Last, so that it shows on top of the others.
    if (target.quote) found.push({ quote: target.quote, className: "active" });
    return found;
  }, [findings, page, target.quote]);

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b bg-background px-3 text-sm">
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
        <Button asChild variant="ghost" size="icon-sm" className="ml-auto">
          <a
            href={`/api/v1${url}`}
            download={doc.name}
            aria-label={`Download ${doc.name}`}
          >
            <Download />
          </a>
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto bg-desk p-3 sm:p-6">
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
    </>
  );
}

function DocumentViewer({
  chatId,
  documents,
  target,
  findings,
  onTarget,
}: {
  chatId: string;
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
      <div className="flex h-12 shrink-0 items-stretch overflow-x-auto border-b px-2">
        {documents.map((d) => (
          <button
            key={d._id}
            type="button"
            aria-pressed={d === current}
            onClick={() => onTarget({ documentId: d._id, page: 1 })}
            className={`max-w-72 truncate border-b-2 px-3 text-sm ${
              d === current
                ? "border-primary font-semibold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {d.name}
          </button>
        ))}
      </div>
      <OpenDocument
        key={current._id}
        chatId={chatId}
        document={current}
        target={target}
        findings={findings}
        onPage={(page) => onTarget({ documentId: current._id, page })}
      />
    </section>
  );
}

export default DocumentViewer;
