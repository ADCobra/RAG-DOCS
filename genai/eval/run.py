"""Measure retrieval, answers and contract reviews. See README.md for the scoring rules.

    uv run python -m eval.run                          # searching only: needs a Pinecone key
    uv run python -m eval.run --answers baseline agent # also write and score answers
    uv run python -m eval.run --reviews                # also review the labelled contracts
    uv run python -m eval.run --all --publish          # everything, and update the dashboard

It indexes the test documents under a temporary chat id and deletes them
afterwards. Full results go to eval/results/.
"""

import argparse
import json
import statistics
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import fitz

from app import settings, store
from app.agent import answer_steps
from app.answering import build_messages, cited_sources
from app.llm import Usage, stream_text
from app.parsing import Page, parse, read_pages
from app.retrieval import retrieve
from app.review import review
from app.schemas import AskRequest, Source
from eval import baseline
from eval.scoring import answer_correct, citation_correct, retrieval_scores, review_score
from samples.build import render

HERE = Path(__file__).parent
DASHBOARD = HERE.parent.parent / "frontend" / "src" / "data" / "eval.json"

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


def contract_pages(path: str):
    return read_pages("contract.pdf", render((HERE.parent / path).read_text()))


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
    started, usage = time.perf_counter(), Usage()
    result = review(pages, side, usage)
    return result, {"total_ms": round((time.perf_counter() - started) * 1000), **usage.as_dict()}


def run_reviews() -> tuple[dict, list[dict]]:
    rows, metrics, reported, rejected = [], [], 0, 0
    labels = load_labels()
    for contract in dict.fromkeys(label["contract"] for label in labels):
        mine = [label for label in labels if label["contract"] == contract]
        pages = contract_pages(contract)

        side = mine[0]["side"]
        result, cost = with_retry(lambda pages=pages, side=side: timed_review(pages, side))
        metrics.append(cost)
        reported += len(result["findings"]) + result["rejected"]
        rejected += result["rejected"]
        rows += [{**label, "correct": review_score(result["findings"], label)} for label in mine]
    summary = {
        "contracts": len(metrics),
        "risky_found": share([r for r in rows if r["risky"]], "correct"),
        "fair_not_flagged": share([r for r in rows if not r["risky"]], "correct"),
        "quotes_verified": {"right": reported - rejected, "of": reported},
        "median_ms": middle(metrics, "total_ms"),
        "mean_cost_usd": statistics.mean(m["cost_usd"] for m in metrics),
    }
    return summary, rows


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
        "--all", action="store_true", help="answers for baseline, hybrid and agent, plus reviews"
    )
    parser.add_argument("--publish", action="store_true", help="update the dashboard's numbers")
    parser.add_argument("--workers", type=int, default=2, help="lower this if you hit rate limits")
    args = parser.parse_args()
    if args.all:
        args.answers, args.reviews = ["baseline", "hybrid", "agent"], True
    if args.publish and not (args.answers and args.reviews):
        parser.error("--publish needs --answers and --reviews (or --all), so the dashboard has no gaps")

    run_id = uuid.uuid4().hex[:8]
    chats = {"old": f"eval-old-{run_id}", "new": f"eval-new-{run_id}"}
    questions = load_questions()
    modes = [mode for mode in MODES if mode != "agent" or "agent" in args.answers]
    try:
        counts = {"old": 0, "new": 0}
        for name, content in build_corpus().items():
            baseline.ingest(chats["old"], name, content)
            counts["old"] += len(baseline.chunk(content))
            chunks = parse(name, content)
            store.add_chunks(chunks, chat_id=chats["new"], user_id="eval", document_id=name, file_name=name)
            counts["new"] += len(chunks)
        for key, chat_id in chats.items():
            wait_until_indexed(chat_id, counts[key])

        jobs = [(mode, chats, q, mode in args.answers) for mode in modes for q in questions]
        with ThreadPoolExecutor(args.workers) as pool:
            rows = list(pool.map(lambda job: evaluate(*job), jobs))
    finally:
        for chat_id in chats.values():
            store.delete_where("chat_id", chat_id)

    summary = summarise(rows)
    reviews, review_rows = run_reviews() if args.reviews else (None, [])
    now = datetime.now(UTC)
    published = {
        "date": now.date().isoformat(),
        "model": settings.gemini_model(),
        "questions": len(questions),
        "pipelines": summary,
        "reviews": reviews,
    }
    results = HERE / "results"
    results.mkdir(exist_ok=True)
    path = results / f"{now:%Y-%m-%d-%H%M%S}.json"
    path.write_text(json.dumps({**published, "rows": rows, "review_rows": review_rows}, indent=2) + "\n")
    print(table(summary))
    if reviews:
        print("\nContract reviews:", json.dumps(reviews, indent=2))
    print(f"\nEvery question and answer: {path.relative_to(HERE.parent)}")
    if args.publish:
        DASHBOARD.write_text(json.dumps(published, indent=2) + "\n")
        print("Dashboard updated. Rebuild the frontend to show it.")


if __name__ == "__main__":
    main()
