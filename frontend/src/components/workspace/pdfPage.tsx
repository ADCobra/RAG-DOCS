"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";
import Loader from "../loader";
import { escapeHtml, highlightPieces, Mark } from "@/lib/highlight";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

function PdfPage({
  file,
  page,
  marks,
  width,
  onPageCount,
}: {
  file: Blob;
  page: number;
  marks: Mark[];
  width: number;
  onPageCount: (count: number) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [text, setText] = useState<{ page: number; pieces: string[] }>();

  const html = useMemo(
    () => (text?.page === page ? highlightPieces(text.pieces, marks) : null),
    [text, page, marks],
  );
  const renderText = useCallback(
    ({ str, itemIndex }: { str: string; itemIndex: number }) =>
      html?.[itemIndex] ?? escapeHtml(str),
    [html],
  );

  return (
    <div ref={frame}>
      <Document
        file={file}
        loading={<Loader label="Opening the document" />}
        error={
          <p className="p-6 text-sm text-high">This PDF could not be displayed.</p>
        }
        onLoadSuccess={({ numPages }) => onPageCount(numPages)}
      >
        <Page
          pageNumber={page}
          width={width}
          loading={<Loader label="Opening the page" />}
          className="shadow-[0_1px_2px_rgb(23_33_43/0.15),0_8px_24px_rgb(23_33_43/0.08)]"
          customTextRenderer={renderText}
          onGetTextSuccess={({ items }) =>
            setText({
              page,
              pieces: items.map((item) => ("str" in item ? item.str : "")),
            })
          }
          onRenderTextLayerSuccess={() =>
            frame.current
              ?.querySelector("mark.active")
              ?.scrollIntoView({ block: "center", behavior: "smooth" })
          }
        />
      </Document>
    </div>
  );
}

export default PdfPage;
