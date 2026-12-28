"""Save a real review of the sample contract, so that the demo opens at once and can't fail.

    uv run python -m samples.save

Everything the app can say about the sample is asked of the real AI, one time,
and written to frontend/src/data/sample.json. The site then shows it without a
server, a login or any AI quota, marked with the date and the model. It needs
about 80 requests. Placeholder replies can't end up in it, because it refuses to
start without both keys. Run it again after changing the sample or the prompts.
"""

import json
import os
import sys
import uuid
from datetime import UTC, datetime
from hashlib import sha256
from itertools import product
from pathlib import Path

from app import db, records, settings, store
from app.agent import answer_steps
from app.compare import compare
from app.explain import explain_clauses
from app.kinds import KINDS
from app.law import check_law
from app.letters import draft_email
from app.llm import Usage
from app.normal import normal
from app.outline import outline
from app.parsing import read_pages, split_pages
from app.review import review
from app.schemas import AskRequest
from eval.run import wait_until_indexed, with_retry
from samples.build import render

HERE = Path(__file__).parent
SAVED = HERE.parent.parent / "frontend" / "src" / "data" / "sample.json"

CHAT = "sample"
DOCUMENTS = {"v1": "cloud-services-agreement-v1", "v2": "cloud-services-agreement-v2"}
VIEWS = list(product(("customer", "supplier"), ("en", "hi")))
QUESTIONS = [
    "How can I end this contract early?",
    "What happens if something goes wrong, and who pays?",
    "How do the liability limits differ between the two versions?",
]


def source(document: str) -> str:
    return (HERE / f"{DOCUMENTS[document]}.md").read_text()


def fingerprints() -> dict[str, str]:
    """Shows whether the sample has changed since it was saved."""
    return {document: sha256(source(document).encode()).hexdigest() for document in DOCUMENTS}


def complete(work, check) -> dict:
    """The app shows a partial result when one request fails. A saved one has to be whole."""

    def attempt():
        result = work()
        if not check(result):
            raise RuntimeError("500: part of the result is missing")
        return result

    return with_retry(attempt)


def save_analyses(files: dict[str, bytes]) -> list[dict]:
    pages = {document: read_pages(f"{document}.pdf", content) for document, content in files.items()}
    usage, saved = Usage.about(*pages.values()), []

    def add(kind: str, documents: list[str], result: dict, side=None, language="en") -> dict:
        saved.append(
            {
                "_id": f"saved-{len(saved) + 1}",
                "chatId": CHAT,
                "kind": kind,
                "documentIds": documents,
                **({"side": side} if side else {}),
                "language": language,
                "result": result,
            }
        )
        print(f"{len(saved)}. {kind} {' and '.join(documents)} {side or ''} {language}")
        return result

    for document in DOCUMENTS:
        result = add("outline", [document], with_retry(lambda d=document: outline(pages[d], usage)))
    kind = result["kind"]
    for side, language in VIEWS:
        about = (side, usage, kind, language)
        for document, text in pages.items():
            found = complete(lambda t=text, a=about: review(t, *a), lambda r: r["read_together"])
            compared = normal(text, kind, found["findings"])
            add("review", [document], {**found, "rules": [], "normal": compared}, side, language)
            add("law", [document], with_retry(lambda t=text, a=about: check_law(t, *a)), side, language)
            worst = [f for f in found["findings"] if f["risk"] != "low"]
            if worst:
                email = with_retry(lambda w=worst, s=side: draft_email(w, s, usage, kind))
                add("email", [document], email, side, language)
            clauses = complete(
                lambda t=text, a=about: explain_clauses(t, *a), lambda r: all(c["meaning"] for c in r)
            )
            add("explain", [document], {"clauses": clauses}, side, language)
        changes = complete(
            lambda a=about: compare(pages["v1"], pages["v2"], *a),
            lambda r: all("why" in c for c in r["changes"]),
        )
        add("compare", ["v1", "v2"], changes, side, language)
    return saved


def save_answers(files: dict[str, bytes], outlines: dict[str, dict]) -> list[dict]:
    chat_id = f"sample-{uuid.uuid4().hex[:8]}"
    saved = []
    try:
        count = 0
        for position, (document, content) in enumerate(files.items()):
            name = f"{DOCUMENTS[document]}.pdf"
            pages = read_pages(name, content)
            chunks = split_pages(pages)
            count += len(chunks)
            about = {"chat_id": chat_id, "user_id": "sample", "file_name": name}
            store.add_chunks(chunks, document_id=document, **about)
            records.save_contract(pages, document_id=f"{chat_id}-{document}", position=position, **about)
            records.save_outline(f"{chat_id}-{document}", outlines[document])
        wait_until_indexed(chat_id, count)
        for question in QUESTIONS:
            request = AskRequest(chat_id=chat_id, question=question)
            done = complete(
                lambda r=request: list(answer_steps(r))[-1],
                lambda d: d["verdict"] in ("supported", "corrected"),
            )
            for cited in done["sources"]:
                cited["document_id"] = cited["document_id"].removeprefix(f"{chat_id}-")
            about = {key: done[key] for key in ("sources", "steps", "verdict")}
            for role, content, extra in (
                ("user", question, {}),
                ("assistant", done["answer"], {"metadata": about}),
            ):
                message = {
                    "_id": f"message-{len(saved) + 1}",
                    "chatId": CHAT,
                    "role": role,
                    "content": content,
                }
                saved.append(message | extra)
            print("answered:", question)
    finally:
        store.delete_where("chat_id", chat_id)
        records.delete_contracts("chat_id", chat_id)
    return saved


def save() -> dict:
    db.migrate()
    settings.use_only("google")
    files = {document: render(source(document)) for document in DOCUMENTS}
    analyses = save_analyses(files)
    outlines = {a["documentIds"][0]: a["result"] for a in analyses if a["kind"] == "outline"}
    return {
        "savedOn": datetime.now(UTC).date().isoformat(),
        "model": settings.MODELS["google"].name,
        "fingerprints": fingerprints(),
        "chat": {
            "_id": CHAT,
            "title": "Sample: cloud services",
            "kind": analyses[0]["result"]["kind"],
            "documents": [
                {"_id": document, "name": f"{name}.pdf", "scannedPages": 0}
                for document, name in DOCUMENTS.items()
            ],
        },
        "analyses": analyses,
        "messages": save_answers(files, outlines),
    }


def main() -> int:
    if missing := [key for key in ("PINECONE_API_KEY", "GOOGLE_API_KEY") if not os.getenv(key)]:
        print(f"Add {' and '.join(missing)} to genai/.env first. Nothing was saved.")
        return 1
    saved = save()
    assert saved["chat"]["kind"] in KINDS
    SAVED.write_text(json.dumps(saved, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(
        f"Saved {len(saved['analyses'])} results and {len(QUESTIONS)} answers. Rebuild the frontend to show them."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
