"""Admin session revocation, token version, and MFA opt-in helpers."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from uuid import UUID

os.environ.setdefault("AUTH_JWT_SECRET", "test-admin-password-reset-secret-32chars!!")

from travel_platform.settings import admin_session_store as store


class AdminSessionStoreTests(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory()
        store.reset_admin_session_store_for_tests(Path(self._tmpdir.name) / "admin_sessions.json")
        self.uid = "11111111-1111-1111-1111-111111111111"

    def tearDown(self):
        self._tmpdir.cleanup()

    def test_legacy_token_without_sid_stays_valid_until_bump(self):
        store.assert_access_token_active({"sub": self.uid})
        store.bump_token_version(self.uid)
        with self.assertRaises(store.SessionRevoked):
            store.assert_access_token_active({"sub": self.uid})

    def test_session_revoke_rejects_bound_jwt(self):
        session = store.open_session(
            user_id=self.uid,
            tenant_id="22222222-2222-2222-2222-222222222222",
            email="admin@example.com",
            ip="203.0.113.9",
            user_agent="Mozilla/5.0 Chrome/120.0.0.0",
            method="password",
        )
        payload = {"sub": self.uid, "sid": session["id"], "tv": session["token_version"]}
        store.assert_access_token_active(payload)
        self.assertTrue(store.revoke_session(user_id=self.uid, session_id=session["id"]))
        with self.assertRaises(store.SessionRevoked):
            store.assert_access_token_active(payload)

    def test_logout_all_bumps_version_and_lists_only_active(self):
        a = store.open_session(user_id=self.uid, tenant_id="t1", method="password")
        b = store.open_session(user_id=self.uid, tenant_id="t1", method="google")
        self.assertEqual(len(store.list_active_sessions(user_id=self.uid)), 2)
        store.revoke_all_sessions(user_id=self.uid)
        version = store.bump_token_version(self.uid)
        self.assertEqual(store.list_active_sessions(user_id=self.uid), [])
        with self.assertRaises(store.SessionRevoked):
            store.assert_access_token_active({"sub": self.uid, "sid": a["id"], "tv": 0})
        with self.assertRaises(store.SessionRevoked):
            store.assert_access_token_active({"sub": self.uid, "sid": b["id"], "tv": version})

    def test_backup_code_is_one_shot(self):
        pepper = "pepper"
        digest = store.hash_backup_code("ABCD1234", pepper=pepper)
        store.set_backup_code_hashes(self.uid, [digest])
        self.assertTrue(store.consume_backup_code(self.uid, "abcd1234", pepper=pepper))
        self.assertFalse(store.consume_backup_code(self.uid, "ABCD1234", pepper=pepper))
        self.assertEqual(store.backup_codes_remaining(self.uid), 0)

    def test_security_events_are_user_scoped(self):
        store.append_security_event(user_id=self.uid, kind="password_change", ip="1.1.1.1")
        store.append_security_event(user_id="other", kind="login")
        rows = store.list_security_events(user_id=self.uid)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["kind"], "password_change")


class AdminPasswordPolicyTests(unittest.TestCase):
    def test_strength_and_policy(self):
        from app.services.admin_security_service import password_strength
        from travel_platform.settings.admin_password_reset import validate_new_admin_password

        weak = password_strength("abc")
        self.assertEqual(weak["label"], "weak")
        strong = password_strength("KaloPass12!")
        self.assertIn(strong["label"], {"fair", "strong"})
        with self.assertRaises(ValueError):
            validate_new_admin_password("short")
        self.assertEqual(validate_new_admin_password("OfficePass1"), "OfficePass1")


class AdminMfaOptInTests(unittest.TestCase):
    def test_mfa_required_error_is_distinct(self):
        from app.services.auth_service import MfaRequiredError

        err = MfaRequiredError("MFA code required")
        self.assertIsInstance(err, ValueError)

    def test_verify_user_mfa_accepts_totp(self):
        import pyotp
        from types import SimpleNamespace

        from app.services.admin_security_service import verify_user_mfa
        from app.services.mfa_service import MfaService

        from app.core.config import get_settings

        get_settings.cache_clear()
        pepper = get_settings().auth_jwt_secret or os.environ["AUTH_JWT_SECRET"]
        secret = pyotp.random_base32()
        user = SimpleNamespace(
            id=UUID("11111111-1111-1111-1111-111111111111"),
            mfa_enabled=True,
            mfa_secret_encrypted=MfaService.encrypt_secret_for_storage(
                secret,
                pepper=pepper,
            ),
        )
        code = pyotp.TOTP(secret).now()
        self.assertTrue(verify_user_mfa(user, code))
        self.assertFalse(verify_user_mfa(user, "000000"))


if __name__ == "__main__":
    unittest.main()
