"""Work out a contract's deadlines. Plain code does the sums, because models get them wrong."""

import calendar
from dataclasses import dataclass
from datetime import date, timedelta

LATER_TERMS = 3  # how many future renewals to list


@dataclass
class Terms:
    start: date | None = None
    end: date | None = None
    months: int = 0
    renewal_months: int = 0
    notice_days: int = 0
    notice_months: int = 0


def parse_date(text: str | None) -> date | None:
    try:
        return date.fromisoformat(text or "")
    except ValueError:
        return None


def add_months(day: date, months: int) -> date:
    """The same day of a later month, or its last day when the month is shorter."""
    years, month = divmod(day.year * 12 + day.month - 1 + months, 12)
    return date(years, month + 1, min(day.day, calendar.monthrange(years, month + 1)[1]))


def show(day: date) -> str:
    return f"{day.day} {day:%B %Y}"


def _notice(day_after_end: date, terms: Terms) -> tuple[date, str]:
    """The last day to give notice, and how it was worked out."""
    end = day_after_end - timedelta(days=1)
    if terms.notice_days:
        return end - timedelta(days=terms.notice_days), f"{terms.notice_days} days before {show(end)}"
    months = terms.notice_months
    day = add_months(day_after_end, -months) - timedelta(days=1)
    return day, f"{months} {'month' if months == 1 else 'months'} before {show(end)}"


def deadlines(terms: Terms, term_source, notice_source, today: date) -> tuple[list[dict], list[dict]]:
    """Dated events, and the ones that can't be dated because the contract gives no start."""
    events, undated = [], []

    def add(kind: str, title: str, day: date, working: str | None, source: dict | None) -> None:
        source = source or {"page": None, "quote": ""}
        events.append(
            {"kind": kind, "title": title, "date": day.isoformat(), "every_months": 0, "working": working}
            | source
        )

    if terms.start:
        add("start", "Contract starts", terms.start, None, term_source)

    # Terms are counted from the day after they end, so that month lengths don't drift.
    working = None
    if terms.end:
        boundary = terms.end + timedelta(days=1)
    elif terms.start and terms.months:
        boundary = add_months(terms.start, terms.months)
        working = f"{terms.months} months from {show(terms.start)}"
    else:
        if notice_source and (terms.notice_days or terms.notice_months):
            undated.append(
                {"kind": "notice", "title": "Notice to stop the renewal or end", "working": None}
                | notice_source
            )
        return events, undated

    first, renewals, ahead = boundary, 0, 0
    while True:
        end = boundary - timedelta(days=1)
        if renewals == 0 or end >= today:
            renewing = terms.renewal_months > 0
            title = (
                f"Renews for {terms.renewal_months} months unless stopped" if renewing else "Contract ends"
            )
            text = (
                working if renewals == 0 else f"{renewals * terms.renewal_months} months after the first term"
            )
            add("renewal" if renewing else "end", title, end, text, term_source)
            if terms.notice_days or terms.notice_months:
                day, text = _notice(boundary, terms)
                add("notice", "Last day to give notice", day, text, notice_source)
        ahead += end >= today
        if not terms.renewal_months or ahead >= LATER_TERMS:
            return events, undated
        renewals += 1
        boundary = add_months(first, renewals * terms.renewal_months)
