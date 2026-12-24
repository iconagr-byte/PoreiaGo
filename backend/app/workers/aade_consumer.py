"""
Legacy Redis-list AADE consumer.

Fiscal transmission is owned by Celery (`process_fiscal_receipt` and
`transmit_aade_document`). This process must not call `transmit_submission`,
or a second worker can double-issue the same Prosvasis / AADE document.

If leftover messages remain on `saas:aade:queue`, they are re-dispatched to
Celery and never transmitted here.

    python -m app.workers.aade_consumer
"""

from __future__ import annotations

import asyncio
import json
import logging

import redis.asyncio as aioredis

from app.core.config import get_settings

logger = logging.getLogger(__name__)


async def process_message(raw: str) -> None:
    data = json.loads(raw)
    submission_id = data.get("submission_id")
    logger.warning(
        "ALERT leftover AADE Redis-list job ignored by retired consumer "
        "submission=%s tenant=%s — Celery is the fiscal transmitter",
        submission_id,
        data.get("tenant_id"),
    )
    try:
        from workers.tasks import transmit_aade_document

        transmit_aade_document.delay(
            {
                "tenant_id": data["tenant_id"],
                "booking_id": data["booking_id"],
                "idempotency_key": data.get("idempotency_key") or f"legacy-{submission_id}",
                "payload": data.get("payload") or {},
            }
        )
    except Exception:
        logger.exception(
            "ALERT could not re-dispatch leftover AADE Redis job submission=%s",
            submission_id,
        )


async def run_consumer() -> None:
    settings = get_settings()
    r = aioredis.from_url(settings.redis_url, decode_responses=True)
    logger.warning(
        "Legacy AADE Redis consumer listening on %s — jobs are re-dispatched to Celery, not transmitted here",
        settings.aade_queue_key,
    )
    while True:
        item = await r.blpop(settings.aade_queue_key, timeout=5)
        if not item:
            await asyncio.sleep(0.1)
            continue
        _, raw = item
        await process_message(raw)


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_consumer())


if __name__ == "__main__":
    main()
