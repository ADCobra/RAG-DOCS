"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import { useReviewJobs } from "@/lib/useReviewJobs";
import { DEFAULT_KIND, KINDS } from "@/lib/kinds";
import axios from "@/store/axios";
import { addAnalysis, addJob, reviewStarted, Target, updateChat } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { analysisT, chat, ContractKind, documentT, Language, Side } from "@/store/types/chatTypes";
import Segmented from "../ui/segmented";
import AskPanel from "./askPanel";
import ComparePanel from "./comparePanel";
import DatesPanel from "./datesPanel";
import DocumentViewer from "./documentViewer";
import ExplainPanel from "./explainPanel";
import LawPanel from "./lawPanel";
import Notices from "./notices";
import PracticePanel from "./practicePanel";
import ReviewPanel from "./reviewPanel";
import SideToggle from "./sideToggle";
import { OpenQuote, RunAnalysis } from "./types";
import { View } from "./view";

const TABS = ["Document", "Review", "Law", "Explain", "Dates", "Compare", "Practice", "Ask"] as const;
type Tab = (typeof TABS)[number];
const TAB_OPTIONS = TABS.map((name) => ({ value: name, label: name }));

const NO_FINDINGS: never[] = [];
const select =
  "h-9 min-w-0 rounded-md border-2 border-border bg-paper px-2 text-sm font-medium outline-none focus-visible:border-ring disabled:opacity-60";

const ownFile = (chat: chat) => (d: documentT) => `/api/v1/chat/${chat._id}/documents/${d._id}`;

