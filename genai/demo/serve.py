"""Run the real service with stand-ins for Pinecone and Gemini, so the app works without keys.

    python -m demo.serve PORT [HOST]
    python -m demo.serve worker         # the background reviews, with the same stand-in

Every AI reply is placeholder text. Reading files, finding quotes and comparing
versions are the real code. Nothing is kept after it stops.
"""

import json
import logging
import re
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import replace
from datetime import datetime
from pathlib import Path

import uvicorn
from langchain_core.messages import AIMessageChunk, HumanMessage, ToolMessage

from app import (
    across,
    agent,
    compare,
    db,
    explain,
    law,
    letters,
    linked,
    llm,
    outline,
    practice,
    review,
    rules,
    settings,
    speech,
    store,
    worker,
)
from app.answering import NOT_FOUND
from app.main import app
from app.retrieval import bm25_scores
from demo.index import FakeIndex

index = FakeIndex()

CLAUSES = [
    ("renewal", "high", r"[^.]*\d+ days before the end[^.]*\."),
    ("price_changes", "high", r"There is no limit on[^.]*\."),
    ("liability", "high", r"[^.]*liab[^.]*\."),
    ("payment", "medium", r"Late payments[^.]*\."),
    ("confidentiality", "low", r"These duties last[^.]*\."),
]
# Two clauses of the sample that are worse together than either is alone.
TOGETHER = [
    r"Fees that have been paid are not refundable[^.]*\.",
    r"The Supplier may end this agreement[^.]*\.",
]


def search(value: str, question: str, limit: int, field: str = "chat_id") -> list[dict]:
    passages = [p for p in index.vectors.values() if p[field] == value]
    scores = bm25_scores(question, [p["page_content"] for p in passages])
    ranked = sorted(zip(scores, passages, strict=True), key=lambda pair: -pair[0])
    return [passage for score, passage in ranked[:limit] if score > 0]


def read_outline(text: str) -> outline.DraftOutline:
    """Finds only the wording used in the sample contracts."""
    start = re.search(
        r"This agreement starts on (\d+ \w+ \d{4}) and runs for an initial term of (\d+) months\.", text
    )
    renewal = re.search(
        r"renews automatically for further terms of (\d+) months[^.]*?least (\d+) days before[^.]*\.", text
    )
    fee = re.search(r"The Customer will pay an annual fee of ([\d,]+ \w+)", text)
    day = f"{datetime.strptime(start[1], '%d %B %Y'):%Y-%m-%d}" if start else ""
    kinds = {"rental": "tenant|landlord", "employment": "employee", "nda": "non-disclosure"}
    found = [kind for kind, words in kinds.items() if len(re.findall(words, text, re.IGNORECASE)) > 2]
    payment = {"kind": "payment", "title": "Annual fee", "date": day, "every_months": 12}
    return outline.DraftOutline(
        kind=found[0] if found else "services",
        parties=re.findall(r"([A-Z]\w+(?: [A-Z]\w+)*) \(\"\w+\"\)", text)[:2],
        summary="Placeholder. Gemini sums up the contract here.",
        start_date=day,
        end_date="",
        term_months=int(start[2]) if start else 0,
        term_quote=start[0] if start else "",
        renews=bool(renewal),
        renewal_months=int(renewal[1]) if renewal else 0,
        notice_days=int(renewal[2]) if renewal else 0,
        notice_months=0,
        notice_quote=renewal[0] if renewal else "",
        events=[payment | {"quote": fee[0]}] if fee else [],
    )


# Clauses of the sample that a section of law really has something to say about.
LAW = [
    (
        "contract-74",
        r"Late payments[^.]*\.",
        "reasonable compensation not exceeding the amount so named",
        "limits",
    ),
    (
        "contract-28",
        r"[^.]*(?:courts?|arbitrat)[^.]*\.",
        "restricted absolutely from enforcing his rights",
        "follows",
    ),
]


def play(text: str):
    """The other side gives way once the user names a number."""
    said = text.split("\n")[-1]
    exact = bool(re.search(r"\d", said))
    return practice.Reply(
        message="Placeholder. Fine, we can agree to that."
        if exact
        else "Placeholder. What exactly do you want?",
        points=[
            {"number": 1, "status": "agreed" if exact else "moving", "terms": said[:80] if exact else ""},
        ],
    )


