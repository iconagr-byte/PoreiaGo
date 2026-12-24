"""Append-only audit log for payment admin actions (JSON file)."""

from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timezone
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_DATA_DIR = Path(os.getenv("POREIAGO_DATA_DIR") or os.getenv("AEROSTRIDE_DATA_DIR") or Path(__file__).resolve().parent)
_AUDIT_FILE = _DATA_DIR / "payment_audit.json"

FISCAL_AUDIT_ACTIONS = frozenset({
    "fiscal_receipt_issued",
    "fiscal_receipt_failed",
    "fiscal_receipt_retry",
    "fiscal_manual_issue",
    "fiscal_credit_note_queued",
    "fiscal_credit_note_issued",
})

PAYMENT_AUDIT_ACTION_LABELS: dict[str, str] = {
    "bank_deposit_confirmed": "Επιβεβαίωση κατάθεσης",
    "cash_payment_recorded": "Καταχώρηση μετρητών",
    "fiscal_receipt_issued": "Έκδοση φορολογικής απόδειξης",
    "fiscal_receipt_failed": "Αποτυχία φορολογικής",
    "fiscal_receipt_retry": "Επανάληψη έκδοσης",
    "fiscal_manual_issue": "Χειροκίνητη έκδοση",
    "fiscal_credit_note_queued": "Πιστωτικό — ουρά",
    "fiscal_credit_note_issued": "Πιστωτικό — εκδόθηκε",
}


def _read_all() -> list[dict[str, Any]]:
    if not _AUDIT_FILE.exists():
        return []
    try:
        raw = json.loads(_AUDIT_FILE.read_text(encoding="utf-8"))
        return raw if isinstance(raw, list) else []
    except (json.JSONDecodeError, OSError, TypeError):
        logger.exception("ALERT payment audit log could not be read path=%s", _AUDIT_FILE)
        return []


def append_payment_audit(
    *,
    action: str,
    booking_id: str,
    amount_eur: float | None = None,
    reference: str | None = None,
    actor_id: str | None = None,
    detail: str | None = None,
    metadata: dict[str, Any] | None = None,
    tenant_id: str | None = None,
) -> dict[str, Any]:
    entry = {
        "id": uuid.uuid4().hex[:16],
        "at": datetime.now(timezone.utc).isoformat(),
        "action": action,
        "booking_id": booking_id,
        "amount_eur": amount_eur,
        "reference": reference,
        "actor_id": actor_id,
        "detail": detail,
        "metadata": metadata or {},
        "tenant_id": str(tenant_id).strip() if tenant_id else None,
    }
    rows = _read_all()
    rows.insert(0, entry)
    try:
        _AUDIT_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = _AUDIT_FILE.with_suffix(".json.tmp")
        tmp_path.write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp_path.replace(_AUDIT_FILE)
    except OSError:
        logger.exception(
            "ALERT payment audit write failed action=%s booking=%s path=%s",
            action,
            booking_id,
            _AUDIT_FILE,
        )
    return entry


def list_payment_audit(*, limit: int = 50, tenant_id: str | None = None) -> list[dict[str, Any]]:
    limit = max(1, min(limit, 200))
    rows = _read_all()
    tid = str(tenant_id).strip() if tenant_id else ""
    if tid:
        rows = [
            row
            for row in rows
            if not row.get("tenant_id") or str(row.get("tenant_id")) == tid
        ]
    return rows[:limit]


def filter_payment_audit(
    rows: list[dict[str, Any]],
    *,
    fiscal_only: bool = False,
    actions: set[str] | frozenset[str] | None = None,
) -> list[dict[str, Any]]:
    if actions:
        allowed = set(actions)
        return [row for row in rows if row.get("action") in allowed]
    if fiscal_only:
        return [row for row in rows if row.get("action") in FISCAL_AUDIT_ACTIONS]
    return list(rows)


def payment_audit_action_label(action: str | None) -> str:
    if not action:
        return ""
    return PAYMENT_AUDIT_ACTION_LABELS.get(action, action)


def serialize_payment_audit_csv(rows: list[dict[str, Any]]) -> bytes:
    import csv
    import io

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "Ημ/νία UTC",
        "Ενέργεια",
        "Κράτηση",
        "Ποσό EUR",
        "Αναφορά",
        "Λεπτομέρεια",
        "MARK",
        "Πάροχος",
        "Invoice ID",
        "Actor ID",
    ])
    for row in rows:
        meta = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
        writer.writerow([
            row.get("at") or "",
            payment_audit_action_label(str(row.get("action") or "")),
            row.get("booking_id") or "",
            row.get("amount_eur") if row.get("amount_eur") is not None else "",
            row.get("reference") or "",
            row.get("detail") or "",
            meta.get("mark") or "",
            meta.get("provider") or "",
            meta.get("invoice_id") or "",
            row.get("actor_id") or "",
        ])
    return ("\ufeff" + buffer.getvalue()).encode("utf-8")
