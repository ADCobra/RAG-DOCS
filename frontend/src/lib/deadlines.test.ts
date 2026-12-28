import { describe, expect, it } from "vitest";
import { eventT } from "@/store/types/chatTypes";
import { addMonths, daysUntil, showWait, toCalendar, upcoming } from "./deadlines";

const event = (kind: eventT["kind"], date: string, every_months = 0): eventT => ({
  kind,
  title: kind,
  date,
  every_months,
  working: null,
  page: 1,
  quote: "The quote",
});
const NOW = "2026-12-24";

describe("upcoming", () => {
  it("counts repeats from the first date, so short months don't shift later ones", () => {
    const dates = upcoming([event("payment", "2026-10-31", 1)], NOW, 4).map((e) => e.date);
    expect(dates).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(addMonths("2027-11-30", 3)).toBe("2028-02-29");
  });

  it("drops past events and stops payments when the contract ends", () => {
    const events = [event("payment", "2026-01-15", 1), event("end", "2027-02-01"), event("start", "2026-01-15")];
    expect(upcoming(events, NOW).map((e) => [e.kind, e.date])).toEqual([
      ["payment", "2027-01-15"],
      ["end", "2027-02-01"],
    ]);
  });

  it("keeps a far renewal, since only repeats are cut short", () => {
    expect(upcoming([event("renewal", "2031-03-31")], NOW)).toHaveLength(1);
  });
});

it("describes the wait", () => {
  expect([0, 1, 45, 400].map(showWait)).toEqual(["today", "tomorrow", "in 45 days", "in 13 months"]);
  expect(daysUntil("2027-01-01", NOW)).toBe(8);
});

describe("toCalendar", () => {
  const long = { ...event("notice", "2027-03-31"), title: "नवीनीकरण रोकने की अंतिम तारीख; सूचना, लिखित में ".repeat(3) };
  const file = toCalendar([{ chatId: "c1", title: "Office, lease", events: [long] }], NOW);

  it("writes an all-day event with two reminders", () => {
    expect(file).toContain("DTSTART;VALUE=DATE:20270331\r\nDTEND;VALUE=DATE:20270401\r\n");
    expect(file.match(/TRIGGER:-P(30|7)D/g)).toHaveLength(2);
  });

  it("escapes text and keeps every line within 75 bytes", () => {
    for (const line of file.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    const unfolded = file.replaceAll("\r\n ", "");
    expect(unfolded).toContain("(Office\\, lease)");
    expect(unfolded).toContain("तारीख\\; सूचना\\,");
  });
});
