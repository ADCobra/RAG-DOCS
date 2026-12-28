"""Score reviews on contracts from Indian government websites.

    uv run python -m eval.indian fetch                    # download the contracts, once
    uv run python -m eval.indian check                    # confirm or correct the labels, one by one
    uv run python -m eval.indian score --ai google openai anthropic

The contracts are job and rental agreements that Indian ministries, states and
Startup India publish. Many are blank templates. The files stay in
eval/data/indian/ and are not committed, because the sites own them.
indian.json holds only their addresses and short quotes.

An AI drafted the labels, so a score means little until a person has checked
them. Every result says how many have been checked. Old Word files (.doc) are
converted with textutil, which only macOS has. On other systems they are
left out, and the result says so.
"""

import argparse
import json
import shutil
import statistics
import subprocess
import tempfile
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

from app import settings
from app.kinds import KINDS
from app.llm import Usage
from app.parsing import Page, read_pages
from app.quotes import locate
from app.review import review
from eval.run import share, with_retry
from eval.scoring import review_score

HERE = Path(__file__).parent
LABELS = HERE / "indian.json"
FILES = HERE / "data" / "indian"
STARTS = {b"%PDF": ".pdf", b"PK\x03\x04": ".docx", b"\xd0\xcf\x11\xe0": ".doc"}


def load() -> dict:
    return json.loads(LABELS.read_text())


def save(content: dict) -> None:
    LABELS.write_text(json.dumps(content, indent=1, ensure_ascii=False) + "\n")


def file_of(contract: dict) -> Path | None:
    return next((path for path in FILES.glob(f"{contract['name']}.*")), None)


def fetch() -> None:
    FILES.mkdir(parents=True, exist_ok=True)
    for contract in load()["contracts"]:
        if file_of(contract):
            continue
        try:
            with urllib.request.urlopen(contract["url"], timeout=60) as response:
                content = response.read()
        except OSError as error:
            print(f"{contract['name']}: could not be downloaded ({error})")
            continue
        # Some of these sites name a file wrongly, or answer with a web page when it is gone.
        ending = STARTS.get(content[:4])
        if ending:
            (FILES / f"{contract['name']}{ending}").write_bytes(content)
        print(f"{contract['name']}: {'saved' if ending else 'is no longer a PDF or Word file'}")


def pages_of(contract: dict) -> list[Page] | None:
    """The contract as the app reads it, without the rest of the file it was published in."""
    path = file_of(contract)
    if path is None or (path.suffix == ".doc" and not shutil.which("textutil")):
        return None
    if path.suffix == ".doc":
        with tempfile.TemporaryDirectory() as folder:
            changed = Path(folder) / "contract.docx"
            command = ["textutil", "-convert", "docx", str(path), "-output", str(changed)]
            subprocess.run(command, check=True)
            pages = read_pages(changed.name, changed.read_bytes())
    else:
        pages = read_pages(path.name, path.read_bytes())
    if contract["pages"]:
        first, last = contract["pages"]
        pages = [page for page in pages if first <= page.number <= last]
    return pages


def around(evidence: str, pages: list[Page], width: int = 300) -> str:
    """The quote in its place, so that a person can judge it."""
    found = locate(evidence, pages)
    if not found:
        return "(This quote is not in the file any more.)"
    number, exact = found
    text = next(page.text for page in pages if page.number == number and exact in page.text)
    start = text.index(exact)
    before, after = text[max(0, start - width) : start], text[start + len(exact) :][:width]
    return " ".join(f"{before}>>>{exact}<<<{after}".split())


