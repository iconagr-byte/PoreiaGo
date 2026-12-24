"""Partner webhook signing secret resolution."""

from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

DEV_WEBHOOK_SECRET = "dev-webhook-secret"


def is_production_env() -> bool:
    return (os.getenv("ENVIRONMENT") or "development").strip().lower() in ("production", "prod")


def resolve_partner_webhook_secret() -> str:
    """
    Return the partner webhook HMAC secret.

    Production refuses the hardcoded ``dev-webhook-secret`` fallback and requires
    WEBHOOK_SIGNING_SECRET (or platform settings) to be configured.
    """
    secret = (os.getenv("WEBHOOK_SIGNING_SECRET") or "").strip()
    if not secret:
        try:
            from core.config import platform_settings

            secret = str(platform_settings.webhook_signing_secret or "").strip()
        except Exception:
            secret = ""

    if is_production_env():
        if not secret or secret == DEV_WEBHOOK_SECRET:
            logger.error(
                "ALERT partner webhook signing secret missing or default in production"
            )
            raise RuntimeError(
                "WEBHOOK_SIGNING_SECRET must be configured in production "
                "(refusing default dev-webhook-secret)"
            )
        return secret

    return secret or DEV_WEBHOOK_SECRET
