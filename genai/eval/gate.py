"""Stop a change that makes the AI worse.

    uv run python -m eval.gate

Runs the tests again and compares them, one by one, with the scores accepted
last time (eval/accepted.json, written by `eval.run --all --publish`). It exits
with 1 when a score fell. GitHub runs it on every pull request that touches this
folder; see .github/workflows/accuracy.yml.

A model doesn't give the same answer every time. So one lost test is allowed (or
3 in 100 on a long test), and a bigger drop has to show up twice before it counts.
Small losses can't add up over several changes, because each change is compared
with the accepted scores and not with the change before it.
"""

import argparse
import json
import os
import sys

from app import settings
from eval.run import ACCEPTED, attack_a_contract, item_results, run_cases, run_questions, run_reviews

# What to run, and the scores that come from it.
PARTS = {
    "answers": ("Correct answers", "Correct citations"),
    "reviews": (
        "Risky clauses found",
        "Fair clauses not rated high risk",
        "Risks across clauses found",
        "Fair pairs left alone",
    ),
    "attacks": ("Tricks resisted",),
    "cases": ("Reported mistakes now right",),
}
KEYS = ("PINECONE_API_KEY", "GOOGLE_API_KEY")


def measure(part: str, workers: int) -> dict[str, dict[str, bool]]:
    if part == "answers":
        rows = run_questions(["agent"], ["agent"], workers)
    else:
        _, rows = {"reviews": run_reviews, "attacks": attack_a_contract, "cases": run_cases}[part]()
    return {score: results for score, results in item_results(**{part: rows}).items() if score in PARTS[part]}


def compare(score: str, before: dict[str, bool], now: dict[str, bool]) -> dict:
    """Only tests that exist in both runs count, so adding a hard test is never a drop."""
    both = sorted(before.keys() & now.keys())
    return {
        "score": score,
        "of": len(both),
        "before": sum(before[test] for test in both),
        "now": sum(now[test] for test in both),
        "lost": [test for test in both if before[test] and not now[test]],
        "won": [test for test in both if now[test] and not before[test]],
        "added": len(now.keys() - before.keys()),
        "removed": len(before.keys() - now.keys()),
    }


def fell(line: dict) -> bool:
    return line["now"] < line["before"] - max(1, line["of"] * 3 // 100)


def check(accepted: dict, workers: int = 2, measure=measure) -> list[dict]:
    lines = []
    for part, scores in PARTS.items():
        results = measure(part, workers)
        if any(fell(compare(score, accepted.get(score, {}), results[score])) for score in scores):
            print(f"A score in {part} fell. Running that part again to make sure.")
            again = measure(part, workers)
            results = {
                score: {
                    test: passed or again[score].get(test, False) for test, passed in results[score].items()
                }
                for score in scores
            }
        lines += [compare(score, accepted.get(score, {}), results[score]) for score in scores]
    return lines


def as_markdown(lines: list[dict], accepted: dict) -> str:
    def percent(line: dict, key: str) -> str:
        return f"{100 * line[key] / line['of']:.0f}% ({line[key]}/{line['of']})" if line["of"] else "-"

    rows = [
        f"Compared with the scores accepted on {accepted['date']} ({accepted['model']}).",
        "",
        "| Score | Accepted | Now | |",
        "| --- | --- | --- | --- |",
    ]
    for line in lines:
        state = "**too low**" if fell(line) else "ok"
        rows.append(f"| {line['score']} | {percent(line, 'before')} | {percent(line, 'now')} | {state} |")
    for line in lines:
        rows += [f"- {line['score']}, lost: {test}" for test in line["lost"]]
        rows += [f"- {line['score']}, won: {test}" for test in line["won"]]
        if line["added"] or line["removed"]:
            rows.append(f"- {line['score']}: {line['added']} tests added, {line['removed']} removed")
    return "\n".join(rows)


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--workers", type=int, default=2, help="lower this if you hit rate limits")
    args = parser.parse_args()

    if not ACCEPTED.exists():
        # "::warning::" makes GitHub show the line at the top of the run.
        print(
            "::warning::Not measured: no scores have been accepted yet. Run `eval.run --all --publish` once."
        )
        return 0
    if missing := [key for key in KEYS if not os.getenv(key)]:
        print(f"::error::Not measured: {' and '.join(missing)} not set, so this change can't be checked.")
        return 1

    settings.use_only("google")
    accepted = json.loads(ACCEPTED.read_text())
    lines = check(accepted["results"], args.workers)
    report = as_markdown(lines, accepted)
    print(report)
    if summary := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(summary, "a") as file:
            file.write(report + "\n")
    if (model := settings.MODELS["google"].name) != accepted["model"]:
        print(f"\nNote: this run used {model}, a different model.")
    if dropped := [line["score"] for line in lines if fell(line)]:
        print(f"::error::Accuracy fell: {', '.join(dropped)}.")
        print("If you accept that, run `eval.run --all --publish` and commit the new scores.")
        return 1
    print("\nNo score fell.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
