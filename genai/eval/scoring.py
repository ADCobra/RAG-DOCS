"""Scoring rules. No model judges the answers, so a score can be checked by hand."""

import re

from app.answering import NOT_FOUND


def squash(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def has_evidence(passage: dict, question: dict) -> bool:
    return passage["file_name"] == question["document"] and question["evidence"] in squash(
        passage["page_content"]
    )


def retrieval_scores(passages: list[dict], question: dict) -> dict:
    ranks = [rank for rank, p in enumerate(passages, start=1) if has_evidence(p, question)]
    first = ranks[0] if ranks else None
    return {
        "hit@1": first == 1,
        "hit@3": bool(first and first <= 3),
        "hit@5": bool(first and first <= 5),
        "mrr": 1 / first if first else 0.0,
        # Of the passages holding the answer, is the first one's page label right?
        "page_correct": int(passages[first - 1].get("page", -1)) == question["page"] if first else None,
    }


REFUSAL = re.compile(
    r"(couldn't|could not|can't|cannot|unable to) (find|determine|answer)"
    r"|(does not|doesn't|do not|don't|is not|isn't|are not|aren't|no) "
    r"(\w+ ){0,4}?(mention|contain|include|specif|provide|state|list|information|details|available)",
    re.IGNORECASE,
)


def answer_correct(answer: str, question: dict) -> bool:
    """Answerable: every expected fact appears as a whole word. Unanswerable: the answer says so."""
    if question["expect"] is None:
        return bool(REFUSAL.search(answer.replace("\u2019", "'")))
    # Citation markers like [2] must not count as the number 2.
    text = re.sub(r"\[\d+(?:\s*,\s*\d+)*\]", " ", answer)
    text = re.sub(r"(?<=\d),(?=\d{3})", "", text)
    return NOT_FOUND not in answer and all(
        any(
            re.search(rf"(?<![\w.]){re.escape(option)}(?!\w|\.\d)", text, re.IGNORECASE) for option in options
        )
        for options in question["expect"]
    )


def citation_correct(sources: list, question: dict) -> bool | None:
    """Do the cited passages include one that holds the evidence, on the right page?"""
    if question["expect"] is None:
        return None
    return any(
        s.file_name == question["document"]
        and s.page == question["page"]
        and question["evidence"] in squash(s.snippet)
        for s in sources
    )


def _overlap(quote: str, evidence: str) -> bool:
    a, b = (re.sub(r"\s+", "", text).lower() for text in (quote, evidence))
    return a in b or b in a


def review_score(findings: list[dict], label: dict) -> bool:
    """Risky clauses should be rated medium or high, fair ones anything but high.

    Only the quoted text has to match. The checklist heading may differ, since
    some clauses fit two of them.
    """
    risks = [f["risk"] for f in findings if _overlap(f["quote"], label["evidence"])]
    if label["risky"]:
        return any(risk in ("medium", "high") for risk in risks)
    return "high" not in risks
