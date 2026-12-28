import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import { addPractice } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { practicePointT, practiceT, reviewT, Side } from "@/store/types/chatTypes";
import Loader from "../loader";
import { Button } from "../ui/button";
import Segmented from "../ui/segmented";
import { Textarea } from "../ui/textarea";
import { Tag, Tone } from "./tags";
import { View } from "./view";

const MAX_TURNS = 12;
const LEVELS: { value: practiceT["level"]; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "normal", label: "Normal" },
  { value: "hard", label: "Hard" },
];
const STATUS: Record<practicePointT["status"], { label: string; tone: Tone }> = {
  open: { label: "Not discussed", tone: "none" },
  moving: { label: "Under discussion", tone: "medium" },
  agreed: { label: "Agreed", tone: "low" },
  refused: { label: "Refused", tone: "high" },
};
const WON = {
  all: { label: "Won", tone: "low" },
  part: { label: "Partly won", tone: "medium" },
  nothing: { label: "Not won", tone: "none" },
} as const;
const SKILLS: Record<string, string> = {
  specific: "Asked for something exact",
  reason: "Gave a reason that matters to them",
  trade: "Offered something in return",
  question: "Asked what they need",
  calm: "Stayed calm after a no",
};

/** Practise the negotiation: the AI plays the other side, and then says how it went. */
function PracticePanel({
  chatId,
  labels,
  view,
  review,
  saved,
}: {
  chatId: string;
  labels: Record<Side, string>;
  view: View;
  review?: reviewT;
  saved: boolean;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const practices = useSelector((s: RootState) => s.chat.practices);
  const [level, setLevel] = useState<practiceT["level"]>("normal");
  const [working, setWorking] = useState<"start" | "message" | "finish" | null>(null);
  const [again, setAgain] = useState(false);
  const mine = practices.filter(
    (p) => p.documentId === view.documentId && p.side === view.side && p.language === view.language,
  );
  const current = again ? undefined : mine[0];
  const other = labels[view.side === "customer" ? "supplier" : "customer"];

  const send = async (step: NonNullable<typeof working>, body: object = {}) => {
    setWorking(step);
    try {
      const path = step === "start" ? "" : `/${current!._id}/${step}`;
      const { data } = await axios.post(`/chat/${chatId}/practice${path}`, body);
      dispatch(addPractice(data.practice));
      setAgain(false);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setWorking(null);
    }
  };

  if (saved) {
    return (
      <div className="space-y-5 p-4 sm:p-6">
        <h2 className="display text-3xl">Practise the negotiation</h2>
        <p>
          The AI plays the other side of the contract, and you try to get better terms. To practise,
          open the sample live.
        </p>
      </div>
    );
  }
  if (working === "start") return <Loader label={`The ${other.toLowerCase()} is preparing`} />;
  if (working === "finish") return <Loader label="Going through what you said" />;

  if (!current) {
    const points = review?.findings.filter((f) => f.risk !== "low").length ?? 0;
    return (
      <div className="h-full space-y-5 overflow-y-auto p-4 sm:p-6">
        <h2 className="display text-3xl">Practise the negotiation</h2>
        <p>
          The AI plays the {other.toLowerCase()} and you ask for better terms, up to {MAX_TURNS}{" "}
          messages. Then you get a score, and see how far the other side would have gone.
        </p>
        {points > 0 ? (
          <>
            <div className="space-y-2">
              <p className="text-sm font-semibold">How tough should the other side be?</p>
              <Segmented label="How tough" options={LEVELS} value={level} onChange={setLevel} />
            </div>
            <Button onClick={() => send("start", { ...view, level })}>Start talking</Button>
          </>
        ) : (
          <p className="rounded-lg bg-muted px-4 py-3">
            {review
              ? "Every clause in this review is low risk, so there is nothing to negotiate."
              : "Review the contract first. The talk is about the risky clauses that the review finds."}
          </p>
        )}
        <Scores practices={mine} />
      </div>
    );
  }
  if (current.result) {
    return <Result practice={current} earlier={mine.slice(1)} onAgain={() => setAgain(true)} />;
  }
  return <Talk key={current._id} practice={current} other={other} waiting={working === "message"} onSend={send} />;
}

function Talk({
  practice,
  other,
  waiting,
  onSend,
}: {
  practice: practiceT;
  other: string;
  waiting: boolean;
  onSend: (step: "message" | "finish", body?: object) => Promise<boolean>;
}) {
  const [input, setInput] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const turns = practice.messages.filter((m) => m.role === "user").length;
  const over = turns >= MAX_TURNS;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [practice.messages.length, said]);

  const say = async () => {
    const text = input.trim();
    if (!text || waiting || over) return;
    setInput("");
    setSaid(text);
    if (!(await onSend("message", { text }))) setInput(text);
    setSaid(null);
  };

  return (
    <div className="flex h-full flex-col">
      <details className="shrink-0 border-b-2 px-4 py-3 sm:px-6" open={turns === 0}>
        <summary className="font-semibold">
          On the table: {practice.points.filter((p) => p.status === "agreed").length} of{" "}
          {practice.points.length} agreed
        </summary>
        <ul className="mt-2 max-h-56 space-y-3 overflow-y-auto">
          {practice.points.map((p) => (
            <li key={p.number} className="space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <strong>{p.label}</strong>
                <Tag tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Tag>
              </p>
              <p>{p.terms || p.goal}</p>
            </li>
          ))}
        </ul>
      </details>
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
        {[...practice.messages, ...(said ? [{ role: "user" as const, text: said }] : [])].map((m, i) =>
          m.role === "user" ? (
            <p
              key={i}
              className="ml-auto w-fit max-w-[90%] rounded-lg rounded-br-sm bg-desk px-4 py-2.5 break-words"
            >
              {m.text}
            </p>
          ) : (
            <div key={i} className="max-w-[90%]">
              <p className="text-sm font-semibold text-muted-foreground">{other}</p>
              <p className="mt-1 w-fit rounded-lg rounded-tl-sm border-2 bg-paper px-4 py-2.5 break-words">
                {m.text}
              </p>
            </div>
          ),
        )}
        {waiting && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            The {other.toLowerCase()} is thinking
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className="space-y-2 border-t-2 p-3 sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          say();
        }}
      >
        <div className="flex items-end gap-2">
          <Textarea
            rows={2}
            maxLength={1000}
            value={input}
            disabled={over}
            aria-label="What you say"
            placeholder={over ? "That was the last message" : "Ask for a better term, and say why"}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                say();
              }
            }}
            className="flex-1 resize-none md:text-base"
          />
          <Button type="submit" size="icon" aria-label="Say it" disabled={waiting || over || !input.trim()}>
            <Send />
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {MAX_TURNS - turns} {MAX_TURNS - turns === 1 ? "message" : "messages"} left
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={waiting || turns === 0}
            onClick={() => onSend("finish")}
          >
            End and see my score
          </Button>
        </div>
      </form>
    </div>
  );
}

