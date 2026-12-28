import { eventT } from "@/store/types/chatTypes";

/** Dates are kept as "2027-03-31" text, so that time zones can't move them by a day. */
const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);

export const today = () => {
  const now = new Date();
  return format(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
};

export const addDays = (date: string, days: number) =>
  format(new Date(parse(date).getTime() + days * 86_400_000));

/** The same day of a later month, or its last day when the month is shorter. */
export const addMonths = (date: string, months: number) => {
  const from = parse(date);
  const [year, month] = [from.getUTCFullYear(), from.getUTCMonth() + months];
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return format(new Date(Date.UTC(year, month, Math.min(from.getUTCDate(), lastDay))));
};

export const daysUntil = (date: string, from: string) =>
  Math.round((parse(date).getTime() - parse(from).getTime()) / 86_400_000);

export const showDate = (date: string) =>
  parse(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export const showWait = (days: number) => {
  if (days < 0) return days === -1 ? "yesterday" : `${-days} days ago`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days < 60 ? `in ${days} days` : `in ${Math.round(days / 30.4)} months`;
};

/**
 * One contract's coming events in order. A payment that repeats is listed for the
 * next `months` months, but not after the contract ends.
 */
export const upcoming = (events: eventT[], from: string, months = 12): eventT[] => {
  const end = events.find((e) => e.kind === "end")?.date;
  const horizon = addMonths(from, months);
  const last = end && end < horizon ? end : horizon;
  return events
    .flatMap((event) => {
      if (!event.every_months) return event.date >= from ? [event] : [];
      const repeats: eventT[] = [];
      for (let n = 0; ; n++) {
        const date = addMonths(event.date, n * event.every_months);
        if (date > last) return repeats;
        if (date >= from) repeats.push({ ...event, date });
      }
    })
    .sort((a, b) => a.date.localeCompare(b.date));
};

const REMIND_DAYS_BEFORE: Record<eventT["kind"], number[]> = {
  notice: [30, 7],
  renewal: [7],
  end: [30],
  payment: [3],
  start: [1],
  other: [7],
};

const escapeText = (text: string) =>
  text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** Calendar files allow 75 bytes a line. Longer lines continue on the next, after a space. */
const fold = (line: string) => {
  const encoder = new TextEncoder();
  let [folded, bytes] = ["", 0];
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 74) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
};

export interface ContractEvents {
  chatId: string;
  title: string;
  events: eventT[];
}

/** An iCalendar file (RFC 5545) of every coming event, with reminders. */
export const toCalendar = (contracts: ContractEvents[], from: string) => {
  const stamp = `${from.replaceAll("-", "")}T000000Z`;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fineprint//Deadlines//EN"];
  for (const { chatId, title, events } of contracts) {
    upcoming(events, from, 36).forEach((event, i) => {
      const summary = `${event.title} (${title})`;
      const details = [event.working, event.quote].filter(Boolean).join("\n\n");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${chatId}-${event.kind}-${event.date}-${i}@fineprint`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${event.date.replaceAll("-", "")}`,
        `DTEND;VALUE=DATE:${addDays(event.date, 1).replaceAll("-", "")}`,
        `SUMMARY:${escapeText(summary)}`,
        `DESCRIPTION:${escapeText(details)}`,
        "TRANSP:TRANSPARENT",
      );
      for (const days of REMIND_DAYS_BEFORE[event.kind]) {
        lines.push(
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `DESCRIPTION:${escapeText(summary)}`,
          `TRIGGER:-P${days}D`,
          "END:VALARM",
        );
      }
      lines.push("END:VEVENT");
    });
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
};

export const downloadCalendar = (contracts: ContractEvents[]) => {
  const file = new Blob([toCalendar(contracts, today())], { type: "text/calendar" });
  const link = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(file),
    download: "contract-deadlines.ics",
  });
  link.click();
  URL.revokeObjectURL(link.href);
};
