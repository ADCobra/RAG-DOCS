"""Draft an email that asks the other side for changes."""

from pydantic import BaseModel, Field

from app.guard import SAFETY, fence
from app.kinds import KINDS, KindName, Side
from app.llm import Usage, ask_json


class Email(BaseModel):
    subject: str
    body: str = Field(description="Plain text with blank lines between paragraphs")


PROMPT = """Write a short, friendly and firm email from {side} to the other party, asking for changes before signing.
Start with "Hello," and end with "Kind regards," and nothing after it, because the sender adds their name.
Take the requested changes from the list, most important first. For each, name the clause and say what to change and why, in at most two sentences.
Do not threaten, do not mention software or AI, and do not add requests that are not in the list.
Write in English.
{safety}
"""


def _quotes(finding: dict) -> str:
    return " And: ".join([finding["quote"], *(place["quote"] for place in finding.get("also", []))])


def draft_email(findings: list[dict], side: Side, usage: Usage, kind: KindName = "services") -> dict:
    wanted = "\n\n".join(
        f"{n}. {f['label']}\nContract says: {_quotes(f)}\nAsk for: {f['suggestion']}\nWording: {f['wording']}"
        for n, f in enumerate(findings, start=1)
    )
    prompt = PROMPT.format(side=KINDS[kind].side(side), safety=SAFETY)
    messages = [{"role": "system", "content": prompt}, {"role": "user", "content": fence(wanted)}]
    return ask_json(Email, messages, usage).model_dump()
