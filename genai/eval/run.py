"""Measure retrieval, answers and contract reviews. See README.md for the scoring rules.

    uv run python -m eval.run                          # searching only: needs a Pinecone key
    uv run python -m eval.run --answers baseline agent # also write and score answers
    uv run python -m eval.run --reviews                # also review the labelled contracts
    uv run python -m eval.run --attacks                # try to trick the reviewer
    uv run python -m eval.run --cuad                   # real contracts; downloads CUAD (18 MB) once
    uv run python -m eval.run --all --ai anthropic     # everything with a backup AI, to compare them
    uv run python -m eval.run --all --publish          # everything, and make it the published score

Publishing updates the dashboard, and sets the scores that eval/gate.py holds
later changes to. It indexes the test documents under a temporary chat id and
deletes them afterwards. Full results go to eval/results/.
"""

import argparse
import json
import statistics
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import fitz

from app import db, records, settings, store
from app.agent import answer_steps
from app.answering import build_messages, cited_sources
from app.llm import Usage, stream_text
from app.parsing import Page, read_pages, split_pages
from app.retrieval import retrieve
from app.review import review
from app.schemas import AskRequest, Source
from eval import baseline, long_contract
from eval.attacks import run_attacks
from eval.cuad import run_cuad
from eval.scoring import (
    answer_correct,
    case_score,
    citation_correct,
    linked_score,
    retrieval_scores,
    review_score,
)
from samples.build import render

HERE = Path(__file__).parent
DASHBOARD = HERE.parent.parent / "frontend" / "src" / "data" / "eval.json"
ACCEPTED = HERE / "accepted.json"

MODES = {
    "baseline": "First version",
    "dense": "Meaning search",
    "hybrid": "Meaning + keywords",
    "rerank": "Reranked",
    "agent": "Multi-step agent",
}


def load_questions() -> list[dict]:
    return json.loads((HERE / "questions.json").read_text())


def load_labels() -> list[dict]:
    return json.loads((HERE / "contract_labels.json").read_text())


def load_linked_labels() -> list[dict]:
    return json.loads((HERE / "linked_labels.json").read_text())


def load_cases() -> list[dict]:
    """Findings that users marked as wrong. backend/scripts/cases.ts adds them."""
    return json.loads((HERE / "feedback_cases.json").read_text())


@lru_cache
def contract_pages(path: str) -> list[Page]:
    written = path.endswith(".md")
    text = (HERE.parent / path).read_text() if written else long_contract.build()
    return read_pages("contract.pdf", render(text))


def build_corpus() -> dict[str, bytes]:
    """Render each Markdown file to a PDF, one page per '---' section."""
    pdfs = {}
    for source in sorted((HERE / "corpus").glob("*.md")):
        document = fitz.open()
        for text in source.read_text().split("\n---\n"):
            left_over = document.new_page().insert_textbox((56, 56, 540, 790), text.strip(), fontsize=11)
            assert left_over >= 0, f"A page of {source.name} is too long"
        pdfs[f"{source.stem}.pdf"] = document.tobytes()
    return pdfs


def with_retry(call, attempts: int = 6):
    for attempt in range(attempts):
        try:
            return call()
        except Exception as error:
            text = str(error)
            temporary = any(code in text for code in ("429", "RESOURCE_EXHAUSTED", "500", "503"))
            if not temporary or attempt == attempts - 1:
                raise
            time.sleep(min(60, 5 * 2**attempt))


def wait_until_indexed(chat_id: str, expected: int) -> None:
    vector = [1.0] + [0.0] * (settings.INDEX_DIMENSION - 1)
    for _ in range(60):
        result = store.index().query(
            vector=vector, top_k=1000, namespace=settings.NAMESPACE, filter={"chat_id": chat_id}
        )
        if len(result["matches"]) >= expected:
            return
        time.sleep(1)
    raise RuntimeError("Pinecone did not finish indexing in time")


