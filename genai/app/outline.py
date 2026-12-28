"""What a contract is, who it is between, and its dates."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from app.dates import Terms, deadlines, parse_date
from app.guard import SAFETY, fence, warnings
from app.kinds import KINDS, KindName
from app.llm import Usage, ask_json
from app.parsing import Page
from app.quotes import locate
from app.review import batches, check_length

ISO = "as YYYY-MM-DD, or empty if the text gives no exact date"


class DraftEvent(BaseModel):
    kind: Literal["payment", "other"]
    title: str = Field(description="What is due, in at most 8 plain words, with the amount if stated")
    date: str = Field(description=f"The first due date, {ISO}")
    every_months: int = Field(description="Months between repeats, such as 1 or 12. 0 if it happens once")
    quote: str = Field(description="The sentence that says so, copied word for word")


class DraftOutline(BaseModel):
    kind: KindName = Field(description="The kind that fits best. Use services when none does")
    parties: list[str] = Field(description="The names of the parties")
    summary: str = Field(description="What the contract is for, in one plain sentence")
    start_date: str = Field(description=f"When it starts, {ISO}")
    end_date: str = Field(description=f"When the first term ends, only if stated outright, {ISO}")
    term_months: int = Field(description="Length of the first term in months. 0 if not stated")
    term_quote: str = Field(description="The sentence giving the start or length, copied word for word")
    renews: bool = Field(description="True only if it renews automatically")
    renewal_months: int = Field(description="Length of each renewal in months. 0 if none")
    notice_days: int = Field(description="Notice needed to stop it renewing or ending later, in days, else 0")
    notice_months: int = Field(description="The same notice when it is stated in months, else 0")
    notice_quote: str = Field(description="The sentence about that notice, copied word for word")
    events: list[DraftEvent] = Field(description="Payments and other dated duties")


PROMPT = f"""Read a contract and fill in the form.
The kinds are:
{chr(10).join(f"- {key}: {kind.label}" for key, kind in KINDS.items() if key != "terms")}
Copy what the text says. Do not work out dates yourself, and leave a field empty or 0 when the text doesn't say.
{SAFETY}
"""


def outline(pages: list[Page], usage: Usage, today: date | None = None) -> dict:
    check_length(pages)
    drafts = [
        ask_json(
            DraftOutline,
            [{"role": "system", "content": PROMPT}, {"role": "user", "content": fence(text)}],
            usage,
        )
        for text in batches(pages)
    ]
    first = drafts[0]

    def cited(quote: str) -> dict | None:
        found = locate(quote, pages)
        return {"page": found[0], "quote": found[1]} if found else None

    # A long contract is read in parts, so each fact comes from the first part that has it.
    def stated(name: str, quote: str):
        return next(((getattr(d, name), cited(getattr(d, quote))) for d in drafts if getattr(d, name)), None)

    def proven(name: str, quote: str):
        """A value only counts when the sentence it came from is really there."""
        value = stated(name, quote)
        return value[0] if value and value[1] else None

    term_source = next((c for d in drafts if (c := cited(d.term_quote))), None)
    notice_source = next((c for d in drafts if (c := cited(d.notice_quote))), None)
    terms = Terms(
        start=parse_date(proven("start_date", "term_quote")),
        end=parse_date(proven("end_date", "term_quote")),
        months=proven("term_months", "term_quote") or 0,
        renewal_months=(
            proven("renewal_months", "notice_quote") or proven("renewal_months", "term_quote") or 0
        )
        if any(d.renews for d in drafts)
        else 0,
        notice_days=proven("notice_days", "notice_quote") or 0,
        notice_months=proven("notice_months", "notice_quote") or 0,
    )
    events, undated = deadlines(terms, term_source, notice_source, today or date.today())
    for draft in (event for d in drafts for event in d.events):
        source, day = cited(draft.quote), parse_date(draft.date)
        if not source:
            continue
        entry = {"kind": draft.kind, "title": draft.title, "working": None, **source}
        if day:
            events.append({**entry, "date": day.isoformat(), "every_months": max(draft.every_months, 0)})
        else:
            undated.append(entry)
    return {
        "kind": "services" if first.kind == "terms" else first.kind,
        "parties": first.parties[:6],
        "summary": first.summary,
        "renews": bool(terms.renewal_months),
        "events": sorted(events, key=lambda event: event["date"]),
        "undated": undated,
        "warnings": warnings(pages),
    }