/** One open contract: the document on the left, what we know about it on the right. */
function Workspace({
  chat,
  savedFile,
}: {
  chat: chat;
  /** Given for a saved contract: where its files are. It can be read, but nothing new can be asked. */
  savedFile?: (document: documentT) => string;
}) {
  const saved = !!savedFile;
  const dispatch = useDispatch<AppDispatch>();
  const { analyses, startReview, openAt } = useSelector((s: RootState) => s.chat);
  const [tab, setTab] = useState<Tab>("Review");
  // On small screens the document is a tab of its own and hides the others.
  const [showDocument, setShowDocument] = useState(!!openAt);
  const [chosenSide, setChosenSide] = useState<Side | null>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [running, setRunning] = useState<analysisT["kind"] | null>(startReview ? "review" : null);
  const jobs = useReviewJobs(chat._id);
  const [outlineFailed, setOutlineFailed] = useState(false);
  const started = useRef(false);
  const [target, setTarget] = useState<Target>(openAt ?? { documentId: chat.documents[0]._id, page: 1 });

  // A review started before the kind is known would check the wrong things.
  const detecting = !chat.kind && !outlineFailed;
  const busy = !!running || detecting;
  const kind = chat.kind ?? DEFAULT_KIND;
  const side = chosenSide ?? KINDS[kind].usualSide;
  const documentId = target.documentId;
  const view: View = useMemo(() => ({ documentId, side, language }), [documentId, side, language]);

  const job = jobs.find((j) => j.documentId === documentId && j.side === side && j.language === language);

  const open: OpenQuote = (next) => {
    setTarget(next);
    setShowDocument(true);
  };

  const request = useCallback(
    async (kind: analysisT["kind"], body: object) => {
      try {
        const { data } = await axios.post(`/chat/${chat._id}/${kind}`, body);
        dispatch(data.job ? addJob(data.job) : addAnalysis(data.analysis));
        if (data.chat) dispatch(updateChat(data.chat));
      } catch (error) {
        toast.error(errorMessage(error));
        if (kind === "outline") setOutlineFailed(true);
      }
    },
    [chat._id, dispatch],
  );

  const run: RunAnalysis = async (kind, [first, second]) => {
    setRunning(kind);
    const about = kind === "compare" ? { oldDocumentId: first, newDocumentId: second } : { documentId: first };
    await request(kind, { side, language, ...about });
    setRunning(null);
  };
  const onRun = saved ? undefined : run;

  const outlineAll = useCallback(
    async (documents: documentT[]) => {
      for (const { _id } of documents) await request("outline", { documentId: _id });
    },
    [request],
  );
  const notOutlined = chat.documents.filter(
    (d) => !analyses.some((a) => a.kind === "outline" && a.documentIds[0] === d._id),
  );

  // The first time a contract is opened, find out what it is. The review comes
  // after that, because the kind of contract decides what it checks.
  useEffect(() => {
    if (saved || started.current) return;
    started.current = true; // React runs effects twice in development.
    const [first, ...others] = notOutlined;
    (async () => {
      if (first) await outlineAll([first]);
      if (startReview) {
        dispatch(reviewStarted());
        const side = KINDS[DEFAULT_KIND].usualSide; // the sample is a service agreement
        await request("review", { documentId: chat.documents[0]._id, side, language: "en" });
        setRunning(null);
      }
      await outlineAll(others);
    })();
  }, [saved, notOutlined, outlineAll, startReview, dispatch, request, chat.documents]);

  const changeKind = async (next: ContractKind) => {
    try {
      const { data } = await axios.put(`/chat/${chat._id}/kind`, { kind: next });
      dispatch(updateChat(data.chat));
      setChosenSide(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const { outline, review, law, explanation, email } = useMemo(() => {
    const about = analyses.filter((a) => a.documentIds.length === 1 && a.documentIds[0] === documentId);
    const seen = about.filter((a) => a.side === side && a.language === language);
    const review = seen.find((a) => a.kind === "review")?.result;
    const law = seen.find((a) => a.kind === "law")?.result;
    return {
      outline: about.find((a) => a.kind === "outline")?.result,
      // A review made for another kind of contract checked the wrong things.
      review: review?.kind === kind ? review : undefined,
      law: law?.kind === kind ? law : undefined,
      explanation: seen.find((a) => a.kind === "explain")?.result,
      email: seen.find((a) => a.kind === "email")?.result,
    };
  }, [analyses, documentId, side, language, kind]);

  const document = chat.documents.find((d) => d._id === documentId)!;
  const panel = (name: Tab) => `${tab === name ? "" : "hidden"} relative flex-1 overflow-y-auto p-4 sm:p-6`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <nav aria-label="Views" className="flex shrink-0 border-b-2 p-2 lg:hidden">
        <Segmented
          label="Views"
          className="w-full"
          options={TAB_OPTIONS}
          value={showDocument ? "Document" : tab}
          onChange={(name) => {
            setShowDocument(name === "Document");
            if (name !== "Document") setTab(name);
          }}
        />
      </nav>

      <div className={`${showDocument ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 lg:flex`}>
        <DocumentViewer
          urlOf={savedFile ?? ownFile(chat)}
          documents={chat.documents}
          target={target}
          findings={review?.findings ?? NO_FINDINGS}
          onTarget={setTarget}
        />
      </div>

      <section
        aria-label="Analysis"
        className={`${showDocument ? "hidden" : "flex"} min-h-0 flex-1 flex-col lg:flex lg:w-[27rem] lg:flex-none lg:border-l-2 xl:w-[32rem]`}
      >
        <div className="hidden shrink-0 border-b-2 p-3 lg:flex">
          <Segmented label="Views" className="w-full" options={TAB_OPTIONS.slice(1)} value={tab} onChange={setTab} />
        </div>

        {tab !== "Ask" && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b-2 px-4 py-3 sm:px-6">
            <select
              aria-label="Kind of contract"
              value={kind}
              disabled={busy || saved || jobs.length > 0}
              onChange={(e) => changeKind(e.target.value as ContractKind)}
              className={`${select} min-w-56 flex-1`}
            >
              {Object.entries(KINDS).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Language of the explanations"
              value={language}
              disabled={busy}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className={select}
            >
              <option value="en">English</option>
              <option value="hi" lang="hi">
                हिन्दी
              </option>
            </select>
            <SideToggle side={side} labels={KINDS[kind].sides} onChange={setChosenSide} disabled={busy} />
          </div>
        )}
        <Notices document={document} warnings={outline?.warnings ?? []} onOpen={open} />
        {/* All stay mounted, so an answer keeps arriving while another tab is open. */}
        <div className={panel("Review")}>
          <ReviewPanel
            chatId={chat._id}
            document={document}
            kindLabel={KINDS[kind].label}
            detecting={detecting}
            view={view}
            review={review}
            email={email}
            running={running === "review" || running === "email" ? running : null}
            job={job}
            busy={busy}
            onRun={onRun}
            onOpen={open}
          />
        </div>
        <div className={panel("Law")}>
          <LawPanel
            document={document}
            kindLabel={KINDS[kind].label}
            law={law}
            running={running === "law"}
            busy={busy}
            onRun={onRun}
            onOpen={open}
          />
        </div>
        <div className={panel("Explain")}>
          <ExplainPanel
            document={document}
            explanation={explanation}
            running={running === "explain"}
            busy={busy}
            onRun={onRun}
            onOpen={open}
          />
        </div>
        <div className={panel("Dates")}>
          <DatesPanel
            chat={chat}
            document={document}
            outline={outline}
            failed={outlineFailed}
            saved={saved}
            onRetry={() => {
              setOutlineFailed(false);
              outlineAll(notOutlined);
            }}
            onOpen={open}
          />
        </div>
        <div className={panel("Compare")}>
          <ComparePanel
            documents={chat.documents}
            analyses={analyses}
            side={side}
            language={language}
            running={running === "compare"}
            busy={busy}
            onRun={onRun}
            onOpen={open}
          />
        </div>
        <div className={`${tab === "Practice" ? "" : "hidden"} min-h-0 flex-1`}>
          <PracticePanel
            key={`${documentId}-${side}-${language}`}
            chatId={chat._id}
            labels={KINDS[kind].sides}
            view={view}
            review={review}
            saved={saved}
          />
        </div>
        <div className={`${tab === "Ask" ? "" : "hidden"} min-h-0 flex-1`}>
          <AskPanel chat={chat} saved={saved} onOpen={open} />
        </div>
      </section>
    </div>
  );
}

export default Workspace;
