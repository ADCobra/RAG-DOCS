"use client";

import { useState } from "react";
import AuthProvider from "@/components/authProvider";
import ClauseSearch from "@/components/clauseSearch";
import Loader from "@/components/loader";
import SiteHeader from "@/components/site/header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Segmented from "@/components/ui/segmented";
import PageLink from "@/components/workspace/pageLink";
import { errorMessage } from "@/lib/errorMessage";
import { useOpenContract } from "@/lib/useOpenContract";
import axios from "@/store/axios";

interface Row {
  chatId: string;
  title: string;
  documentId: string;
  name: string;
  status: "found" | "not_found" | "failed";
  answer: string;
  page: number | null;
  quote: string;
}
type State =
  | { status: "idle" | "loading" }
  | { status: "failed"; message: string }
  | { status: "done"; rows: Row[]; skipped: number };

const EXAMPLES = [
  "Which contracts renew automatically?",
  "How much notice do I need to give to leave?",
  "What is the late payment charge?",
];
const EMPTY = { not_found: "Not found in this contract", failed: "Could not be checked" };
const ORDER = { found: 0, failed: 1, not_found: 2 };

function QuestionSearch() {
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const open = useOpenContract();

  const search = async (text: string) => {
    if (!text.trim() || state.status === "loading") return;
    setQuestion(text);
    setState({ status: "loading" });
    try {
      const { data } = await axios.post("/chat/search", { question: text });
      const rows = (data.rows as Row[]).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
      setState({ status: "done", rows, skipped: data.skipped });
    } catch (error) {
      setState({ status: "failed", message: errorMessage(error) });
    }
  };

  return (
    <>
      <form
        className="mt-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          search(question);
        }}
      >
        <Input
          value={question}
          maxLength={500}
          aria-label="Your question"
          placeholder="Which contracts renew automatically?"
          onChange={(e) => setQuestion(e.target.value)}
          className="h-13 px-4 md:text-base"
        />
        <Button type="submit" size="lg" disabled={state.status === "loading" || !question.trim()}>
          Search
        </Button>
      </form>

      <div className="mt-6" aria-live="polite">
        {state.status === "idle" && (
          <ul className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <li key={example}>
                <button
                  type="button"
                  onClick={() => search(example)}
                  className="swipe rounded-full border-2 px-4 py-2 text-left text-sm font-medium"
                >
                  {example}
                </button>
              </li>
            ))}
          </ul>
        )}
        {state.status === "loading" && <Loader label="Asking every contract" />}
        {state.status === "failed" && <p>{state.message}</p>}
        {state.status === "done" && (
          <>
            <div className="rounded-xl border-2 bg-paper px-5 py-2 sm:px-7">
              <table className="w-full">
                <thead className="hidden border-b-2 text-left text-sm sm:table-header-group">
                  <tr>
                    <th className="w-2/5 py-3 pr-4 font-semibold">Contract</th>
                    <th className="py-3 font-semibold">Answer</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2">
                  {state.rows.map((row) => (
                    <tr key={row.documentId} className="align-top">
                      <th className="block pt-4 text-left font-normal sm:table-cell sm:py-4 sm:pr-4">
                        <span className="font-semibold break-words">{row.title}</span>
                        <span className="block text-sm break-all text-muted-foreground">{row.name}</span>
                      </th>
                      <td className="block py-2 sm:table-cell sm:py-4">
                        {row.status === "found" ? (
                          <>
                            <p>{row.answer}</p>
                            <PageLink
                              page={row.page}
                              onClick={() =>
                                open(row.chatId, {
                                  documentId: row.documentId,
                                  page: row.page,
                                  quote: row.quote,
                                })
                              }
                            />
                          </>
                        ) : (
                          <p className="text-muted-foreground">{EMPTY[row.status]}</p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {state.skipped > 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                Only your {state.rows.length} most recent documents were searched. {state.skipped} older
                ones were left out.
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}

const MODES = [
  { value: "question", label: "Ask a question" },
  { value: "words", label: "Find words" },
] as const;
const ABOUT = {
  question: "Ask one question and get an answer for each document. The AI reads them, so it takes a moment.",
  words: "Find every clause that contains some words. No AI is involved, so it is immediate.",
};

function Search() {
  const [mode, setMode] = useState<keyof typeof ABOUT>("question");
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-5 pt-14 pb-24 sm:pt-20">
        <h1 className="display text-6xl sm:text-7xl">Search all contracts</h1>
        <Segmented label="How to search" className="mt-8" options={MODES} value={mode} onChange={setMode} />
        <p className="mt-5 text-lg text-muted-foreground">{ABOUT[mode]}</p>
        {mode === "question" ? <QuestionSearch /> : <ClauseSearch />}
      </main>
    </>
  );
}

export default function Page() {
  return (
    <AuthProvider>
      <Search />
    </AuthProvider>
  );
}
