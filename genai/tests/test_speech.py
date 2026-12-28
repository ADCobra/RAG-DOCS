import base64
import io

import httpx
import numpy
import pytest
import soundfile

from app import speech
from app.speech import Script

FINDING = {
    "clause": "deposit",
    "label": "Deposit",
    "risk": "high",
    "title": "t",
    "quote": "q",
    "why": "w",
    "suggestion": "s",
}
BODY = {
    "findings": [FINDING, FINDING | {"risk": "low", "title": "harmless"}],
    "side": "customer",
    "kind": "rental",
}


@pytest.fixture
def google(monkeypatch):
    """Google's speech service, with two seconds of silence."""
    sound = io.BytesIO()
    soundfile.write(sound, numpy.zeros(48000), 24000, format="WAV")
    asked = []

    def post(url, headers, json, timeout):
        asked.append(json)
        part = {"type": "audio", "data": base64.b64encode(sound.getvalue()).decode()}
        steps = [{"type": "model_output", "content": [part]}]
        return httpx.Response(200, json={"steps": steps}, request=httpx.Request("POST", url))

    monkeypatch.setattr(speech.httpx, "post", post)
    return asked


def test_a_voice_note_whatsapp_accepts(api, model, google):
    model.json[Script] = lambda messages: Script(text="Call 98765 43210 about the deposit.")
    done = api.post("/api/v1/contracts/spoken", json=BODY).json()
    note = base64.b64decode(done["result"]["audio"])
    assert note[:4] == b"OggS" and b"OpusHead" in note[:100]
    assert soundfile.info(io.BytesIO(note)).channels == 1
    assert done["result"]["text"].endswith(speech.CLOSING["hi"])
    assert done["metrics"]["cost_usd"] > 2 * 25 * 18 / 1e6
    assert "98765" not in str(google)
    assert "harmless" not in model.asked[0][1][1]["content"]


def test_the_text_still_arrives_without_a_voice(api, model, monkeypatch):
    def fail(*args, **kwargs):
        raise httpx.ConnectError("no")

    monkeypatch.setattr(speech.httpx, "post", fail)
    model.json[Script] = lambda messages: Script(text="Be careful.")
    result = api.post("/api/v1/contracts/spoken", json=BODY).json()["result"]
    assert result["audio"] is None and result["text"].startswith("Be careful.")
