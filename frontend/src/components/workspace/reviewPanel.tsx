import { Download, ShieldCheck } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import { addComment, addFeedback, removeComment, removeFeedback } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { documentT, emailT, findingT, jobT, reviewT, Risk, ruleT } from "@/store/types/chatTypes";
import Loader from "../loader";
import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import Comments from "./comments";
import EmailDraft from "./emailDraft";
import Finding from "./finding";
import Missing from "./missing";
import Normal from "./normal";
import PageLink from "./pageLink";
import Progress from "./progress";
import RulesDialog from "./rulesDialog";
import ShareDialog from "./shareDialog";
import { Tag, Tone } from "./tags";
import { OpenQuote, RunAnalysis } from "./types";
import { View } from "./view";
import Vote, { VoteBody } from "./vote";

const RISKS: Risk[] = ["high", "medium", "low"];
const DETAILS: Record<string, [string, string]> = {
  person: ["name", "names"],
  phone: ["phone number", "phone numbers"],
  email: ["email address", "email addresses"],
  address: ["home address", "home addresses"],
  birthdate: ["date of birth", "dates of birth"],
};
/** Such as "2 names, 1 phone number and 3 identity or account numbers". */
const describeHidden = (hidden: Record<string, number>) => {
  const named = Object.entries(DETAILS).flatMap(([kind, [one, many]]) =>
    hidden[kind] ? [`${hidden[kind]} ${hidden[kind] === 1 ? one : many}`] : [],
  );
  const rest = Object.entries(hidden).reduce((sum, [kind, n]) => (kind in DETAILS ? sum : sum + n), 0);
  if (rest) named.push(`${rest} identity or account ${rest === 1 ? "number" : "numbers"}`);
  return new Intl.ListFormat("en-GB").format(named);
};
const RESULTS: Record<ruleT["result"], { label: string; tone: Tone }> = {
  broken: { label: "Breaks your rule", tone: "high" },
  met: { label: "Meets your rule", tone: "low" },
  unclear: { label: "Unclear", tone: "medium" },
  not_covered: { label: "Not covered", tone: "none" },
};

