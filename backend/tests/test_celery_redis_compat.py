"""Celery Redis transport must accept the installed redis-py version."""

from __future__ import annotations

import unittest
from pathlib import Path


REQUIREMENTS = Path(__file__).resolve().parents[1] / "requirements.txt"


class CeleryRedisCompatTests(unittest.TestCase):
    def test_requirements_pin_compatible_kombu_and_redis(self):
        text = REQUIREMENTS.read_text(encoding="utf-8")
        self.assertIn("redis==5.0.3", text)
        self.assertIn("celery[redis]==5.4.0", text)
        self.assertIn("kombu==5.6.2", text)

    def test_kombu_redis_transport_accepts_installed_redis(self):
        from types import SimpleNamespace

        from kombu.transport.redis import Channel

        client_cls = Channel._get_client(SimpleNamespace(global_keyprefix=None))
        self.assertTrue(callable(client_cls))

    def test_celery_and_redis_imports(self):
        import redis
        import redis.asyncio as aioredis
        from workers.celery_app import celery_app

        self.assertTrue(hasattr(redis, "from_url"))
        self.assertTrue(hasattr(aioredis, "from_url"))
        self.assertEqual(celery_app.main, "aerostride")


if __name__ == "__main__":
    unittest.main()
