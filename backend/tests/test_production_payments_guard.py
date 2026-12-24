"""Step 1 production guard + fiscal encryption key hardening."""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from travel_platform.compliance.fiscal_secrets import (
    DEV_FISCAL_FALLBACK_KEY,
    decrypt_fiscal_secret,
    encrypt_fiscal_secret,
)


def _strong_prod_env(**overrides: str) -> dict[str, str]:
    env = {
        "ENVIRONMENT": "production",
        "AUTH_JWT_SECRET": "x" * 40,
        "TICKET_JWT_SECRET": "y" * 40,
        "TICKET_SIGNING_SECRET": "ticket-hmac-" + ("s" * 32),
        "TELEMETRY_DEVICE_KEYS": "prod-device-key-abc123",
        "DATABASE_URL": "postgresql+asyncpg://u:real-strong-pass@db/x",
        "ADMIN_AUTH_DISABLED": "0",
        "RENT_DEMO_FLEET": "false",
        "ALLOW_NATIVE_RENT_DEMO": "0",
        "EMAIL_ENCRYPTION_KEY": "email-enc-key-" + ("z" * 24),
        "BILLING_DEMO_MODE": "false",
        "AADE_MODE": "stub",
    }
    env.update(overrides)
    return env


class ProductionPaymentsGuardTests(unittest.TestCase):
    def test_unconfigured_stripe_and_stub_aade_still_boot(self):
        from app.core.production_guard import collect_production_boot_errors

        self.assertEqual(collect_production_boot_errors(environ=_strong_prod_env()), [])

    def test_refuses_stripe_test_keys_when_configured(self):
        from app.core.production_guard import collect_production_boot_errors

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(
                STRIPE_SECRET_KEY="sk_test_not_for_prod",
                STRIPE_WEBHOOK_SECRET="whsec_live",
            )
        )
        self.assertTrue(any("sk_test_" in e for e in errs))

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(STRIPE_PUBLISHABLE_KEY="pk_test_not_for_prod")
        )
        self.assertTrue(any("pk_test_" in e for e in errs))

    def test_requires_stripe_webhook_secret_when_stripe_key_set(self):
        from app.core.production_guard import collect_production_boot_errors

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(STRIPE_SECRET_KEY="sk_live_ok_for_prod")
        )
        self.assertTrue(any("STRIPE_WEBHOOK_SECRET" in e for e in errs))

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(
                STRIPE_SECRET_KEY="sk_live_ok_for_prod",
                STRIPE_WEBHOOK_SECRET="whsec_live",
            )
        )
        self.assertEqual(errs, [])

    def test_requires_aade_webhook_secret_when_not_stub(self):
        from app.core.production_guard import collect_production_boot_errors

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(AADE_MODE="production")
        )
        self.assertTrue(any("AADE_WEBHOOK_SECRET" in e for e in errs))

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(
                AADE_MODE="production",
                AADE_WEBHOOK_SECRET="aade-webhook-secret",
            )
        )
        self.assertEqual(errs, [])

    def test_refuses_hardcoded_fiscal_fallback_key(self):
        from app.core.production_guard import collect_production_boot_errors

        errs = collect_production_boot_errors(
            environ=_strong_prod_env(FISCAL_ENCRYPTION_KEY=DEV_FISCAL_FALLBACK_KEY)
        )
        self.assertTrue(any("FISCAL_ENCRYPTION_KEY" in e for e in errs))


class FiscalSecretsProductionTests(unittest.TestCase):
    def test_dev_fallback_still_works_outside_production(self):
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "development",
                "FISCAL_ENCRYPTION_KEY": "",
                "EMAIL_ENCRYPTION_KEY": "",
                "AUTH_JWT_SECRET": "",
            },
            clear=False,
        ):
            token = encrypt_fiscal_secret("provider-secret")
            self.assertEqual(decrypt_fiscal_secret(token[4:]), "provider-secret")

    def test_production_refuses_hardcoded_fallback_when_no_real_key(self):
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "production",
                "FISCAL_ENCRYPTION_KEY": "",
                "EMAIL_ENCRYPTION_KEY": "",
                "AUTH_JWT_SECRET": "",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                encrypt_fiscal_secret("provider-secret")

    def test_production_refuses_explicit_dev_fallback_key_without_other_secrets(self):
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "production",
                "FISCAL_ENCRYPTION_KEY": DEV_FISCAL_FALLBACK_KEY,
                "EMAIL_ENCRYPTION_KEY": "",
                "AUTH_JWT_SECRET": "",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                encrypt_fiscal_secret("provider-secret")

    def test_production_falls_back_to_email_encryption_key(self):
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "production",
                "FISCAL_ENCRYPTION_KEY": "",
                "EMAIL_ENCRYPTION_KEY": "email-enc-key-" + ("z" * 24),
                "AUTH_JWT_SECRET": "",
            },
            clear=False,
        ):
            token = encrypt_fiscal_secret("provider-secret")
            self.assertEqual(decrypt_fiscal_secret(token[4:]), "provider-secret")

    def test_production_accepts_explicit_fiscal_key(self):
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "production",
                "FISCAL_ENCRYPTION_KEY": "fiscal-enc-key-" + ("k" * 24),
            },
            clear=False,
        ):
            token = encrypt_fiscal_secret("provider-secret")
            self.assertEqual(decrypt_fiscal_secret(token[4:]), "provider-secret")


if __name__ == "__main__":
    unittest.main()
