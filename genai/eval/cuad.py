"""Score reviews on real contracts from CUAD.

CUAD (Contract Understanding Atticus Dataset, The Atticus Project, CC BY 4.0) has
510 commercial contracts from public US filings, with clauses labelled under
lawyers' supervision. It is an 18 MB download, kept in eval/data/ and not
committed. https://www.atticusprojectai.org/cuad

CUAD marks where a clause is, not whether it is risky, so this measures whether
the review finds the clauses that lawyers thought worth reading.
"""

import json
import random
import re
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

from app.parsing import Page
from eval.scoring import quotes_of

URL = "https://github.com/TheAtticusProject/cuad/raw/main/data.zip"
ARCHIVE = Path(__file__).parent / "data" / "cuad" / "data.zip"
CONTRACTS = 20
SHORTEST, LONGEST = 8_000, 80_000  # characters; long ones cost much more to review
SEED = 7

# CUAD's categories that our checklist also covers.
CATEGORIES = {
    "Renewal Term": {"renewal"},
    "Notice Period To Terminate Renewal": {"renewal", "termination"},
    "Termination For Convenience": {"early_exit", "termination"},
    "Governing Law": {"disputes"},
    "Anti-Assignment": {"assignment"},
    "Cap On Liability": {"liability_cap", "liability"},
    "Uncapped Liability": {"liability_cap", "liability"},
    "Non-Compete": {"restrictions"},
    "Exclusivity": {"restrictions"},
    "No-Solicit Of Customers": {"restrictions"},
    "No-Solicit Of Employees": {"restrictions"},
    "Ip Ownership Assignment": {"ip"},
    "Minimum Commitment": {"payment"},
}


def download() -> None:
    if ARCHIVE.exists():
        return
    print(f"Downloading CUAD (18 MB) from {URL}")
    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(URL, timeout=120) as response:
        ARCHIVE.write_bytes(response.read())


def test_contracts() -> list[dict]:
    """The 20 contracts, from the part of CUAD that our own model was never trained on."""
    download()
    archive = zipfile.ZipFile(ARCHIVE)
    [name] = [n for n in archive.namelist() if Path(n).name == "test.json" and "__MACOSX" not in n]
    return load(json.loads(archive.read(name)))


def load(content: dict) -> list[dict]:
    """The same random contracts every time, each with its labelled clauses."""
    contracts = []
    for entry in content["data"]:
        [paragraph] = entry["paragraphs"]
        text = paragraph["context"]
        labels = defaultdict(list)
        for question in paragraph["qas"]:
            category = question["id"].rsplit("__", 1)[-1]
            if category in CATEGORIES:
                labels[category] += [answer["text"] for answer in question["answers"]]
        labels = {category: spans for category, spans in labels.items() if spans}
        if labels and SHORTEST <= len(text) <= LONGEST:
            contracts.append({"title": entry["title"], "text": text, "labels": labels})
    contracts.sort(key=lambda contract: contract["title"])
    return random.Random(SEED).sample(contracts, min(CONTRACTS, len(contracts)))


def shares_text(a: str, b: str, shortest: int = 30) -> bool:
    """Do the two passages have 30 characters in a row in common, or is one inside the other?"""
    a, b = (re.sub(r"\s+", "", text).lower() for text in (a, b))
    if not a or not b:
        return False
    if a in b or b in a:
        return True
    return any(a[i : i + shortest] in b for i in range(len(a) - shortest + 1))


def clause_found(findings: list[dict], category: str, spans: list[str]) -> bool:
    """The review quoted the labelled text, under a matching heading."""
    return any(
        finding["clause"] in CATEGORIES[category] and any(shares_text(quote, span) for quote in quotes_of(finding))
        for finding in findings
        for span in spans
    )


def run_cuad(review_once) -> tuple[dict, list[dict]]:
    contracts = test_contracts()
    rows = []
    for number, contract in enumerate(contracts, start=1):
        print(f"CUAD contract {number} of {len(contracts)}")
        findings = review_once([Page(contract["text"])], "customer")
        rows += [
            {"contract": contract["title"], "category": c, "found": clause_found(findings, c, spans)}
            for c, spans in contract["labels"].items()
        ]
    categories = {
        c: {"right": sum(r["found"] for r in rows if r["category"] == c), "of": count}
        for c in CATEGORIES
        if (count := sum(r["category"] == c for r in rows))
    }
    found = {"right": sum(row["found"] for row in rows), "of": len(rows)}
    return {"contracts": len(contracts), "clauses_found": found, "categories": categories}, rows
