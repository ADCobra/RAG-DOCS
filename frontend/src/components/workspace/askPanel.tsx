"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, Loader2, Send } from "lucide-react";
import { askStream } from "@/lib/askStream";
import { citationNumber, citedSentence, linkCitations } from "@/lib/citations";
import { addMessages } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { chat, messageT, sourceT, stepT } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { OpenQuote } from "./types";

const VERDICTS = {
  supported: "Checked against the document",
  corrected: "Corrected after checking the document",
  not_found: null,
  unchecked: "Could not be checked, so verify it yourself",
};

const LOOKUPS = { search: "Searched for", words: "Looked for the exact words", clause: "Read clause" };

const describe = (step: stepT) => {
  if (step.kind === "dates") return "Looked at the dates in the contract";
  if (step.kind === "search" || step.kind === "words" || step.kind === "clause") {
    const about = [step.detail].flat().map((q) => (step.kind === "clause" ? q : `“${q}”`)).join(", ");
    return `${LOOKUPS[step.kind]} ${about}`;
  }
  if (step.kind === "read")
    return `Read ${step.detail} ${step.detail === 1 ? "passage" : "passages"}`;
  return "Checked the answer against them";
};

const place = (s: sourceT) => `${s.file_name}${s.page ? `, page ${s.page}` : ""}`;

function Steps({ steps, live = false }: { steps: stepT[]; live?: boolean }) {
  return (
    <ol className="space-y-1 text-sm text-muted-foreground">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-2">
          {live && i === steps.length - 1 ? (
            <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden />
          ) : (
            <span aria-hidden className="w-3.5 shrink-0 text-center">
              {i + 1}
            </span>
          )}
          {live && step.kind === "check" ? "Checking the answer against them" : describe(step)}
        </li>
      ))}
    </ol>
  );
}

function Answer({
  text,
  sources = [],
  onSource,
}: {
  text: string;
  sources?: sourceT[];
  onSource?: (source: sourceT) => void;
}) {
  return (
    <div className="space-y-3 leading-relaxed [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const number = citationNumber(href);
            const source = sources.find((s) => s.number === number);
            if (!source) {
              return (
                <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
                  {children}
                </a>
              );
            }
            return (
              <button
                type="button"
                aria-label={`Open source ${number}: ${place(source)}`}
                onClick={() => onSource?.(source)}
                className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-primary px-1 align-text-top text-xs font-bold transition-colors hover:bg-foreground hover:text-background"
              >
                {children}
              </button>
            );
          },
        }}
      >
        {linkCitations(
          text,
          sources.map((s) => s.number),
        )}
      </ReactMarkdown>
    </div>
  );
}

function Reply({ message, onSource }: { message: messageT; onSource: (source: sourceT) => void }) {
  const { sources = [], steps = [], verdict } = message.metadata ?? {};
  const note = verdict && VERDICTS[verdict];
  return (
    <div className="space-y-3">
      <Answer text={message.content} sources={sources} onSource={onSource} />
      {sources.length > 0 && (
        <ul className="space-y-0.5 text-sm">
          {sources.map((s) => (
            <li key={s.number}>
              <button
                type="button"
                onClick={() => onSource(s)}
                className="swipe text-left font-medium text-link underline underline-offset-4"
              >
                {s.number}. {place(s)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {verdict === "unchecked" ? (
            <CircleAlert className="size-4 text-medium" aria-hidden />
          ) : (
            <CircleCheck className="size-4 text-low" aria-hidden />
          )}
          {note}
        </p>
      )}
      {steps.length > 0 && (
        <details className="text-sm">
          <summary className="text-muted-foreground">How this was answered</summary>
          <div className="mt-2">
            <Steps steps={steps} />
          </div>
        </details>
      )}
    </div>
  );
}

const bubble =
  "ml-auto w-fit max-w-[90%] rounded-lg rounded-br-sm bg-desk px-4 py-2.5 font-medium break-words";

function AskPanel({ chat, saved, onOpen }: { chat: chat; saved: boolean; onOpen: OpenQuote }) {
  const { chatMessages } = useSelector((state: RootState) => state.chat);
  const dispatch = useDispatch<AppDispatch>();
  const [input, setInput] = useState("");
  const [live, setLive] = useState<{
    question: string;
    steps: stepT[];
    text: string;
  } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // Follows new questions and steps, but not every word, so reading isn't disturbed.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [chatMessages.length, live?.question, live?.steps.length]);

  const suggestions = [
    "How can I end this contract early?",
    "What happens if something goes wrong, and who pays?",
    ...(chat.documents.length > 1
      ? ["How do the liability limits differ between the two versions?"]
      : []),
  ];

  const ask = async (question: string) => {
    if (!question.trim() || live) return;
    setInput("");
    setLive({ question, steps: [], text: "" });
    try {
      for await (const event of askStream(chat._id, question)) {
        if (event.type === "saved") {
          dispatch(addMessages([event.userMessage, event.aiMessage]));
        } else {
          setLive((now) => {
            if (!now) return now;
            if (event.type === "step") {
              const { kind, detail } = event;
              return { ...now, steps: [...now.steps, { kind, detail } as stepT] };
            }
            if (event.type === "delta") return { ...now, text: now.text + event.text };
            if (event.type === "replace") return { ...now, text: event.text };
            return now;
          });
        }
      }
    } catch (error) {
      toast.error((error as Error).message);
      setInput(question);
    }
    setLive(null);
  };

  const openSource = (source: sourceT, answer: string) => {
    if (!chat.documents.some((d) => d._id === source.document_id)) {
      toast.error("That document is no longer available");
      return;
    }
    onOpen({
      documentId: source.document_id,
      page: source.page ?? null,
      quote: citedSentence(answer, source.number, source.snippet),
    });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
        {chatMessages.length === 0 && !live && (
          <div className="space-y-4">
            <h2 className="display text-3xl">Ask anything about the documents</h2>
            <ul className="space-y-2">
              {suggestions.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => ask(s)}
                    className="swipe w-full rounded-lg border-2 px-4 py-3 text-left"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {chatMessages.map((m) =>
          m.role === "user" ? (
            <p key={m._id} className={bubble}>
              {m.content}
            </p>
          ) : (
            <Reply key={m._id} message={m} onSource={(source) => openSource(source, m.content)} />
          ),
        )}
        {live && (
          <>
            <p className={bubble}>{live.question}</p>
            <div className="space-y-3" aria-live="polite" aria-busy>
              {live.steps.length > 0 ? (
                <Steps steps={live.steps} live />
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                  Deciding where to look
                </p>
              )}
              {live.text && <Answer text={live.text} />}
            </div>
          </>
        )}
        <div ref={end} />
      </div>
      {saved ? (
        <p className="border-t-2 p-4 text-sm text-muted-foreground sm:px-6">
          These answers are saved with the sample. To ask your own questions, open it live.
        </p>
      ) : (
        <form
          className="flex items-end gap-2 border-t-2 p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <Textarea
            rows={2}
            maxLength={5000}
            value={input}
            aria-label="Your question"
            placeholder="Ask about the contract"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(input);
              }
            }}
            className="flex-1 resize-none md:text-base"
          />
          <Button type="submit" size="icon" aria-label="Ask" disabled={!!live || !input.trim()}>
            <Send />
          </Button>
        </form>
      )}
    </div>
  );
}

export default AskPanel;