def check() -> None:
    """Go through the labels that no person has confirmed yet. Every answer is saved at once."""
    content = load()
    waiting = [(c, label) for c in content["contracts"] for label in c["labels"] if not label["checked"]]
    print(
        f"{len(waiting)} labels to check. Enter = right, r = the other rating, d = delete, s = skip, q = stop"
    )
    pages, shown = None, None
    for contract, label in waiting:
        if contract is not shown:
            pages, shown = pages_of(contract), contract
            side = KINDS[contract["kind"]].side(contract["side"])
            print(f"\n=== {contract['title']}\n    Read for {side}\n    {contract['url']}")
        if pages is None:
            continue
        print(f"\n{around(label['evidence'], pages)}\n")
        print(f"{'RISKY' if label['risky'] else 'FAIR'} ({label['clause']}): {label['why']}")
        answer = input("> ").strip().lower()
        if answer == "q":
            break
        if answer == "s":
            continue
        if answer == "d":
            contract["labels"].remove(label)
        else:
            if answer == "r":
                label["risky"] = not label["risky"]
                label["why"] = input("Why? ").strip()
            label["checked"] = True
        save(content)


def score_contract(contract: dict, pages: list[Page]) -> dict:
    def work():
        started, usage = time.perf_counter(), Usage.about(pages)
        result = review(pages, contract["side"], usage, contract["kind"], read_together=False)
        return result["findings"], round((time.perf_counter() - started) * 1000), usage.as_dict()

    findings, elapsed, usage = with_retry(work)
    labels = [{**label, "correct": review_score(findings, label)} for label in contract["labels"]]
    return {"name": contract["name"], "kind": contract["kind"], "ms": elapsed, **usage, "labels": labels}


def summarise(rows: list[dict]) -> dict:
    labels = [label for row in rows for label in row["labels"]]
    return {
        "contracts": len(rows),
        "labels_checked": share(labels, "checked"),
        "risky_found": share([label for label in labels if label["risky"]], "correct"),
        "fair_not_flagged": share([label for label in labels if not label["risky"]], "correct"),
        "median_ms": statistics.median(row["ms"] for row in rows),
        "mean_cost_usd": statistics.mean(row["cost_usd"] for row in rows),
    }


def table(summaries: dict[str, dict]) -> str:
    def cell(value: dict | None) -> str:
        return f"{100 * value['right'] / value['of']:.0f}% ({value['right']}/{value['of']})" if value else "-"

    lines = [
        "| Model | Contracts | Risky clauses found | Fair clauses not rated high risk | Median time | Cost per contract | Labels checked by a person |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for model, row in summaries.items():
        cells = [model, str(row["contracts"]), cell(row["risky_found"]), cell(row["fair_not_flagged"])]
        cells += [f"{row['median_ms'] / 1000:.1f} s", f"${row['mean_cost_usd']:.4f}"]
        lines.append("| " + " | ".join([*cells, cell(row["labels_checked"])]) + " |")
    return "\n".join(lines)


def score(providers: list[str], workers: int) -> None:
    contracts = [(contract, pages_of(contract)) for contract in load()["contracts"]]
    ready = [(contract, pages) for contract, pages in contracts if pages]
    if missing := [contract["name"] for contract, pages in contracts if not pages]:
        print(f"Left out, because the file is missing or can't be read here: {', '.join(missing)}")
    if not ready:
        raise SystemExit("There are no contracts yet. Run: uv run python -m eval.indian fetch")
    summaries, details = {}, {}
    for provider in providers:
        settings.use_only(provider)
        model = settings.MODELS[provider].name
        with ThreadPoolExecutor(workers) as pool:
            rows = list(pool.map(lambda pair: score_contract(*pair), ready))
        summaries[model], details[model] = summarise(rows), rows
        print(f"{model} is done")
    results = HERE / "results"
    results.mkdir(exist_ok=True)
    now = datetime.now(UTC)
    path = results / f"indian-{now:%Y-%m-%d-%H%M%S}.json"
    content = {"date": now.date().isoformat(), "left_out": missing, "scores": summaries, "details": details}
    path.write_text(json.dumps(content, indent=2) + "\n")
    print(f"\n{table(summaries)}\n\nEvery label and answer: {path.relative_to(HERE.parent)}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("step", choices=["fetch", "check", "score"])
    parser.add_argument("--ai", nargs="+", choices=settings.MODELS, default=["google"])
    parser.add_argument("--workers", type=int, default=2, help="lower this if you hit rate limits")
    args = parser.parse_args()
    if args.step == "score":
        score(args.ai, args.workers)
    else:
        {"fetch": fetch, "check": check}[args.step]()


if __name__ == "__main__":
    main()
