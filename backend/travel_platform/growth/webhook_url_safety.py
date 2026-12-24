"""SSRF protection for admin-registered partner outbound webhook URLs."""

from __future__ import annotations

import ipaddress
import logging
import socket
from urllib.parse import urlparse

from travel_platform.growth.webhook_signing import is_production_env

logger = logging.getLogger(__name__)

_BLOCKED_HOSTS = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "metadata",
        "metadata.google.internal",
        "metadata.goog",
        "kubernetes",
        "kubernetes.default",
        "kubernetes.default.svc",
    }
)

_METADATA_IPS = frozenset(
    {
        ipaddress.ip_address("169.254.169.254"),
        ipaddress.ip_address("169.254.170.2"),
        ipaddress.ip_address("fd00:ec2::254"),
    }
)


class UnsafeWebhookUrlError(ValueError):
    """Raised when a partner webhook URL is not safe to call."""


def _is_blocked_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if ip in _METADATA_IPS:
        return True
    if ip.is_loopback or ip.is_private or ip.is_link_local or ip.is_multicast:
        return True
    if ip.is_reserved or ip.is_unspecified:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return _is_blocked_ip(ip.ipv4_mapped)
    return False


def _resolve_host_ips(hostname: str) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    try:
        literal = ipaddress.ip_address(hostname)
        return [literal]
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(hostname, None)
    except socket.gaierror as exc:
        raise UnsafeWebhookUrlError(f"Webhook host could not be resolved: {hostname}") from exc

    ips: list[ipaddress.IPv4Address | ipaddress.IPv6Address] = []
    for info in infos:
        addr = info[4][0]
        try:
            ips.append(ipaddress.ip_address(addr))
        except ValueError:
            continue
    if not ips:
        raise UnsafeWebhookUrlError(f"Webhook host resolved to no addresses: {hostname}")
    return ips


def validate_partner_webhook_url(url: str, *, production: bool | None = None) -> str:
    """
    Validate an outbound partner webhook URL.

    Production requires https://. Loopback, RFC1918, link-local, and cloud
    metadata targets are always rejected.
    """
    raw = str(url or "").strip()
    if not raw:
        raise UnsafeWebhookUrlError("Webhook URL is required")

    parsed = urlparse(raw)
    prod = is_production_env() if production is None else production
    scheme = (parsed.scheme or "").lower()
    if prod:
        if scheme != "https":
            raise UnsafeWebhookUrlError("Partner webhook URLs must use https:// in production")
    elif scheme not in ("https", "http"):
        raise UnsafeWebhookUrlError("Partner webhook URLs must use http:// or https://")

    if parsed.username or parsed.password:
        raise UnsafeWebhookUrlError("Webhook URLs must not include credentials")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise UnsafeWebhookUrlError("Webhook URL is missing a host")
    if hostname in _BLOCKED_HOSTS or hostname.endswith(".localhost"):
        raise UnsafeWebhookUrlError(f"Webhook host is not allowed: {hostname}")
    if hostname.endswith(".internal") or hostname.endswith(".local"):
        raise UnsafeWebhookUrlError(f"Webhook host is not allowed: {hostname}")

    for ip in _resolve_host_ips(hostname):
        if _is_blocked_ip(ip):
            raise UnsafeWebhookUrlError(
                f"Webhook host resolves to a blocked address ({ip})"
            )

    return raw
