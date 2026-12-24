"""Production Celery worker must consume the queues tasks are published to."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PROD_COMPOSE = REPO_ROOT / "deploy" / "docker-compose.prod.yml"


def _compose_worker_queues(compose_text: str) -> set[str]:
    match = re.search(
        r"celery\s+-A\s+workers\.celery_app\s+worker\b[^\n]*-Q\s+([A-Za-z0-9_,]+)",
        compose_text,
    )
    if not match:
        raise AssertionError("prod compose worker command is missing -Q queues")
    return {part.strip() for part in match.group(1).split(",") if part.strip()}


def _task_queue(celery_app, task_name: str) -> str:
    routes = celery_app.conf.task_routes or {}
    route = routes.get(task_name) if isinstance(routes, dict) else None
    if isinstance(route, dict) and route.get("queue"):
        return str(route["queue"])
    return str(celery_app.conf.task_default_queue or "celery")


class ProdCeleryQueueAlignmentTests(unittest.TestCase):
    def test_prod_compose_worker_consumes_configured_task_queues(self):
        from workers.celery_app import celery_app

        compose_text = PROD_COMPOSE.read_text(encoding="utf-8")
        worker_queues = _compose_worker_queues(compose_text)

        configured = {str(celery_app.conf.task_default_queue or "celery")}
        declared = celery_app.conf.task_queues or ()
        for queue in declared:
            name = getattr(queue, "name", None) or str(queue)
            configured.add(str(name))

        routes = celery_app.conf.task_routes or {}
        if isinstance(routes, dict):
            for route in routes.values():
                if isinstance(route, dict) and route.get("queue"):
                    configured.add(str(route["queue"]))

        missing = configured - worker_queues
        self.assertFalse(
            missing,
            f"prod worker -Q {sorted(worker_queues)} does not consume {sorted(missing)}",
        )

        beat = celery_app.conf.beat_schedule or {}
        for entry in beat.values():
            task_name = entry.get("task")
            self.assertTrue(task_name, "beat entry missing task name")
            queue = _task_queue(celery_app, task_name)
            self.assertIn(
                queue,
                worker_queues,
                f"beat task {task_name} publishes to {queue!r}, not consumed by prod worker",
            )

        for fiscal_task in (
            "workers.tasks.process_fiscal_receipt",
            "workers.tasks.retry_failed_fiscal_receipts",
            "workers.tasks.recover_stuck_fiscal_receipts",
        ):
            queue = _task_queue(celery_app, fiscal_task)
            self.assertIn(queue, worker_queues)
            self.assertNotEqual(
                queue,
                "celery",
                "fiscal tasks must not use Celery's builtin default queue in production",
            )


if __name__ == "__main__":
    unittest.main()