def coach(text: str):
    said = re.findall(r"^User: (.*)$", text, re.MULTILINE)
    with_number = next((line for line in said if re.search(r"\d", line)), "")
    asked = next((line for line in said if "?" in line), "")
    quotes = {"specific": with_number, "question": asked}
    return practice.Coaching(
        outcomes=[
            {
                "number": n,
                "won": "part",
                "comment": "Placeholder. Gemini says here what you won or left behind.",
            }
            for n in range(1, practice.MAX_POINTS + 1)
        ],
        skills=[
            {
                "skill": skill,
                "shown": bool(quotes.get(skill)),
                "quote": quotes.get(skill, ""),
                "advice": "Placeholder. Gemini gives advice here.",
            }
            for skill in practice.SKILLS
        ],
        summary="Placeholder. Gemini sums up here how the talk went.",
        better_line="Placeholder. Gemini suggests a better sentence here.",
    )


def macos_voice(text: str) -> bytes:
    """The Mac's own Hindi voice in place of Gemini's. Elsewhere there is only text."""
    if not shutil.which("say"):
        raise RuntimeError("No voice without a Google key, except on a Mac")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "note.wav"
        form = ["--file-format=WAVE", "--data-format=LEI16@24000"]
        subprocess.run(["say", "-v", "Lekha", *form, "-o", path, "--", text], check=True, timeout=60)
        return path.read_bytes()


def reply(schema, text: str):
    if schema is law.DraftPoints:
        text = " ".join(re.sub(r"<<page \d+>>", " ", text).split())
        found = [(name, re.search(pattern, text), words, effect) for name, pattern, words, effect in LAW]
        return law.DraftPoints(
            points=[
                {
                    "section": name,
                    "quote": match[0].strip(),
                    "law_quote": words,
                    "effect": effect,
                    "title": "Placeholder title",
                    "why": "Placeholder. Gemini explains here what the section means for this clause.",
                }
                for name, match, words, effect in found
                if match
            ]
        )
    if schema is practice.Brief:
        numbers = re.findall(r"^(\d+)\. ", text, re.MULTILINE)
        return practice.Brief(
            character="Placeholder. Gemini describes the other side here.",
            stances=[
                {
                    "number": n,
                    "wants": "Placeholder: what they want.",
                    "limit": "Placeholder: how far they would go.",
                }
                for n in numbers
            ],
            opening="Placeholder. Hello! I hear you have some questions about the contract?",
        )
    if schema is practice.Reply:
        return play(text)
    if schema is practice.Coaching:
        return coach(text)
    if schema is speech.Script:
        count = len(re.findall(r"^(?:high|medium) risk\.", text, re.MULTILINE))
        return speech.Script(
            text=f"\u0928\u092e\u0938\u094d\u0924\u0947\u0964 \u092f\u0939 \u090f\u0915 \u0928\u092e\u0942\u0928\u093e "
            f"\u0938\u0902\u0926\u0947\u0936 \u0939\u0948\u0964 \u0907\u0938 \u0915\u0949\u0928\u094d\u091f\u094d\u0930\u0948\u0915\u094d\u091f "
            f"\u092e\u0947\u0902 {count} \u091c\u094b\u0916\u093f\u092e \u092e\u093f\u0932\u0947\u0964"
        )
    if schema is agent.Check:
        return agent.Check(supported=True, corrected_answer="")
    if schema is review.DraftReview:
        text = " ".join(re.sub(r"<<page \d+>>", " ", text).split())
        found = [(c, risk, re.search(pattern, text)) for c, risk, pattern in CLAUSES]
        return review.DraftReview(
            findings=[
                {
                    "clause": clause,
                    "risk": risk,
                    "title": f"Placeholder title ({review.CHECKLIST[clause][0].lower()})",
                    "quote": match[0].strip(),
                    "why": "Placeholder. Gemini explains here what the clause means for you.",
                    "suggestion": "" if risk == "low" else "Placeholder. Gemini says here what to ask for.",
                    "wording": "" if risk == "low" else "Placeholder. Gemini writes a fairer clause here.",
                }
                for clause, risk, match in found
                if match
            ]
        )
    if schema is linked.DraftLinks:
        text = " ".join(re.sub(r"<<page \d+>>", " ", text).split())
        quotes = [match[0] for pattern in TOGETHER if (match := re.search(pattern, text))]
        link = {
            "risk": "high",
            "title": "Placeholder title (two clauses together)",
            "quotes": quotes,
            "why": "Placeholder. Gemini explains here what one clause does to the other.",
            "suggestion": "Placeholder. Gemini says here what to ask for.",
        }
        return linked.DraftLinks(links=[link] if len(quotes) == 2 else [])
    if schema is outline.DraftOutline:
        return read_outline(" ".join(text.split()))
    if schema is rules.DraftChecks:
        # Without a quote, each rule is shown as unclear.
        why = "Placeholder. Gemini says here whether the contract breaks this rule."
        numbers = range(1, rules.MAX_RULES + 1)
        return rules.DraftChecks(
            checks=[{"rule": n, "result": "met", "quote": "", "why": why} for n in numbers]
        )
    if schema is explain.Meanings:
        numbers = re.findall(r"^Clause (\d+)", text, re.MULTILINE)
        meaning = "Placeholder. Gemini explains this clause here in plain words."
        return explain.Meanings(clauses=[{"number": n, "meaning": meaning} for n in numbers])
    if schema is letters.Email:
        body = "Hello,\n\nPlaceholder. Gemini writes the email here, using the changes from the review."
        return letters.Email(subject="Placeholder: changes to the contract", body=f"{body}\n\nKind regards,")
    if schema is across.DraftRow:
        passages, question = text.split("</document>")
        sentences = re.split(r"(?<=\.)\s+", " ".join(passages.replace("<document>", "").split()))
        scores = bm25_scores(question, sentences)
        best = sentences[scores.index(max(scores))]
        return across.DraftRow(found=max(scores) > 0, answer="Placeholder answer", quote=best)
    numbers = [int(n) for n in re.findall(r"^Change (\d+)", text, re.MULTILINE)]
    return compare.Explanations(
        changes=[
            {
                "id": n,
                "title": f"Placeholder title {n}",
                "effect": "neutral",
                "risk": "medium",
                "why": "Placeholder. Gemini explains here what the change means for you.",
            }
            for n in numbers
        ]
    )