function Result({
  practice,
  earlier,
  onAgain,
}: {
  practice: practiceT;
  earlier: practiceT[];
  onAgain: () => void;
}) {
  const r = practice.result!;
  return (
    <div className="h-full space-y-6 overflow-y-auto p-4 sm:p-6">
      <div>
        <h2 className="display text-6xl">
          {r.score}
          <span className="text-2xl text-muted-foreground"> of 100</span>
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {r.for_result} of 60 for what you won, {r.for_skills} of 40 for how you asked
        </p>
      </div>
      <p>{r.summary}</p>
      <p className="rounded-lg bg-low-soft px-4 py-3">
        <strong>You could have said:</strong> {r.better_line}
      </p>
      <section>
        <h3 className="font-serif text-xl font-medium">What you won</h3>
        <ul className="divide-y-2">
          {r.results.map((p) => (
            <li key={p.number} className="space-y-1.5 py-4">
              <p className="flex flex-wrap items-center gap-2">
                <strong>{p.label}</strong>
                <Tag tone={WON[p.won].tone}>{WON[p.won].label}</Tag>
              </p>
              {p.status === "agreed" && p.terms && <p>Agreed: {p.terms}</p>}
              <p>{p.comment}</p>
              <p className="text-sm text-muted-foreground">Their limit was: {p.limit}</p>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="font-serif text-xl font-medium">How you asked</h3>
        <ul className="divide-y-2">
          {r.skills.map((s) => (
            <li key={s.skill} className="space-y-1.5 py-4">
              <p className="flex flex-wrap items-center gap-2">
                <strong>{SKILLS[s.skill]}</strong>
                <Tag tone={s.shown ? "low" : "none"}>{s.shown ? "8 points" : "Not yet"}</Tag>
              </p>
              {s.quote && <blockquote className="font-serif">“{s.quote}”</blockquote>}
              {s.advice && <p className="text-muted-foreground">{s.advice}</p>}
            </li>
          ))}
        </ul>
      </section>
      <Button onClick={onAgain}>Practise again</Button>
      <Scores practices={earlier} />
    </div>
  );
}

function Scores({ practices }: { practices: practiceT[] }) {
  const done = practices.filter((p) => p.result);
  if (done.length === 0) return null;
  return (
    <section>
      <h3 className="font-semibold">Earlier tries</h3>
      <ul className="mt-1 text-sm text-muted-foreground">
        {done.map((p) => (
          <li key={p._id}>
            {p.result!.score} of 100, {LEVELS.find(({ value }) => value === p.level)!.label.toLowerCase()},{" "}
            {new Date(p.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default PracticePanel;
