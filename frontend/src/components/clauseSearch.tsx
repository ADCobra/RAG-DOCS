"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/errorMessage";
import { useOpenContract } from "@/lib/useOpenContract";
import axios from "@/store/axios";
import Loader from "./loader";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import PageLink from "./workspace/pageLink";

interface Clause {
  chatId: string;
  title: string;
  documentId: string;
  name: string;
  heading: string | null;
  page: number | null;
  text: string;
  quote: string;
}
type State =
  | { status: "idle" | "loading" }
  | { status: "failed"; message: string }
  | { status: "done"; clauses: Clause[]; words: string };

const LONG = 400;

/** A long clause from just before the first of the words, so that the match is in sight. */
const excerpt = (text: string, words: string) => {
  const found = words
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    // The database also finds other forms of a word, so its beginning is enough.
    .map((word) => (word ? text.toLowerCase().indexOf(word.slice(0, 5)) : -1))
    .filter((position) => position >= 0);
  const start = text.length > LONG && found.length ? Math.max(Math.min(...found) - 80, 0) : 0;
  return start ? `…${text.slice(text.indexOf(" ", start))}` : text;
};

/** Finds clauses by their words. The database does this, so it is quick and costs nothing. */
function ClauseSearch() {
  const [words, setWords] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const open = useOpenContract();

  const search = async () => {
    setState({ status: "loading" });
    try {
      const { data } = await axios.get("/chat/clauses", { params: { words } });
      setState({ status: "done", clauses: data.clauses, words });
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
          search();
        }}
      >
        <Input
          value={words}
          maxLength={200}
          aria-label="Words to find"
          placeholder="late payment"
          onChange={(e) => setWords(e.target.value)}
          className="h-13 px-4 md:text-base"
        />
        <Button type="submit" size="lg" disabled={state.status === "loading" || !words.trim()}>
          Find
        </Button>
      </form>
      <div className="mt-6" aria-live="polite">
        {state.status === "loading" && <Loader label="Looking through your contracts" />}
        {state.status === "failed" && <p>{state.message}</p>}
        {state.status === "done" && !state.clauses.length && <p>No clause contains all of these words.</p>}
        {state.status === "done" && state.clauses.length > 0 && (
          <ul className="space-y-4">
            {state.clauses.map(({ chatId, title, documentId, name, heading, page, text, quote }, i) => (
              <li key={i} className="space-y-2 rounded-xl border-2 bg-paper p-5 sm:p-6">
                <p className="text-sm break-words text-muted-foreground">
                  <span className="font-semibold text-foreground">{title}</span>, {name}
                </p>
                {heading && <p className="font-semibold">{heading}</p>}
                <p className="line-clamp-5">{excerpt(text, state.words)}</p>
                <PageLink page={page} onClick={() => open(chatId, { documentId, page, quote })} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export default ClauseSearch;