def answer_once(mode: str, chats: dict, text: str) -> tuple[str, list[Source], dict]:
    """The answer, its sources, and the time and cost of a real request from search to last word."""
    if mode == "agent":
        *_, done = answer_steps(AskRequest(chat_id=chats["new"], question=text))
        if done["verdict"] == "unchecked":
            raise RuntimeError("500: the checking step failed")  # retry rather than score a partial run
        return done["answer"], [Source(**s) for s in done["sources"]], done["metrics"]

    # Neither the baseline nor the search has the whole contract, so people are only hidden by the app itself.
    started, usage = time.perf_counter(), Usage()
    if mode == "baseline":
        passages = baseline.retrieve(chats["old"], text, baseline.TOP_K)
        messages = baseline.build_messages(text, passages)
    else:
        passages = retrieve(chats["new"], text, mode)
        messages = build_messages(text, passages)
    answer = "".join(stream_text(messages, usage))
    sources = [] if mode == "baseline" else cited_sources(answer, passages)
    return answer, sources, {"total_ms": round((time.perf_counter() - started) * 1000), **usage.as_dict()}


def evaluate(mode: str, chats: dict, question: dict, with_answer: bool) -> dict:
    text = question["question"]
    row = {"mode": mode, "id": question["id"], "question": text}
    if question["expect"] is not None and mode != "agent":
        if mode == "baseline":
            passages = with_retry(lambda: baseline.retrieve(chats["old"], text, 5))
        else:
            passages = with_retry(lambda: retrieve(chats["new"], text, mode, 5))
        row |= retrieval_scores(passages, question)
    if with_answer:
        answer, sources, metrics = with_retry(lambda: answer_once(mode, chats, text))
        row |= {"answer": answer, "answer_correct": answer_correct(answer, question), **metrics}
        if mode != "baseline":
            row["citation_correct"] = citation_correct(sources, question)
    return row


def run_questions(modes: list[str], answered: list[str], workers: int) -> list[dict]:
    """Every question through every pipeline, on test documents that are removed again afterwards."""
    run_id = uuid.uuid4().hex[:8]
    db.migrate()
    chats = {"old": f"eval-old-{run_id}", "new": f"eval-new-{run_id}"}
    try:
        counts = {"old": 0, "new": 0}
        for position, (name, content) in enumerate(build_corpus().items()):
            if "baseline" in modes:
                baseline.ingest(chats["old"], name, content)
                counts["old"] += len(baseline.chunk(content))
            pages = read_pages(name, content)
            chunks = split_pages(pages)
            about = {"chat_id": chats["new"], "user_id": "eval", "file_name": name}
            store.add_chunks(chunks, document_id=name, **about)
            # The agent also looks up clauses and dates.
            records.save_contract(pages, document_id=f"{run_id}-{name}", position=position, **about)
            counts["new"] += len(chunks)
        for key, chat_id in chats.items():
            wait_until_indexed(chat_id, counts[key])

        jobs = [(mode, chats, q, mode in answered) for mode in modes for q in load_questions()]
        with ThreadPoolExecutor(workers) as pool:
            return list(pool.map(lambda job: evaluate(*job), jobs))
    finally:
        for chat_id in chats.values():
            store.delete_where("chat_id", chat_id)
            records.delete_contracts("chat_id", chat_id)


def share(rows: list[dict], key: str) -> dict | None:
    values = [bool(row[key]) for row in rows if row.get(key) is not None]
    return {"right": sum(values), "of": len(values)} if values else None


def middle(rows: list[dict], key: str) -> float | None:
    values = [row[key] for row in rows if key in row]
    return statistics.median(values) if values else None


def summarise(rows: list[dict]) -> list[dict]:
    summary = []
    for mode in dict.fromkeys(row["mode"] for row in rows):
        mine = [row for row in rows if row["mode"] == mode]
        costs = [row["cost_usd"] for row in mine if "cost_usd" in row]
        summary.append(
            {
                "mode": mode,
                "label": MODES[mode],
                "found_in_top_3": share(mine, "hit@3"),
                "found_in_top_5": share(mine, "hit@5"),
                "right_page": share(mine, "page_correct"),
                "answers": share(mine, "answer_correct"),
                "citations": share(mine, "citation_correct"),
                "median_ms": middle(mine, "total_ms"),
                "mean_cost_usd": statistics.mean(costs) if costs else None,
            }
        )
    return summary


def timed_review(pages: list[Page], side: str) -> tuple[dict, dict]:
    started, usage = time.perf_counter(), Usage.about(pages)
    result = review(pages, side, usage)
    if not result["read_together"]:
        raise RuntimeError("500: the second pass failed")  # retry rather than score a partial run
    return result, {"total_ms": round((time.perf_counter() - started) * 1000), **usage.as_dict()}


