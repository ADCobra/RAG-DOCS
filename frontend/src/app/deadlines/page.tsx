"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import AuthProvider from "@/components/authProvider";
import Loader from "@/components/loader";
import SiteHeader from "@/components/site/header";
import { Button } from "@/components/ui/button";
import PageLink from "@/components/workspace/pageLink";
import { ContractEvents, daysUntil, downloadCalendar, showDate, showWait, today, upcoming } from "@/lib/deadlines";
import { errorMessage } from "@/lib/errorMessage";
import { useOpenContract } from "@/lib/useOpenContract";
import axios from "@/store/axios";

type Contract = ContractEvents & { documentId: string; name: string };

const dot = (kind: string, days: number) => {
  if (kind !== "notice") return "bg-background";
  return days <= 30 ? "bg-high" : "bg-primary";
};

function Timeline({ contracts }: { contracts: Contract[] }) {
  const open = useOpenContract();
  const now = today();
  const events = contracts
    .flatMap((contract) => upcoming(contract.events, now).map((event) => ({ contract, event })))
    .sort((a, b) => a.event.date.localeCompare(b.event.date));
  const years = [...new Set(events.map(({ event }) => event.date.slice(0, 4)))];

  if (!events.length) {
    return (
      <p>
        No coming dates yet. They are read from each contract when you open it.{" "}
        <Link href="/chat" className="font-semibold text-link underline underline-offset-4">
          Go to your contracts
        </Link>
      </p>
    );
  }
  return (
    <>
      <Button onClick={() => downloadCalendar(contracts)}>
        <CalendarPlus /> Add all to calendar
      </Button>
      <p className="mt-3 text-sm text-muted-foreground">
        This downloads a file for Google, Apple or Outlook calendars, with reminders 30 and 7 days
        before each notice deadline.
      </p>
      {years.map((year) => (
        <section key={year} className="mt-14">
          <h2 className="display text-5xl">{year}</h2>
          <ol className="mt-6 ml-2 border-l-2 border-foreground">
            {events
              .filter(({ event }) => event.date.startsWith(year))
              .map(({ contract, event }, i) => {
                const days = daysUntil(event.date, now);
                return (
                  <li key={i} className="relative pb-5 pl-7">
                    <span
                      aria-hidden
                      className={`absolute top-6 -left-[9px] size-4 rounded-full border-2 border-foreground ${dot(event.kind, days)}`}
                    />
                    <div className="rounded-lg border-2 bg-paper p-4 sm:p-5">
                      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <time dateTime={event.date} className="font-serif text-2xl font-medium">
                          {showDate(event.date)}
                        </time>
                        <span className="text-sm text-muted-foreground">{showWait(days)}</span>
                      </p>
                      <p className={`mt-1 ${event.kind === "notice" ? "font-semibold" : ""}`}>{event.title}</p>
                      <p className="mb-2 text-sm break-words text-muted-foreground">
                        {contract.title}
                        {event.working && `. Worked out as ${event.working}`}
                      </p>
                      <PageLink
                        onClick={() =>
                          open(contract.chatId, {
                            documentId: contract.documentId,
                            page: event.page,
                            quote: event.quote || undefined,
                          })
                        }
                      >
                        Open the clause
                      </PageLink>
                    </div>
                  </li>
                );
              })}
          </ol>
        </section>
      ))}
    </>
  );
}

function Deadlines() {
  const [contracts, setContracts] = useState<Contract[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    axios
      .get("/chat/deadlines")
      .then(({ data }) => setContracts(data.contracts))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 pt-14 pb-24 sm:pt-20">
        <h1 className="display text-6xl sm:text-7xl">Deadlines</h1>
        <p className="mt-5 mb-8 max-w-prose text-lg text-muted-foreground">
          Renewals, notice deadlines and payments from all your contracts. Check each one against its
          clause before you rely on it.
        </p>
        {error ? <p>{error}</p> : contracts ? <Timeline contracts={contracts} /> : <Loader label="Loading" />}
      </main>
    </>
  );
}

export default function Page() {
  return (
    <AuthProvider>
      <Deadlines />
    </AuthProvider>
  );
}
