"""Tenant fiscal provider settings — stored in tenants.settings_json.fiscal."""

from __future__ import annotations

import json
from copy import deepcopy
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditAction
from app.models.tenant import Tenant
from app.services.audit_service import AuditService
from travel_platform.compliance.fiscal_secrets import encrypt_fiscal_secret

DEFAULT_FISCAL_SETTINGS: dict[str, Any] = {
    "provider": "native_aade",
    "issuer_vat": "",
    "series_retail": "ΑΠΥ",
    "series_invoice": "ΤΠΥ",
    "series_credit_retail": "ΠΛΣ",
    "series_credit_invoice": "ΠΛΤ",
    "prosvasis": {
        "api_url": "https://go.s1cloud.net",
        "app_id": "",
        "series_retail": 7001,
        "series_invoice": 7021,
        "branch": 1000,
        "default_trdr": 1,
        "service_mtrl_code": "",
        "payment_codes": {
            "cash": "1001",
            "credit_card": "1003",
            "bank_transfer": "1005",
        },
    },
    "epsilon": {
        "smart_url": "https://epsilonsmart.epsilonnet.gr/",
        "retail_item_code": "",
        "wholesale_item_code": "",
    },
    "softone": {
        "api_url": "https://einvoice.s1ecos.gr",
        "issuer_name": "",
        "branch_code": 0,
        "item_code": "",
    },
    "impact": {
        "api_url": "https://einvoiceapi.impact.gr",
        "issuer_name": "",
        "branch_code": 0,
        "item_code": "",
    },
}

