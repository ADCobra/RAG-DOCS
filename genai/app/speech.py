"""Say the result of a review out loud, as a voice note for WhatsApp.

First the AI turns the findings into a short script that is easy to follow by
ear, and then Gemini's speech model reads it. WhatsApp only shows a voice note
as one when it is Opus sound in an Ogg file, so the sound is converted here.
"""

import base64
import io
import logging
import os

import httpx
import soundfile
from pydantic import BaseModel, Field

from app import settings
from app.guard import SAFETY, fence
from app.kinds import KINDS, KindName, Language, Side
from app.llm import Usage, ask_json
from app.privacy import PLACEHOLDER

logger = logging.getLogger(__name__)

URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
TOKENS_A_SECOND = 25  # how Google counts sound
MOST_FINDINGS = 5

SPEAK = {
    "en": "Write simple, everyday English.",
    "hi": "Write simple, everyday Hindi in Devanagari script, the way people talk. Common English words such as "
    "\u0928\u094b\u091f\u093f\u0938 or \u0921\u093f\u092a\u0949\u091c\u093c\u093f\u091f are fine.",
}
CLOSING = {
    "en": "This was made by an AI and is not legal advice.",
    "hi": "\u092f\u0939 \u091c\u093e\u0928\u0915\u093e\u0930\u0940 AI \u0928\u0947 \u0924\u0948\u092f\u093e\u0930 "
    "\u0915\u0940 \u0939\u0948, \u092f\u0939 \u0915\u093e\u0928\u0942\u0928\u0940 \u0938\u0932\u093e\u0939 "
    "\u0928\u0939\u0940\u0902 \u0939\u0948\u0964",
}


class Script(BaseModel):
    text: str = Field(description="What to say, as plain sentences")


PROMPT = """You record a voice note for {side}, who sent a photo of a contract and may not read well.
Say what is risky in it, worst first, and what to ask for before signing.
At most 130 words. Short sentences that are easy to follow by ear. No lists, no symbols and no clause numbers.
Never say a person's name, a phone number, an address or an identity number.
Only say what is in the findings below. If there are none, say that nothing risky was found and that they should still read it.
{language}
{safety}
"""


def write_script(findings: list[dict], side: Side, usage: Usage, kind: KindName, language: Language) -> str:
    worst = [f for f in findings if f["risk"] != "low"][:MOST_FINDINGS]
    listed = "\n\n".join(
        f"{f['risk']} risk. {f['label']}: {f['title']}\n{f['why']}\nAsk for: {f['suggestion']}" for f in worst
    )
    prompt = PROMPT.format(side=KINDS[kind].side(side), language=SPEAK[language], safety=SAFETY)
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": fence(listed or "No findings.")},
    ]
    return f"{ask_json(Script, messages, usage).text.strip()} {CLOSING[language]}"


def _sound(text: str) -> bytes:
    """The text as spoken by Gemini, in a WAV file."""
    said = {
        "type": "text",
        "text": text,
        "annotations": [{"type": "speech_metadata", "style": "calm, clear and friendly"}],
    }
    response = httpx.post(
        URL,
        headers={"x-goog-api-key": os.getenv("GOOGLE_API_KEY", "")},
        json={
            "model": settings.SPEECH_MODEL,
            "input": [{"type": "user_input", "content": [said]}],
            "response_format": {"type": "audio"},
            "generation_config": {"speech_config": [{"voice": settings.SPEECH_VOICE}]},
        },
        timeout=90,
    )
    response.raise_for_status()
    for step in response.json().get("steps", []):
        for part in step.get("content", []):
            if part.get("type") == "audio":
                return base64.b64decode(part["data"])
    raise ValueError("The speech model sent no sound")


def as_voice_note(sound: bytes) -> tuple[bytes, float]:
    """The sound as Opus in an Ogg file with one channel, and how many seconds it lasts."""
    samples, rate = soundfile.read(io.BytesIO(sound), always_2d=True)
    note = io.BytesIO()
    soundfile.write(note, samples.mean(axis=1), rate, format="OGG", subtype="OPUS")
    return note.getvalue(), len(samples) / rate


def say(text: str, usage: Usage) -> bytes | None:
    """A voice note, or None when it could not be made: the text alone is still worth sending."""
    # The script went through ask_json, which put real details back. They must not leave from here either.
    safe = PLACEHOLDER.sub("", usage.mask.hide(text))
    try:
        note, seconds = as_voice_note(_sound(safe))
    except Exception:
        logger.exception("The voice note could not be made")
        return None
    usage.speech_usd += seconds * TOKENS_A_SECOND * settings.SPEECH_PRICE / 1e6
    return note
