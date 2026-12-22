"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import axios from "@/store/axios";
import { addAnalysis, reviewStarted } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { chat, Side } from "@/store/types/chatTypes";
import AskPanel from "./askPanel";
import ComparePanel from "./comparePanel";
import DocumentViewer from "./documentViewer";
import ReviewPanel from "./reviewPanel";
import SideToggle from "./sideToggle";
import { OpenQuote, RunAnalysis, Target } from "./types";

const TABS = ["Document", "Review", "Compare", "Ask"] as const;
type Tab = (typeof TABS)[number];

const NO_FINDINGS: never[] = [];

/** One open contract: the document on the left, what we know about it on the right. */
function Workspace({ chat }: { chat: chat }) {
  const dispatch = useDispatch<AppDispatch>();
  const { analyses, startReview } = useSelector((s: RootState) => s.chat);
  const [tab, setTab] = useState<Tab>("Review");
  // On small screens the document is a tab of its own and hides the others.
  const [showDocument, setShowDocument] = useState(false);
  const [side, setSide] = useState<Side>("customer");
  const [running, setRunning] = useState<"review" | "compare" | null>(
    startReview ? "review" : null,
  );
  const autoStarted = useRef(false);
  const [target, setTarget] = useState<Target>({
    documentId: chat.documents[0]._id,
    page: 1,
  });

  const open: OpenQuote = (next) => {
    setTarget(next);
    setShowDocument(true);
  };

  const request: RunAnalysis = useCallback(
    async (kind, documentIds) => {
      const [first, second] = documentIds;
      const body =
        kind === "review"
          ? { documentId: first, side }
          : { oldDocumentId: first, newDocumentId: second, side };
      try {
        const { data } = await axios.post(`/chat/${chat._id}/${kind}`, body);
        dispatch(addAnalysis(data.analysis));
      } catch (error) {
        toast.error(
          (isAxiosError(error) && error.response?.data?.message) ||
            "That did not work. Please try again.",
        );
      }
      setRunning(null);
    },
    [chat._id, side, dispatch],
  );
  const run: RunAnalysis = (kind, documentIds) => {
    setRunning(kind);
    request(kind, documentIds);
  };

  useEffect(() => {
    if (!startReview || autoStarted.current) return;
    autoStarted.current = true; // React runs effects twice in development.
    dispatch(reviewStarted());
    request("review", [chat.documents[0]._id]);
  }, [startReview, dispatch, request, chat.documents]);

  const review = useMemo(() => {
    const found = analyses.find(
      (a) =>
        a.kind === "review" &&
        a.side === side &&
        a.documentIds[0] === target.documentId,
    );
    return found?.kind === "review" ? found.result : undefined;
  }, [analyses, side, target.documentId]);

  const document = chat.documents.find((d) => d._id === target.documentId)!;
  const panel = (name: Tab) => (tab === name ? "" : "hidden");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <nav
        aria-label="Views"
        className="flex h-12 shrink-0 items-stretch border-b px-2 lg:hidden"
      >
        {TABS.map((name) => {
          const active = name === "Document" ? showDocument : !showDocument && tab === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setShowDocument(name === "Document");
                if (name !== "Document") setTab(name);
              }}
              className={`flex-1 border-b-2 text-sm ${active ? "border-primary font-semibold" : "border-transparent text-muted-foreground"}`}
            >
              {name}
            </button>
          );
        })}
      </nav>

      <div className={`${showDocument ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 lg:flex`}>
        <DocumentViewer
          chatId={chat._id}
          documents={chat.documents}
          target={target}
          findings={review?.findings ?? NO_FINDINGS}
          onTarget={setTarget}
        />
      </div>

      <section
        aria-label="Analysis"
        className={`${showDocument ? "hidden" : "flex"} min-h-0 flex-1 flex-col lg:flex lg:w-[26rem] lg:flex-none lg:border-l xl:w-[30rem]`}
      >
        <div className="hidden h-12 shrink-0 items-stretch border-b px-2 lg:flex">
          {TABS.slice(1).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className={`border-b-2 px-4 text-sm ${tab === name ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {name}
            </button>
          ))}
        </div>

        {tab !== "Ask" && (
          <div className="flex h-14 shrink-0 items-center border-b px-4 sm:px-5">
            <SideToggle side={side} onChange={setSide} disabled={!!running} />
          </div>
        )}
        {/* All three stay mounted, so an answer keeps arriving while another tab is open. */}
        <div className={`${panel("Review")} flex-1 overflow-y-auto p-4 sm:p-5`}>
          <ReviewPanel
            document={document}
            review={review}
            running={running === "review"}
            busy={!!running}
            onRun={run}
            onOpen={open}
          />
        </div>
        <div className={`${panel("Compare")} flex-1 overflow-y-auto p-4 sm:p-5`}>
          <ComparePanel
            documents={chat.documents}
            analyses={analyses}
            side={side}
            running={running === "compare"}
            busy={!!running}
            onRun={run}
            onOpen={open}
          />
        </div>
        <div className={`${panel("Ask")} min-h-0 flex-1`}>
          <AskPanel chat={chat} onOpen={open} />
        </div>
      </section>
    </div>
  );
}

export default Workspace;
