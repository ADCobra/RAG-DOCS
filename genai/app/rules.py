"""Check a contract against the user's own rules, such as "flag any notice period over 30 days"."""

import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Literal

from pydantic import BaseModel, Field

from app.guard import SAFETY, fence
from app.kinds import KINDS, LANGUAGES, KindName, Language, Side
from app.llm import Saved, Usage, ask_all
from app.normal import normal, really_missing
from app.parsing import Page
from app.quotes import locate
from app.review import Progress, batches, check_length, review

logger = logging.getLogger(__name__)
MAX_RULES = 20


class DraftCheck(BaseModel):
    rule: int = Field(description="The rule's number")
    result: Literal["broken", "met", "not_covered"] = Field(
        description="not_covered when this text says nothing about it"
    )
    quote: str = Field(description="The deciding sentence, copied word for word. Empty when not covered")
    why: str = Field(description="One plain sentence saying why")


class DraftChecks(BaseModel):
    checks: list[DraftCheck]


PROMPT = """You check a contract against rules written by {side}. Check every rule.
A rule is broken when the contract does what the rule warns about or forbids. Compare numbers exactly.

Rules:
{rules}

{language}
{safety}
"""


def check_rules(
    pages: list[Page],
    rules: list[str],
    side: Side,
    usage: Usage,
    kind: KindName = "services",
    language: Language = "en",
    progress: Progress | None = None,
    saved: Saved | None = None,
) -> list[dict]:
    check_length(pages)
    numbered = "\n".join(f"{number}. {' '.join(rule.split())}" for number, rule in enumerate(rules, start=1))
    prompt = PROMPT.format(
        side=KINDS[kind].side(side), rules=numbered, language=LANGUAGES[language], safety=SAFETY
    )
    results = [
        {"rule": rule, "result": "not_covered", "why": "", "page": None, "quote": ""} for rule in rules
    ]
    # A rule broken in any part of the contract is broken, so the worst answer wins.
    weight = {"not_covered": 0, "met": 1, "unclear": 2, "broken": 3}
    system = {"role": "system", "content": prompt}
    parts = [[system, {"role": "user", "content": fence(text)}] for text in batches(pages)]
    progress = progress or Progress()
    progress.expect(len(parts))
    for reply in ask_all(DraftChecks, parts, usage, lambda _: progress.finished(), saved):
        for check in reply.checks:
            if not 1 <= check.rule <= len(rules):
                continue
            found = locate(check.quote, pages)
            # Without a real quote there is nothing to show for the answer.
            result = check.result if found or check.result == "not_covered" else "unclear"
            current = results[check.rule - 1]
            if weight[result] > weight[current["result"]]:
                current.update(
                    result=result,
                    why=check.why,
                    page=found[0] if found else None,
                    quote=found[1] if found else "",
                )
    return results


def full_review(
    pages: list[Page],
    rules: list[str],
    side: Side,
    usage: Usage,
    kind: KindName = "services",
    language: Language = "en",
    progress: Progress | None = None,
    saved: Saved | None = None,
) -> dict:
    """The checklist and the user's own rules at the same time, then a comparison with real contracts."""
    about = (kind, language)
    with ThreadPoolExecutor(1) as pool:
        for_rules = Usage(mask=usage.mask)
        checked = (
            pool.submit(check_rules, pages, rules, side, for_rules, *about, progress, saved)
            if rules
            else None
        )
        result = review(pages, side, usage, *about, progress=progress, saved=saved)
        result["rules"] = checked.result() if checked else []
        usage.merge(for_rules)
    result["hidden"] = usage.mask.counts()
    try:
        result["normal"] = normal(pages, kind, result["findings"])
        result["missing"] = really_missing(result["missing"], result["normal"])
    except Exception:
        # An extra that runs on this server. The review doesn't depend on it.
        logger.exception("Could not compare the contract with real ones")
        result["normal"] = None
    return result
