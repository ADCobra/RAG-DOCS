"""Takes reviews from the queue and works on them.

    uv run python -m app.worker

Run as many as you like: RabbitMQ shares the jobs out. The connection is only
used by the main thread, which also keeps it alive. The reviews themselves run
in other threads and hand their result back.
"""

import json
import logging
import os
import time
from concurrent.futures import ThreadPoolExecutor

import pika.exceptions

from app import jobs
from app.llm import Usage
from app.parsing import Page
from app.review import Progress
from app.rules import full_review

logger = logging.getLogger(__name__)

AT_ONCE = int(os.getenv("REVIEWS_AT_ONCE") or 4)
MAX_ATTEMPTS = 3


def work_on(job_id: str) -> dict | None:
    """The message with the result for the backend, or None when nobody wants it any more."""
    store = jobs.store()
    job, work = store.hgetall(jobs.key(job_id)), store.get(jobs.key(job_id, ":work"))
    if not job or not work:
        return None
    message = {k: job[k] for k in ("id", "user_id", "chat_id", "document_id", "side", "language")}
    # Counted before the work starts, so that a contract that crashes the worker can't do it forever.
    attempt = store.hincrby(jobs.key(job_id), "attempts", 1)
    if attempt > MAX_ATTEMPTS:
        logger.error("Job %s stopped the worker %d times, so it is given up", job_id, MAX_ATTEMPTS)
        return message | {"failed": True}
    try:
        jobs.update(job_id, state="running")
        work = json.loads(work)
        pages = [Page(**page) for page in work["pages"]]
        started, usage = time.perf_counter(), Usage.about(pages)
        result = full_review(
            pages,
            work["rules"],
            job["side"],
            usage,
            job["kind"],
            job["language"],
            Progress(lambda done, total, found: jobs.update(job_id, done=done, total=total, found=found)),
            jobs.SavedReplies(job_id),
        )
        total_ms = round((time.perf_counter() - started) * 1000)
        return message | {"result": result, "metrics": {"total_ms": total_ms, **usage.as_dict()}}
    except jobs.Gone:
        return None
    except Exception:
        logger.exception("Job %s failed", job_id)
        return message | {"failed": True}


def handle(connection, channel, tag: int, job_id: str) -> None:
    message = work_on(job_id)

    def finish() -> None:
        # Stored before the job is ticked off. If this stops in between, the job runs again; it is never lost.
        if message:
            jobs.publish(channel, jobs.RESULTS, message)
        channel.basic_ack(tag)

    connection.add_callback_threadsafe(finish)


def serve() -> None:
    connection = jobs.connect()
    channel = jobs.open_channel(connection)
    channel.basic_qos(prefetch_count=AT_ONCE)
    pool = ThreadPoolExecutor(AT_ONCE)
    channel.basic_consume(
        jobs.REVIEWS,
        lambda ch, method, _, body: pool.submit(
            handle, connection, ch, method.delivery_tag, json.loads(body)["id"]
        ),
    )
    logger.info("Waiting for reviews, %d at a time", AT_ONCE)
    try:
        channel.start_consuming()
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    logging.getLogger("pika").setLevel(logging.WARNING)
    while True:
        try:
            serve()
        except pika.exceptions.AMQPError as error:
            logger.warning("Lost the queue, trying again in 3 seconds: %r", error)
            time.sleep(3)


if __name__ == "__main__":
    main()
