"""Celery application — broker Redis, beat schedules for platform tasks."""

import os

from celery import Celery
from celery.schedules import crontab
from kombu import Queue

from core.config import platform_settings

_fiscal_digest_hour = int(os.getenv("FISCAL_ALERT_DIGEST_HOUR", "8"))
_fleet_digest_hour = int(os.getenv("FLEET_DIGEST_HOUR", "19"))

# Production compose starts the worker with `-Q default,aade,sms,celery`.
# Celery's built-in default queue name is `celery`; tasks must publish to `default`.
CELERY_DEFAULT_QUEUE = "default"
CELERY_TASK_QUEUES = (
    Queue("default"),
    Queue("aade"),
    Queue("sms"),
)
CELERY_TASK_ROUTES = {
    "workers.tasks.transmit_aade_document": {"queue": "aade"},
    "workers.tasks.scan_pre_departure_sms": {"queue": "sms"},
}

celery_app = Celery(
    "aerostride",
    broker=platform_settings.celery_broker_url,
    backend=platform_settings.celery_result_backend,
    include=["workers.tasks"],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Europe/Athens",
    enable_utc=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_default_queue=CELERY_DEFAULT_QUEUE,
    task_queues=CELERY_TASK_QUEUES,
    task_routes=CELERY_TASK_ROUTES,
)

celery_app.conf.beat_schedule = {
    "pre-departure-sms": {
        "task": "workers.tasks.scan_pre_departure_sms",
        "schedule": crontab(minute="*/5"),
    },
    "trip-reminder-email": {
        "task": "workers.tasks.scan_trip_reminder_emails",
        "schedule": crontab(minute=5),
    },
    "abandoned-file-carts-recovery": {
        "task": "workers.tasks.scan_abandoned_file_carts",
        "schedule": crontab(minute="*/15"),
    },
    "abandoned-booking-recovery-postgres": {
        "task": "workers.tasks.scan_abandoned_bookings_all_tenants",
        "schedule": crontab(minute="5,35"),
    },
    "driver-stats-cache-refresh": {
        "task": "workers.tasks.refresh_all_driver_stats",
        "schedule": crontab(hour="*/6", minute=0),
    },
    "driver-document-expiry-alerts": {
        "task": "workers.tasks.alert_driver_document_expiry",
        "schedule": crontab(hour=8, minute=0),
    },
    "stripe-usage-metering": {
        "task": "workers.tasks.report_stripe_usage_all_tenants",
        "schedule": crontab(
            hour=platform_settings.usage_metering_cron_hour,
            minute=platform_settings.usage_metering_cron_minute,
        ),
    },
    "fiscal-failed-auto-retry": {
        "task": "workers.tasks.retry_failed_fiscal_receipts",
        "schedule": crontab(minute="10,25,40,55"),
    },
    "fiscal-stuck-recovery": {
        "task": "workers.tasks.recover_stuck_fiscal_receipts",
        "schedule": crontab(minute="*/10"),
    },
    "fiscal-pipeline-digest": {
        "task": "workers.tasks.send_fiscal_pipeline_alert_task",
        "schedule": crontab(hour=_fiscal_digest_hour, minute=0),
        "kwargs": {"kind": "digest"},
    },
    "fleet-daily-digest": {
        "task": "workers.tasks.send_fleet_digest_task",
        "schedule": crontab(hour=_fleet_digest_hour, minute=30),
    },
    "rental-upcoming-reminders": {
        "task": "workers.tasks.scan_rental_reminders",
        "schedule": crontab(minute="*/15"),
    },
}