def _parse_settings(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


def _deep_merge(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(base)
    for key, value in patch.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def _is_secret_configured(blob: str | None) -> bool:
    return bool(blob and str(blob).strip())


def _mask_provider_block(block: dict[str, Any] | None, *, secret_keys: tuple[str, ...]) -> dict[str, Any]:
    data = dict(block or {})
    # Never return a secret, encrypted or (legacy) plaintext: only whether it is set.
    public = {k: v for k, v in data.items() if not k.endswith("_enc") and k not in secret_keys}
    for secret_key in secret_keys:
        enc_key = f"{secret_key}_enc" if not secret_key.endswith("_enc") else secret_key
        public[f"{secret_key}_configured"] = _is_secret_configured(data.get(enc_key) or data.get(secret_key))
    return public


def _mask_epsilon_block(block: dict[str, Any] | None) -> dict[str, Any]:
    """Mask JWT / subscription secrets, including the legacy plaintext bearer_token fallback."""
    data = dict(block or {})
    secret_keys = (
        "jwt",
        "jwt_enc",
        "bearer_token",
        "bearer_token_enc",
        "subscription_key",
        "subscription_key_enc",
    )
    public = {k: v for k, v in data.items() if k not in secret_keys and not str(k).endswith("_enc")}
    public["jwt_configured"] = _is_secret_configured(
        data.get("jwt_enc")
        or data.get("jwt")
        or data.get("bearer_token_enc")
        or data.get("bearer_token")
    )
    public["subscription_key_configured"] = _is_secret_configured(
        data.get("subscription_key_enc") or data.get("subscription_key")
    )
    return public


def _migrate_epsilon_secrets(block: dict[str, Any]) -> dict[str, Any]:
    """Encrypt leftover plaintext JWT / subscription_key / legacy bearer_token."""
    out = dict(block)
    jwt_plain = str(out.pop("jwt", "") or "").strip()
    bearer_plain = str(out.pop("bearer_token", "") or "").strip()
    sub_plain = str(out.pop("subscription_key", "") or "").strip()
    if jwt_plain:
        out["jwt_enc"] = encrypt_fiscal_secret(jwt_plain)
    elif bearer_plain and not out.get("jwt_enc"):
        out["jwt_enc"] = encrypt_fiscal_secret(bearer_plain)
    if bearer_plain and not out.get("bearer_token_enc"):
        # Keep an encrypted copy of the legacy field so load_tenant_fiscal_config can still read it.
        out["bearer_token_enc"] = encrypt_fiscal_secret(bearer_plain)
    if sub_plain:
        out["subscription_key_enc"] = encrypt_fiscal_secret(sub_plain)
    out.pop("jwt", None)
    out.pop("bearer_token", None)
    out.pop("subscription_key", None)
    return out


def fiscal_settings_public_view(fiscal: dict[str, Any]) -> dict[str, Any]:
    merged = _deep_merge(DEFAULT_FISCAL_SETTINGS, fiscal)
    return {
        "provider": merged.get("provider", "native_aade"),
        "issuer_vat": merged.get("issuer_vat", ""),
        "series_retail": merged.get("series_retail", "ΑΠΥ"),
        "series_invoice": merged.get("series_invoice", "ΤΠΥ"),
        "series_credit_retail": merged.get("series_credit_retail", "ΠΛΣ"),
        "series_credit_invoice": merged.get("series_credit_invoice", "ΠΛΤ"),
        "prosvasis": _mask_provider_block(
            merged.get("prosvasis"),
            secret_keys=("s1code", "bearer_token"),
        ),
        "epsilon": _mask_epsilon_block(merged.get("epsilon")),
        "softone": _mask_provider_block(
            merged.get("softone"),
            secret_keys=("api_key",),
        ),
        "impact": _mask_provider_block(
            merged.get("impact"),
            secret_keys=("api_key",),
        ),
    }


def _encrypt_secret_fields(provider_block: dict[str, Any], mapping: dict[str, str]) -> dict[str, Any]:
    out = dict(provider_block)
    for plain_key, enc_key in mapping.items():
        value = out.pop(plain_key, None)
        if value is None:
            continue
        text = str(value).strip()
        if text:
            out[enc_key] = encrypt_fiscal_secret(text)
            out.pop(enc_key.replace("_enc", ""), None)
    return out


class TenantFiscalSettingsService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._audit = AuditService(session)

    async def get_settings(self, tenant_id: UUID) -> dict[str, Any]:
        tenant = await self._get_tenant(tenant_id)
        settings = _parse_settings(tenant.settings_json)
        fiscal = settings.get("fiscal") if isinstance(settings.get("fiscal"), dict) else {}
        view = fiscal_settings_public_view(fiscal)
        view["storage_source"] = "postgres"
        view["tenant_slug"] = tenant.slug
        return view

    async def update_settings(
        self,
        tenant_id: UUID,
        patch: dict[str, Any],
        *,
        actor_email: str | None = None,
    ) -> dict[str, Any]:
        tenant = await self._get_tenant(tenant_id)
        settings = _parse_settings(tenant.settings_json)
        current = settings.get("fiscal") if isinstance(settings.get("fiscal"), dict) else {}
        merged = _deep_merge(DEFAULT_FISCAL_SETTINGS, current)

        if patch.get("provider") is not None:
            merged["provider"] = str(patch["provider"])
        for key in (
            "issuer_vat",
            "series_retail",
            "series_invoice",
            "series_credit_retail",
            "series_credit_invoice",
        ):
            if patch.get(key) is not None:
                merged[key] = patch[key]

        prosvasis_patch = patch.get("prosvasis")
        if isinstance(prosvasis_patch, dict):
            block = dict(merged.get("prosvasis") or {})
            block.update({k: v for k, v in prosvasis_patch.items() if k not in ("s1code", "bearer_token")})
            block = _encrypt_secret_fields(
                {**block, **{k: prosvasis_patch[k] for k in ("s1code", "bearer_token") if k in prosvasis_patch}},
                {"s1code": "s1code_enc", "bearer_token": "bearer_token_enc"},
            )
            merged["prosvasis"] = block

        epsilon_patch = patch.get("epsilon")
        block = dict(merged.get("epsilon") or {})
        if isinstance(epsilon_patch, dict):
            block.update(
                {
                    k: v
                    for k, v in epsilon_patch.items()
                    if k not in ("jwt", "subscription_key", "bearer_token")
                }
            )
            block = _encrypt_secret_fields(
                {**block, **{k: epsilon_patch[k] for k in ("jwt", "subscription_key") if k in epsilon_patch}},
                {"jwt": "jwt_enc", "subscription_key": "subscription_key_enc"},
            )
        merged["epsilon"] = _migrate_epsilon_secrets(block)

        for provider_key in ("softone", "impact"):
            provider_patch = patch.get(provider_key)
            if not isinstance(provider_patch, dict):
                continue
            block = dict(merged.get(provider_key) or {})
            block.update({k: v for k, v in provider_patch.items() if k != "api_key"})
            block = _encrypt_secret_fields(
                {**block, **({"api_key": provider_patch["api_key"]} if "api_key" in provider_patch else {})},
                {"api_key": "api_key_enc"},
            )
            merged[provider_key] = block

        settings["fiscal"] = merged
        tenant.settings_json = json.dumps(settings, ensure_ascii=False)
        await self._session.flush()
        await self._audit.record(
            tenant_id=tenant_id,
            actor_id=None,
            actor_email=actor_email or "tenant_admin",
            action=AuditAction.UPDATE,
            resource_type="fiscal_settings",
            resource_id=str(tenant_id),
            detail="Updated tenant fiscal provider settings",
        )
        return await self.get_settings(tenant_id)

    async def _get_tenant(self, tenant_id: UUID) -> Tenant:
        result = await self._session.execute(select(Tenant).where(Tenant.id == tenant_id))
        tenant = result.scalar_one_or_none()
        if not tenant:
            raise ValueError("Tenant not found")
        return tenant
