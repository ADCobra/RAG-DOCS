"""Count what is usual in the 510 contracts of CUAD, for "Is this normal?" in a review.

    uv run --group training python -m training.norms

It reads the table that CUAD publishes with the lawyers' answers for every
contract (CC BY 4.0) and writes only the counts to app/norms.json.
"""

import csv
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

from app.normal import NORMS, in_days
from training.data import CLAUSES

TABLE = Path(__file__).parent.parent / "eval" / "data" / "cuad" / "master_clauses.csv"
SOURCE = (
    "https://huggingface.co/datasets/theatticusproject/cuad/resolve/"
    "a3c393f5d103fd0c516374e4fdff676c8176dcb1/CUAD_v1/master_clauses.csv"
)


def lengths(answers: list[str]) -> dict[str, int]:
    """How many contracts have each length, in days. Leaves out answers with several or no lengths."""
    found = Counter()
    for answer in answers:
        days = {
            in_days(int(n), unit)
            for n, unit in re.findall(r"(\d+)\)?\s*(day|week|month|year)", answer.lower())
        }
        if len(days) == 1:
            found[days.pop()] += 1
    return {str(days): found[days] for days in sorted(found)}


def main() -> None:
    if not TABLE.exists():
        TABLE.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(SOURCE, TABLE)
    with TABLE.open(encoding="utf-8") as file:
        rows = [
            {k.replace("- Answer", "-Answer"): v.strip() for k, v in r.items()} for r in csv.DictReader(file)
        ]
    norms = {
        "contracts": len(rows),
        # A name, date or length counts as having the clause, and so does "Yes".
        "clauses": {name: sum(row[f"{name}-Answer"] not in ("", "No") for row in rows) for name in CLAUSES},
        "notice_days": lengths([row["Notice Period To Terminate Renewal-Answer"] for row in rows]),
    }
    NORMS.write_text(json.dumps(norms, indent=1) + "\n")
    print(json.dumps(norms, indent=1))


if __name__ == "__main__":
    main()