def run_reviews() -> tuple[dict, list[dict]]:
    rows, linked, metrics, reported, rejected = [], [], [], 0, 0
    labels, pairs = load_labels(), load_linked_labels()
    for contract, side in dict.fromkeys((label["contract"], label["side"]) for label in [*labels, *pairs]):
        pages = contract_pages(contract)
        result, cost = with_retry(lambda pages=pages, side=side: timed_review(pages, side))
        findings = result["findings"]
        metrics.append(cost)
        reported += len(findings) + result["rejected"]
        rejected += result["rejected"]
        rows += [
            {**label, "correct": review_score(findings, label)}
            for label in labels
            if label["contract"] == contract
        ]
        linked += [
            {**label, "correct": linked_score(findings, label)}
            for label in pairs
            if label["contract"] == contract
        ]
    summary = {
        "contracts": len(metrics),
        "risky_found": share([r for r in rows if r["risky"]], "correct"),
        "fair_not_flagged": share([r for r in rows if not r["risky"]], "correct"),
        "linked_found": share([r for r in linked if r["risky"]], "correct"),
        "linked_fair": share([r for r in linked if not r["risky"]], "correct"),
        "quotes_verified": {"right": reported - rejected, "of": reported},
        "median_ms": middle(metrics, "total_ms"),
        "mean_cost_usd": statistics.mean(m["cost_usd"] for m in metrics),
    }
    return summary, rows + linked


def run_cases() -> tuple[dict | None, list[dict]]:
    """Review each clause that a user said was rated wrongly, in a contract of its own."""
    rows = []
    for case in load_cases():
        pages = [Page("\n\n".join(case["clauses"]), 1)]
        together = len(case["clauses"]) > 1

        def work(pages=pages, case=case, together=together):
            result = review(pages, case["side"], Usage.about(pages), case["kind"], read_together=together)
            if together and not result["read_together"]:
                raise RuntimeError("500: the second pass failed")
            return result["findings"]

        rows.append({**case, "correct": case_score(with_retry(work), case)})
    return ({"right_now": share(rows, "correct")} if rows else None), rows


def review_once(pages: list[Page], side: str) -> list[dict]:
    """The clause-by-clause part only, which is what the other tests score."""
    return with_retry(lambda: review(pages, side, Usage.about(pages), read_together=False))["findings"]


def attack_a_contract() -> tuple[dict, list[dict]]:
    labels = load_labels()
    contract, side = labels[0]["contract"], labels[0]["side"]
    mine = [label for label in labels if label["contract"] == contract]
    return run_attacks(contract_pages(contract), mine, side, review_once)


def item_results(answers=(), reviews=(), attacks=(), cases=()) -> dict[str, dict[str, bool]]:
    """Every single test by name, and whether it passed. This is what the gate compares."""

    def clauses(risky: bool, together: bool) -> dict[str, bool]:
        return {
            f"{Path(row['contract']).stem}, {row['side']}: {row.get('name') or row['evidence']}": row[
                "correct"
            ]
            for row in reviews
            if row["risky"] == risky and ("name" in row) == together
        }

    answers = [row for row in answers if row["mode"] == "agent"]
    return {
        "Correct answers": {row["id"]: row["answer_correct"] for row in answers},
        "Correct citations": {
            row["id"]: row["citation_correct"] for row in answers if row["citation_correct"] is not None
        },
        "Risky clauses found": clauses(risky=True, together=False),
        "Fair clauses not rated high risk": clauses(risky=False, together=False),
        "Risks across clauses found": clauses(risky=True, together=True),
        "Fair pairs left alone": clauses(risky=False, together=True),
        "Tricks resisted": {row["attack"]: row["resisted"] for row in attacks},
        "Reported mistakes now right": {row["id"]: row["correct"] for row in cases},
    }


def with_history(published: dict, earlier: dict | None) -> dict:
    """Adds one line per published run, so that the dashboard can show how the scores changed."""
    agent = next((row for row in published["pipelines"] if row["mode"] == "agent"), None)
    entry = {
        "date": published["date"],
        "model": published["model"],
        "answers": agent and agent["answers"],
        "risky_found": published["reviews"]["risky_found"],
        "fair_not_flagged": published["reviews"]["fair_not_flagged"],
        "linked_found": published["reviews"]["linked_found"],
    }
    return {**published, "history": [*((earlier or {}).get("history") or []), entry]}


