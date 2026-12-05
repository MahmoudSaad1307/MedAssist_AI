"""SSRF-safe outbound HTTP client helpers for untrusted/admin document URLs."""
from __future__ import annotations

import ipaddress
import os
import socket
from typing import Iterable, Optional
from urllib.parse import urlparse

import httpx

from core.errors import AppError
from core.settings import load_settings


def _allowed_hosts() -> Optional[set[str]]:
    raw = os.getenv("KNOWLEDGE_ALLOWED_HOSTS", "").strip()
    if not raw:
        return None
    hosts = {h.strip().lower() for h in raw.split(",") if h.strip()}
    return hosts or None


def _is_disallowed_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_safe_url(url: str, *, allow_http_in_non_prod: bool = True) -> str:
    """Validate URL scheme, host allowlist, and resolved IP addresses against SSRF."""
    candidate = (url or "").strip()
    parsed = urlparse(candidate)
    scheme = parsed.scheme.lower()
    settings = load_settings()

    if settings.env == "production":
        allowed_schemes = ("https",)
    elif allow_http_in_non_prod:
        allowed_schemes = ("https", "http")
    else:
        allowed_schemes = ("https",)

    if scheme not in allowed_schemes or not parsed.hostname:
        raise AppError(400, "INVALID_INPUT", "Unsupported or unsafe URL scheme")

    hostname = parsed.hostname.lower().rstrip(".")
    if hostname in {"localhost", "metadata.google.internal"} or hostname.endswith(".local"):
        raise AppError(400, "INVALID_INPUT", "Target host is not permitted")

    allowlist = _allowed_hosts()
    if allowlist is not None and hostname not in allowlist:
        raise AppError(400, "INVALID_INPUT", f"Host '{hostname}' is not in KNOWLEDGE_ALLOWED_HOSTS")

    # Direct IP literal check
    try:
        ipaddress.ip_address(hostname)
        if _is_disallowed_ip(hostname):
            raise AppError(400, "INVALID_INPUT", "Private or internal IP addresses are not permitted")
        return candidate
    except ValueError:
        pass

    # Resolve DNS and verify all returned addresses are public routable IPs
    try:
        port = parsed.port or (443 if scheme == "https" else 80)
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise AppError(400, "INVALID_INPUT", f"Could not resolve host '{hostname}'") from exc

    resolved_ips = {info[4][0] for info in infos if info and len(info) >= 5 and info[4]}
    if not resolved_ips:
        raise AppError(400, "INVALID_INPUT", f"Could not resolve host '{hostname}'")
    for ip_str in resolved_ips:
        if _is_disallowed_ip(ip_str):
            raise AppError(400, "INVALID_INPUT", "Target host resolves to a restricted network address")

    return candidate


def safe_head_or_probe(url: str, *, timeout: float = 10.0) -> bool:
    """Safely check if a validated remote URL exists without following arbitrary redirects."""
    try:
        safe_url = validate_safe_url(url)
    except AppError:
        return False

    try:
        with httpx.Client(timeout=timeout, follow_redirects=False) as client:
            resp = client.head(safe_url)
            if resp.status_code == 405:
                resp = client.get(safe_url, headers={"Range": "bytes=0-0"})
            if resp.status_code in (301, 302, 303, 307, 308):
                loc = resp.headers.get("location")
                if not loc:
                    return False
                validate_safe_url(loc)
                resp = client.head(loc)
            return resp.status_code < 400
    except (httpx.HTTPError, AppError):
        return False


def safe_download_bytes(url: str, *, max_bytes: int, timeout: float = 30.0) -> bytes:
    """Safely download remote URL bytes with SSRF validation, no unvalidated redirects, and size cap."""
    current_url = validate_safe_url(url)
    with httpx.Client(timeout=timeout, follow_redirects=False) as client:
        for _ in range(3):
            with client.stream("GET", current_url) as resp:
                if resp.status_code in (301, 302, 303, 307, 308):
                    loc = resp.headers.get("location")
                    if not loc:
                        raise AppError(400, "INVALID_INPUT", "Invalid redirect from remote URL")
                    current_url = validate_safe_url(loc)
                    continue
                if resp.status_code >= 400:
                    raise AppError(400, "INVALID_INPUT", f"Download failed (HTTP {resp.status_code})")
                content_len = resp.headers.get("content-length")
                if content_len and content_len.isdigit() and int(content_len) > max_bytes:
                    raise AppError(400, "INVALID_INPUT", "Remote file exceeds maximum allowed size")
                buf = bytearray()
                for chunk in resp.iter_bytes():
                    buf.extend(chunk)
                    if len(buf) > max_bytes:
                        raise AppError(400, "INVALID_INPUT", "Remote file exceeds maximum allowed size")
                return bytes(buf)
    raise AppError(400, "INVALID_INPUT", "Too many redirects while downloading file")