function ReviewPanel({
  chatId,
  document,
  kindLabel,
  detecting,
  view,
  review,
  email,
  running,
  job,
  busy,
  onRun,
  onOpen,
}: {
  chatId: string;
  document: documentT;
  kindLabel: string;
  detecting: boolean;
  view: View;
  review?: reviewT;
  email?: emailT;
  running: "review" | "email" | null;
  /** Set while this review runs in the background. */
  job?: jobT;
  busy: boolean;
  /** Left out for a saved review, which can be read but not changed. */
  onRun?: RunAnalysis;
  onOpen: OpenQuote;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const { comments, feedback } = useSelector((s: RootState) => s.chat);
  const run = () => onRun?.("review", [document._id]);

  if (job) return <Progress job={job} />;
  if (running === "review") {
    return <Loader label="Reading every clause. This can take a minute." />;
  }
  if (detecting) return <Loader label="Working out what kind of contract this is" />;
  if (!review) {
    return (
      <div className="space-y-5">
        <h2 className="display text-3xl">Ready when you are</h2>
        <p>
          Check <strong className="break-words">{document.name}</strong> for the clauses that matter
          in a {kindLabel.toLowerCase()}, see which ones work against you, and what is missing.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={run} disabled={busy}>
            Review this contract
          </Button>
          <RulesDialog />
        </div>
      </div>
    );
  }

  /** Sends a change, and says whether it worked. */
  const save = async (request: () => Promise<unknown>) => {
    try {
      await request();
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };
  const comment = (quote: string, text: string) =>
    save(async () => {
      const { data } = await axios.post(`/chat/${chatId}/comments`, { documentId: document._id, quote, text });
      dispatch(addComment(data.comment));
    });
  const deleteComment = (id: string) =>
    save(async () => {
      await axios.delete(`/chat/${chatId}/comments/${id}`);
      dispatch(removeComment(id));
    });
  const vote = ({ clause, risk, quote }: findingT, body: VoteBody) =>
    save(async () => {
      const { data } = await axios.put(`/chat/${chatId}/feedback`, { ...view, clause, risk, quote, ...body });
      dispatch(addFeedback(data.feedback));
    });
  const undoVote = (id: string) =>
    save(async () => {
      await axios.delete(`/chat/${chatId}/feedback/${id}`);
      dispatch(removeFeedback(id));
    });
  const report = (format: string) =>
    `/api/v1/chat/${chatId}/report?${new URLSearchParams({ ...view, format })}`;

  const hidden = describeHidden(review.hidden ?? {});
  const linked = review.findings.some((f) => f.clause === "linked");

  return (
    <div className="space-y-5">
      <div>
        <h2 className="display text-3xl break-words">{document.name}</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {RISKS.map((risk) => (
            <li key={risk}>
              <Tag tone={risk}>
                {review.findings.filter((f) => f.risk === risk).length} {risk}
              </Tag>
            </li>
          ))}
        </ul>
        {hidden && (
          <p className="mt-3 flex gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-low" aria-hidden />
            Hidden from the AI: {hidden}. Names that the contract never introduces can be missed.
          </p>
        )}
        {onRun && (
          <div className="mt-5 flex flex-wrap gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download /> Report
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem asChild>
                  <a href={report("docx")} download>
                    Word file
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={report("pdf")} download>
                    PDF file
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ShareDialog chatId={chatId} view={view} />
            <RulesDialog />
            <Button variant="ghost" size="sm" onClick={run} disabled={busy}>
              Review again
            </Button>
          </div>
        )}
      </div>

      {review.rules.length > 0 && (
        <section className="rounded-lg border-2 bg-paper px-4 pt-4 sm:px-5 sm:pt-5">
          <h3 className="font-serif text-xl font-medium">Your rules</h3>
          <ul className="mt-1 divide-y-2">
            {review.rules.map((r, i) => (
              <li key={i} className="space-y-1.5 py-4">
                <Tag tone={RESULTS[r.result].tone}>{RESULTS[r.result].label}</Tag>
                <p className="font-semibold">{r.rule}</p>
                {r.why && <p>{r.why}</p>}
                {r.quote && (
                  <PageLink
                    page={r.page}
                    onClick={() => onOpen({ documentId: document._id, page: r.page, quote: r.quote })}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {review.read_together === false && (
        <p className="rounded-lg bg-medium-soft px-4 py-3">
          Each clause was checked, but the check for risks between clauses did not finish. Review
          again to repeat it.
        </p>
      )}

      <ul className="space-y-4">
        {review.findings.map((f, i) => (
          <Finding key={i} finding={f} onShow={(place) => onOpen({ documentId: document._id, ...place })}>
            {onRun && (
              <div className="space-y-3 border-t-2 pt-3">
                <Vote
                  finding={f}
                  feedback={feedback.find(
                    (v) =>
                      v.documentId === document._id &&
                      v.side === view.side &&
                      v.clause === f.clause &&
                      v.risk === f.risk &&
                      v.quote === f.quote,
                  )}
                  onVote={(body) => vote(f, body)}
                  onUndo={undoVote}
                />
                <Comments
                  about={f.title}
                  comments={comments.filter((c) => c.documentId === document._id && c.quote === f.quote)}
                  onAdd={(text) => comment(f.quote, text)}
                  onDelete={deleteComment}
                />
              </div>
            )}
          </Finding>
        ))}
      </ul>

      <Missing missing={review.missing} />
      {review.normal && <Normal normal={review.normal} documentId={document._id} onOpen={onOpen} />}
      {review.findings.some((f) => f.risk !== "low") && (
        <EmailDraft
          email={email}
          running={running === "email"}
          busy={busy}
          onWrite={onRun && (() => onRun("email", [document._id]))}
        />
      )}
      {(review.rejected > 0 || (review.read_together && !linked)) && (
        <p className="text-sm text-muted-foreground">
          {review.read_together &&
            !linked &&
            "The important clauses were also read together, and no further risk was found between them. "}
          {review.rejected > 0 &&
            `${
              review.rejected === 1
                ? "1 finding was left out because its quote isn't"
                : `${review.rejected} findings were left out because their quotes aren't`
            } in the document.`}
        </p>
      )}
    </div>
  );
}

export default ReviewPanel;
