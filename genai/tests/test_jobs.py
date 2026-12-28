"""Background reviews, with a real Redis and a real message broker.

Set TEST_REDIS_URL and TEST_RABBITMQ_URL to run these. GitHub does, with RabbitMQ.
"""

import json
import os
import threading
import time

import pytest

from app import jobs, worker
from app.parsing import Page
from app.review import BATCH, DraftReview, Progress, review
from app.rules import DraftChecks, full_review

REAL = {"REDIS_URL": os.getenv("TEST_REDIS_URL"), "RABBITMQ_URL": os.getenv("TEST_RABBITMQ_URL")}
needs_both = pytest.mark.skipif(not all(REAL.values()), reason="needs TEST_REDIS_URL and TEST_RABBITMQ_URL")

CONTRACT = [
    Page("The fee may rise at any time. " + "x " * (BATCH // 2), 1),
    Page("Liability is unlimited.", 2),
]
ABOUT = {
    "user_id": "u1",
    "chat_id": "c1",
    "document_id": "d1",
    "side": "customer",
    "kind": "services",
    "language": "en",
}


def finding(quote, risk="high"):
    return {"clause": "payment", "risk": risk, "title": "t", "quote": quote, "why": "w", "suggestion": "s"}


@pytest.fixture
def reader(model):
    """Finds one problem on each page."""

    def read(messages):
        text = messages[1]["content"]
        quotes = [q for q in ("The fee may rise at any time.", "Liability is unlimited.") if q in text]
        return DraftReview(findings=[finding(q) for q in quotes])

    model.json[DraftReview] = read
    model.json[DraftChecks] = lambda messages: DraftChecks(checks=[])
    return model


@pytest.fixture
def services(monkeypatch):
    for name, value in REAL.items():
        monkeypatch.setenv(name, value)
    jobs.store.cache_clear()
    jobs.store().flushdb()
    connection = jobs.connect()
    channel = jobs.open_channel(connection)
    for queue in (jobs.REVIEWS, jobs.RESULTS):
        channel.queue_purge(queue)
    yield channel
    connection.close()
    jobs.store.cache_clear()


def result_of(channel, seconds=10):
    """The next message for the backend."""
    for _ in range(seconds * 20):
        _, _, body = channel.basic_get(jobs.RESULTS, auto_ack=True)
        if body:
            return json.loads(body)
        time.sleep(0.05)
    raise AssertionError("No result arrived")


@pytest.fixture
def working(services, reader):
    """A worker in another thread, which stops when the broker closes its connection."""
    stop = {}
    connect = jobs.connect

    def remember():
        stop["connection"] = connect()
        return stop["connection"]

    jobs.connect, before = remember, jobs.connect

    def serve():
        try:
            worker.serve()
        except Exception:  # noqa: BLE001, S110  closing the connection from outside ends it
            pass

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    while "connection" not in stop:
        time.sleep(0.01)
    jobs.connect = before
    yield
    stop["connection"].add_callback_threadsafe(stop["connection"].close)
    thread.join(5)


def test_parts_are_read_at_the_same_time_and_keep_their_order(reader):
    together = threading.Barrier(2, timeout=5)  # fails unless both parts are being read at once
    read = reader.json[DraftReview]

    def wait(messages):
        together.wait()
        return read(messages)

    reader.json[DraftReview] = wait
    heard = []
    from app.llm import Usage

    usage = Usage()
    progress = Progress(lambda *state: heard.append(state))
    result = review(CONTRACT, "customer", usage, read_together=False, progress=progress)
    assert [f["page"] for f in result["findings"]] == [1, 2]
    assert heard[0] == (0, 2, 0) and heard[-1] == (2, 2, 2)
    assert usage.as_dict()["calls"] == 2


def test_rules_and_checklist_add_up_to_one_bill(reader):
    from app.llm import Usage

    usage = Usage()
    result = full_review(CONTRACT, ["No unlimited liability"], "customer", usage)
    assert [r["result"] for r in result["rules"]] == ["not_covered"]
    assert usage.as_dict()["calls"] >= 4


@needs_both
class TestQueue:
    def test_a_review_goes_through_the_queue_and_reports_its_progress(self, services, working, api):
        updates = jobs.store().pubsub(ignore_subscribe_messages=True)
        updates.subscribe(jobs.CHANNEL)
        updates.get_message(timeout=1)  # that it is subscribed
        file = ("a.txt", b"The fee may rise at any time.")
        reply = api.post("/api/v1/contracts/review/jobs", files={"file": file}, data=ABOUT)
        assert reply.status_code == 202
        job = reply.json()["job"]
        message = result_of(services)
        assert (message["id"], message["chat_id"], message["user_id"]) == (job["id"], "c1", "u1")
        assert [f["quote"] for f in message["result"]["findings"]] == ["The fee may rise at any time."]
        assert message["metrics"]["calls"] >= 1
        seen = []
        while update := updates.get_message(timeout=0.2):
            seen.append(json.loads(update["data"]))
        assert seen[-1]["done"] == seen[-1]["total"] and seen[-1]["found"] == "1"
        assert {u["chat_id"] for u in seen} == {"c1"}

    def test_a_file_that_cannot_be_reviewed_never_reaches_the_queue(self, services, api):
        file = ("a.txt", b"x " * 300_000)
        reply = api.post("/api/v1/contracts/review/jobs", files={"file": file}, data=ABOUT)
        assert reply.status_code == 422 and "too long" in reply.json()["detail"]
        assert services.basic_get(jobs.REVIEWS)[0] is None

    def test_another_worker_carries_on_without_paying_twice(self, services, reader):
        job = jobs.submit(CONTRACT, [], **ABOUT)
        read = reader.json[DraftReview]

        def crash(messages):
            if "Liability" in messages[1]["content"]:
                raise SystemExit  # as when the computer goes away
            return read(messages)

        reader.json[DraftReview] = crash
        with pytest.raises(SystemExit):
            worker.work_on(job["id"])
        reader.json[DraftReview] = read
        reader.asked.clear()
        message = worker.work_on(job["id"])
        assert len(message["result"]["findings"]) == 2
        assert [schema for schema, _ in reader.asked].count(DraftReview) == 1

    def test_a_failure_is_reported_once_and_a_crashing_job_is_given_up(self, services, reader):
        job = jobs.submit(CONTRACT, [], **ABOUT)

        def fail(messages):
            raise RuntimeError("503")

        reader.json[DraftReview] = fail
        assert worker.work_on(job["id"])["failed"]
        jobs.store().hset(jobs.key(job["id"]), "attempts", worker.MAX_ATTEMPTS)
        reader.asked.clear()
        assert worker.work_on(job["id"])["failed"]
        assert reader.asked == []

    def test_deleting_the_contract_stops_the_review(self, services, reader):
        job = jobs.submit(CONTRACT, [], **ABOUT)
        read = reader.json[DraftReview]

        def delete_first(messages):
            jobs.store().delete(jobs.key(job["id"]), jobs.key(job["id"], ":work"))
            return read(messages)

        reader.json[DraftReview] = delete_first
        assert worker.work_on(job["id"]) is None
        assert not jobs.store().exists(jobs.key(job["id"]))
        assert worker.work_on(job["id"]) is None

    def test_nothing_stays_behind_when_the_queue_is_down(self, services, monkeypatch, api):
        monkeypatch.setenv("RABBITMQ_URL", "amqp://127.0.0.1:1")
        file = ("a.txt", b"The fee may rise at any time.")
        reply = api.post("/api/v1/contracts/review/jobs", files={"file": file}, data=ABOUT)
        assert reply.status_code == 503
        assert jobs.store().keys("review-job:*") == []
