"""Reviews that run in the background.

A long contract takes minutes with a real model, and hosting services cut off a
request that takes that long. So the review goes into a RabbitMQ queue, and
app/worker.py picks it up. RabbitMQ keeps the job until a worker says that it
is finished, so a worker that crashes loses nothing.

Redis holds what is only needed while a job runs: the text, how far it is, and
the replies so far, which let another worker carry on instead of starting (and
paying) again. Everything there disappears by itself after some hours, and the
backend removes it at once when the user deletes the contract.
"""

import json
import os
from dataclasses import asdict
from functools import lru_cache
from uuid import uuid4

import pika
import redis

from app.parsing import Page

REVIEWS, RESULTS = "reviews", "review-results"
CHANNEL = "review-progress"
KEEP = 6 * 60 * 60  # seconds

# Writes only when the job still exists, so a deleted contract doesn't come back.
UPDATE = """
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('HSET', KEYS[1], unpack(ARGV))
return 1
"""


class Gone(Exception):
    """The contract was deleted while its review was running."""


@lru_cache
def store() -> redis.Redis:
    return redis.Redis.from_url(os.environ["REDIS_URL"], decode_responses=True)


def connect() -> pika.BlockingConnection:
    return pika.BlockingConnection(pika.URLParameters(os.environ["RABBITMQ_URL"]))


def open_channel(connection: pika.BlockingConnection):
    channel = connection.channel()
    channel.confirm_delivery()  # publishing fails loudly when the broker didn't store the message
    for queue in (REVIEWS, RESULTS):
        channel.queue_declare(queue, durable=True)
    return channel


def publish(channel, queue: str, message: dict) -> None:
    lasting = pika.BasicProperties(
        content_type="application/json", delivery_mode=pika.DeliveryMode.Persistent
    )
    channel.basic_publish("", queue, json.dumps(message), lasting, mandatory=True)


def key(job_id: str, part: str = "") -> str:
    return f"review-job:{job_id}{part}"


def submit(pages: list[Page], rules: list[str], **about: str) -> dict:
    job = {"id": uuid4().hex, "state": "waiting", "done": 0, "total": 0, "found": 0, **about}
    work = {"pages": [asdict(page) for page in pages], "rules": rules}
    mine, of_chat = key(job["id"]), f"chat-jobs:{about['chat_id']}"
    with store().pipeline() as pipe:
        pipe.hset(mine, mapping=job).expire(mine, KEEP)
        pipe.set(key(job["id"], ":work"), json.dumps(work), ex=KEEP)
        pipe.sadd(of_chat, job["id"]).expire(of_chat, KEEP)
        pipe.execute()
    try:
        connection = connect()
        try:
            publish(open_channel(connection), REVIEWS, {"id": job["id"]})
        finally:
            connection.close()
    except Exception:
        store().delete(mine, key(job["id"], ":work"))
        raise
    return job


def update(job_id: str, **changes) -> None:
    """Save how far a job is and tell every backend, which tells the user's browser."""
    pairs = [str(value) for pair in changes.items() for value in pair]
    if not store().eval(UPDATE, 1, key(job_id), *pairs):
        raise Gone
    store().publish(CHANNEL, json.dumps(store().hgetall(key(job_id))))


class SavedReplies:
    """The AI's replies so far, for a worker that has to take over."""

    def __init__(self, job_id: str):
        self.job, self.replies = key(job_id), key(job_id, ":replies")

    def get(self, name: str) -> str | None:
        return store().hget(self.replies, name)

    def set(self, name: str, reply: str) -> None:
        if store().exists(self.job):
            store().hset(self.replies, name, reply)
            store().expire(self.replies, KEEP)
