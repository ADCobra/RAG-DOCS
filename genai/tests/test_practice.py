from app.practice import Brief, Coaching, Reply

FINDINGS = [
    {
        "clause": c,
        "label": c,
        "risk": risk,
        "title": f"T {c}",
        "quote": f"Q {c}",
        "page": 1,
        "suggestion": f"Ask {c}",
    }
    for c, risk in [("renewal", "medium"), ("liability", "high"), ("payment", "low")]
]
ABOUT = {"document_id": "d1", "side": "customer", "kind": "rental", "language": "en", "level": "normal"}
LIMIT = "Will accept 60 days"


def start(api, model):
    model.json[Brief] = lambda messages: Brief(
        character="A busy landlord",
        opening="Hello!",
        stances=[{"number": n, "wants": "Money", "limit": LIMIT} for n in (1, 2)],
    )
    response = api.post("/api/v1/practice/start", json=ABOUT | {"findings": FINDINGS})
    assert response.status_code == 200, response.text
    return response.json()["result"]


def talk(started, *texts):
    messages = [{"role": "other", "text": started["message"]}]
    messages += [{"role": "user", "text": text} for text in texts]
    return ABOUT | {"brief": started["brief"], "points": started["points"], "messages": messages}


def test_the_worst_points_are_on_the_table(api, model):
    started = start(api, model)
    assert [p["label"] for p in started["points"]] == ["liability", "renewal"]
    assert LIMIT not in str(started["points"]) + started["message"]


def test_an_agreed_point_stays_agreed(api, model):
    started = start(api, model)
    states = iter(["agreed", "moving"])
    model.json[Reply] = lambda messages: Reply(
        message="Fine.", points=[{"number": 1, "status": next(states), "terms": "60 days"}]
    )
    request = talk(started, "60 days?")
    first = api.post("/api/v1/practice/answer", json=request).json()["result"]
    assert [p["status"] for p in first["points"]] == ["agreed", "open"]
    second = api.post("/api/v1/practice/answer", json=request | {"points": first["points"]}).json()["result"]
    assert second["points"][0]["status"] == "agreed"
    assert LIMIT in model.asked[-1][1][0]["content"]


def test_the_score_needs_agreement_and_the_users_own_words(api, model):
    started = start(api, model)
    started["points"][0] |= {"status": "agreed", "terms": "60 days"}

    def skill(name, quote):
        return {"skill": name, "shown": True, "quote": quote, "advice": "a"}

    model.json[Coaching] = lambda messages: Coaching(
        outcomes=[{"number": n, "won": "all", "comment": "c"} for n in (1, 2)],
        skills=[
            skill("specific", "I need 60 days of notice"),
            skill("reason", "I never said this at all"),
            skill("calm", "Hello!"),  # the other side said it
        ],
        summary="s",
        better_line="b",
    )
    request = talk(started, "I need 60 days of notice, please.")
    result = api.post("/api/v1/practice/finish", json=request).json()["result"]
    assert [r["won"] for r in result["results"]] == ["all", "nothing"]
    assert (result["for_result"], result["for_skills"], result["score"]) == (30, 8, 38)
    assert [s["skill"] for s in result["skills"] if s["shown"]] == ["specific"]
    assert len(result["skills"]) == 5
    assert result["results"][0]["limit"] == LIMIT


def test_a_talk_can_not_go_on_forever(api, model):
    request = talk(start(api, model), *["More?"] * 30)
    assert api.post("/api/v1/practice/answer", json=request).status_code == 422
