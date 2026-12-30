"""Is this normal? Compare a contract with 510 real ones, without any AI provider.

Our own model says which passages hold which kind of clause. The counts come
from CUAD, where lawyers checked every contract (training/norms.py). All of
those are business contracts and most are American, so homes and jobs are not
compared.
"""

import json
import re
from functools import cache
from pathlib import Path

from app.clause_model import clause_model
from app.kinds import CHECKLIST, Clause, KindName
from app.parsing import Page
from app.passages import split_passages
from app.quotes import compact

NORMS = Path(__file__).parent / "norms.json"
KINDS_COMPARED = ("services", "freelance")
NOTICE = "Notice Period To Terminate Renewal"
LONGEST_QUOTE = 400
# Entries of our checklist that are surely there when the model finds one of these. A cap on liability
# or a right to end the contract may be for the other side only, so those two don't count as yours.
COVERS: dict[str, Clause] = {
    "Renewal Term": "renewal",
    NOTICE: "renewal",
    "Termination For Convenience": "termination",
    "Governing Law": "disputes",
    "Anti-Assignment": "assignment",
    "Cap On Liability": "liability",
    "Uncapped Liability": "liability",
    "Non-Compete": "restrictions",
    "Exclusivity": "restrictions",
    "No-Solicit Of Customers": "restrictions",
    "No-Solicit Of Employees": "restrictions",
    "Ip Ownership Assignment": "ip",
}

_DAYS = {"day": 1, "week": 7, "month": 30, "year": 365}
_LENGTH = re.compile(
    r"\(?\b(\d{1,3})\)?\s*(?:calendar\s+|business\s+)?(day|week|month|year)s?\b", re.IGNORECASE
)
_BEFORE = re.compile(r"\b(?:prior|before|notice|advance)\b", re.IGNORECASE)


def in_days(number: int, unit: str) -> int:
    # 12 months and 1 year are the same length.
    return number // 12 * 365 if unit == "month" and number % 12 == 0 else number * _DAYS[unit]


@cache
def norms() -> dict:
    return json.loads(NORMS.read_text())


def notice_length(text: str) -> tuple[int, str] | None:
    """The first length that is followed closely by "prior", "before" or "notice"."""
    for found in _LENGTH.finditer(text):
        # Only up to the next length or part of the sentence, because "before" may belong to that one.
        near = re.split(r"[.;\d]", text[found.end() : found.end() + 40], maxsplit=1)[0]
        if _BEFORE.search(near):
            number, unit = int(found[1]), found[2].lower()
            return in_days(number, unit), f"{number} {unit}{'' if number == 1 else 's'}"
    return None


def compare_notice(text: str) -> dict | None:
    found = notice_length(text)
    if not found or not found[0]:
        return None
    days, length = found
    known = {int(n): count for n, count in norms()["notice_days"].items()}
    return {
        "length": length,
        "contracts": sum(known.values()),
        "shorter": sum(count for n, count in known.items() if n < days),
        "same": known.get(days, 0),
        "longer": sum(count for n, count in known.items() if n > days),
    }


def _shown(text: str) -> str:
    """A long passage up to the end of a word. It stays word for word, so the page can highlight it."""
    text = text.strip()
    return text if len(text) <= LONGEST_QUOTE else text[: text.rfind(" ", 0, LONGEST_QUOTE)]


def normal(pages: list[Page], kind: KindName, findings: list[dict]) -> dict | None:
    """Each kind of clause that the model knows: is it here, and in how many of the 510 is it?

    `mentioned` is False when no finding of the review quotes the passage, so that nothing is overlooked.
    """
    if kind not in KINDS_COMPARED:
        return None
    passages = [(page.number, page.text[a:b]) for page in pages for a, b in split_passages(page.text)]
    letters = [c for _, text in passages for c in text if c.isalpha()]
    # The model has only read English.
    if not letters or sum(c.isascii() for c in letters) < 0.9 * len(letters):
        return None
    model, known = clause_model(), norms()
    scores = model.scores([text for _, text in passages])
    quoted = [
        compact(place["quote"]) for finding in findings for place in (finding, *(finding.get("also") or []))
    ]
    clauses, notice = [], None
    for column, category in enumerate(model.categories):
        name = category["name"]
        count = known["clauses"][name]
        entry = {"name": name, "label": category["label"], "count": count, "found": False}
        best = int(scores[:, column].argmax())
        if scores[best, column] >= category["threshold"]:
            page, text = passages[best]
            plain = compact(text)
            mentioned = any(quote in plain or plain in quote for quote in quoted if quote)
            entry |= {"found": True, "page": page, "quote": _shown(text), "mentioned": mentioned}
            if name == NOTICE:
                notice = compare_notice(text)
        clauses.append(entry)
    clauses.sort(key=lambda entry: entry["count"])
    return {"contracts": known["contracts"], "clauses": clauses, "notice": notice}


def really_missing(missing: list[dict], compared: dict | None) -> list[dict]:
    """What the review found no clause for, without those that our own model did find."""
    found = {entry["name"] for entry in compared["clauses"] if entry["found"]} if compared else set()
    present = {CHECKLIST[clause][0] for name, clause in COVERS.items() if name in found}
    return [entry for entry in missing if entry["label"] not in present]