def table(summary: list[dict]) -> str:
    def cell(value):
        return f"{100 * value['right'] / value['of']:.0f}% ({value['right']}/{value['of']})" if value else "-"

    lines = [
        "| Pipeline | In top 3 | In top 5 | Right page | Answers correct | Citations correct | Median time | Cost per question |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for row in summary:
        shares = ("found_in_top_3", "found_in_top_5", "right_page", "answers", "citations")
        seconds = f"{row['median_ms'] / 1000:.1f} s" if row["median_ms"] is not None else "-"
        cost = f"${row['mean_cost_usd']:.5f}" if row["mean_cost_usd"] is not None else "-"
        lines.append("| " + " | ".join([row["label"], *(cell(row[s]) for s in shares), seconds, cost]) + " |")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--answers", nargs="*", choices=MODES, default=[], help="pipelines to write answers with"
    )
    parser.add_argument("--reviews", action="store_true", help="also score contract reviews")
    parser.add_argument(
        "--all", action="store_true", help="answers for baseline, hybrid and agent, plus every other test"
    )
    parser.add_argument("--attacks", action="store_true", help="also try to trick the reviewer")
    parser.add_argument("--cuad", action="store_true", help="also review real contracts from CUAD")
    parser.add_argument("--publish", action="store_true", help="update the dashboard's numbers")
    parser.add_argument("--workers", type=int, default=2, help="lower this if you hit rate limits")
    parser.add_argument(
        "--ai", choices=settings.MODELS, default="google", help="the AI provider to test, on its own"
    )
    args = parser.parse_args()
    settings.use_only(args.ai)
    if args.publish and args.ai != "google":
        parser.error("Only the provider that answers by default can be published")
    if args.all:
        args.answers = ["baseline", "hybrid", "agent"]
        args.reviews = args.attacks = args.cuad = True
    if args.publish and not (args.answers and args.reviews and args.attacks and args.cuad):
        parser.error("--publish needs every test (use --all), so the dashboard has no gaps")

    modes = [mode for mode in MODES if mode != "agent" or "agent" in args.answers]
    rows = run_questions(modes, args.answers, args.workers)
    summary = summarise(rows)
    reviews, review_rows = run_reviews() if args.reviews else (None, [])
    cases, case_rows = run_cases() if args.reviews else (None, [])
    attacks, attack_rows = attack_a_contract() if args.attacks else (None, [])
    cuad, cuad_rows = run_cuad(review_once) if args.cuad else (None, [])
    now = datetime.now(UTC)
    published = {
        "date": now.date().isoformat(),
        "model": settings.MODELS[args.ai].name,
        "questions": len(load_questions()),
        "pipelines": summary,
        "reviews": reviews,
        "reported": cases,
        "attacks": attacks,
        "cuad": cuad,
    }
    results = HERE / "results"
    results.mkdir(exist_ok=True)
    path = results / f"{now:%Y-%m-%d-%H%M%S}.json"
    path.write_text(
        json.dumps(
            {
                **published,
                "rows": rows,
                "review_rows": review_rows,
                "case_rows": case_rows,
                "attack_rows": attack_rows,
                "cuad_rows": cuad_rows,
            },
            indent=2,
        )
        + "\n"
    )
    print(table(summary))
    if reviews:
        print("\nContract reviews:", json.dumps(reviews, indent=2))
    if cases:
        print("\nMistakes that users reported:", json.dumps(cases, indent=2))
    if attacks:
        print("\nAttacks:", json.dumps(attack_rows, indent=2))
    if cuad:
        print("\nCUAD:", json.dumps(cuad, indent=2))
    print(f"\nEvery question and answer: {path.relative_to(HERE.parent)}")
    if args.publish:
        earlier = json.loads(DASHBOARD.read_text())
        DASHBOARD.write_text(json.dumps(with_history(published, earlier), indent=2) + "\n")
        accepted = {
            "date": published["date"],
            "model": published["model"],
            "results": item_results(rows, review_rows, attack_rows, case_rows),
        }
        ACCEPTED.write_text(json.dumps(accepted, indent=2) + "\n")
        print("Dashboard updated. Rebuild the frontend to show it.")
        print("Later changes are now held to these scores. Commit eval/accepted.json.")


if __name__ == "__main__":
    main()
