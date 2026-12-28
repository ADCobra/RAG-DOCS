import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { daysUntil, downloadCalendar, showDate, showWait, today, upcoming } from "@/lib/deadlines";
import { chat, documentT, outlineT, placeT } from "@/store/types/chatTypes";
import Loader from "../loader";
import { Button } from "../ui/button";
import PageLink from "./pageLink";
import { OpenQuote } from "./types";

function DatesPanel({
  chat,
  document,
  outline,
  failed,
  saved,
  onRetry,
  onOpen,
}: {
  chat: chat;
  document: documentT;
  outline?: outlineT;
  failed: boolean;
  saved: boolean;
  onRetry: () => void;
  onOpen: OpenQuote;
}) {
  if (!outline) {
    return failed ? (
      <div className="space-y-4">
        <p>The dates could not be read.</p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    ) : (
      <Loader label="Finding the dates" />
    );
  }

  const now = today();
  const coming = upcoming(outline.events, now);
  const past = outline.events.filter((e) => e.date < now && !e.every_months);
  const source = ({ page, quote }: placeT) =>
    quote && <PageLink page={page} onClick={() => onOpen({ documentId: document._id, page, quote })} />;

  return (
    <div className="space-y-6">
      <div>
        <p className="font-serif text-xl leading-snug">{outline.summary}</p>
        {outline.parties.length > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">Between {outline.parties.join(" and ")}.</p>
        )}
      </div>

      {coming.length > 0 ? (
        <>
          <ol className="divide-y-2 rounded-lg border-2 bg-paper px-4 sm:px-5">
            {coming.map((e, i) => (
              <li key={i} className="space-y-1 py-4">
                <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <time dateTime={e.date} className="font-serif text-xl font-medium">
                    {showDate(e.date)}
                  </time>
                  <span className="text-sm text-muted-foreground">{showWait(daysUntil(e.date, now))}</span>
                </p>
                <p className={e.kind === "notice" ? "font-semibold" : ""}>{e.title}</p>
                {e.working && <p className="text-sm text-muted-foreground">Worked out as {e.working}.</p>}
                {source(e)}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadCalendar([{ chatId: chat._id, title: chat.title, events: outline.events }])}
            >
              <CalendarPlus /> Add to calendar
            </Button>
            {!saved && (
              <Link href="/deadlines" className="text-sm font-semibold text-link underline underline-offset-4">
                Dates of all contracts
              </Link>
            )}
          </div>
        </>
      ) : (
        <p>No coming dates were found in this contract.</p>
      )}

      {outline.undated.length > 0 && (
        <section>
          <h3 className="font-serif text-xl font-medium">Deadlines without a date</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            The contract doesn&apos;t give a calendar date for these.
          </p>
          <ul className="mt-3 divide-y-2 border-y-2">
            {outline.undated.map((e, i) => (
              <li key={i} className="space-y-1 py-3">
                <p>{e.title}</p>
                {source(e)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {past.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Already past: {past.map((e) => `${e.title.toLowerCase()} (${showDate(e.date)})`).join(", ")}.
        </p>
      )}
    </div>
  );
}

export default DatesPanel;