def choose_tools(question: str) -> list[tuple[str, dict]]:
    """A few fixed rules in place of the AI's own choice."""
    calls = [("search_contract", {"query": part}) for part in re.split(r",? and ", question)[:3]]
    if number := re.search(r"clause (\d+(?:\.\d+)*)", question, re.IGNORECASE):
        calls = [("read_clause", {"number": number[1]})]
    elif re.search(r"\b(when|date|deadline|due|expire)", question, re.IGNORECASE):
        calls = [("list_deadlines", {}), *calls[:1]]
    elif words := re.search(r"[\"\u201c](.+?)[\"\u201d]", question):
        calls = [("find_exact_words", {"words": words[1]})]
    return calls


class Structured:
    def __init__(self, schema):
        self.schema = schema

    def invoke(self, messages):
        time.sleep(1)
        parsed = reply(self.schema, messages[-1]["content"])
        return {"raw": AIMessageChunk(content=""), "parsed": parsed, "parsing_error": None}


class Model:
    def __init__(self, provider="google"):
        pass

    def with_structured_output(self, schema, include_raw, method=None):
        return Structured(schema)

    def bind_tools(self, tools, tool_choice=None):
        return self

    def stream(self, messages):
        """Asks for tools first, then quotes the closest sentence of the first two passages."""
        question = next(m for m in messages if isinstance(m, HumanMessage)).content
        found = "\n\n".join(m.content for m in messages if isinstance(m, ToolMessage))
        if not found:
            time.sleep(1)
            calls = [
                {"name": name, "args": json.dumps(arguments), "id": f"call-{i}", "index": i}
                for i, (name, arguments) in enumerate(choose_tools(question))
            ]
            yield AIMessageChunk(content="", tool_call_chunks=calls)
            return
        passages = dict(
            re.findall(r"^\[(\d+)\] \([^\n]*\)\n(.*?)(?=\n\n\[\d+\] \(|\Z)", found, re.DOTALL | re.MULTILINE)
        )
        text = "Placeholder answer, quoting the closest sentences:" if passages else NOT_FOUND
        for number, passage in list(passages.items())[:2]:
            sentences = re.split(r"(?<=\.)\s+", " ".join(passage.split()))
            scores = bm25_scores(question, sentences)
            text += f"\n\n{sentences[scores.index(max(scores))]} [{number}]"
        for word in re.findall(r"\S+\s*", text):
            time.sleep(0.04)
            yield AIMessageChunk(content=word)


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING)
    llm.chat_model = Model
    # So that the numbers on the website don't seem to be Gemini's.
    settings.MODELS["google"] = replace(settings.MODELS["google"], name="placeholder")
    settings.use_only("google")
    if sys.argv[1:] == ["worker"]:
        worker.main()
    db.migrate()
    store.index = lambda: index
    store.embed = lambda texts, kind: [[0.0]] * len(texts)
    store.search = search
    speech._sound = macos_voice
    port, host = (*sys.argv[1:], "127.0.0.1")[:2]
    uvicorn.run(app, host=host, port=int(port), log_level="warning")
