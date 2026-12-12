"""Object storage client with dual private (PHI) and public (knowledge) Supabase buckets."""
from __future__ import annotations

import json
import logging
import os
from typing import Dict, Tuple

import httpx

from core.errors import AppError
from core.settings import load_settings

log = logging.getLogger("medassist.storage")

_GATEWAY_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE_STORE_DIR = os.path.join(_GATEWAY_ROOT, "file_store")
os.makedirs(FILE_STORE_DIR, exist_ok=True)


def _is_phi_path(clean_path: str) -> bool:
    return clean_path.startswith(("documents/", "audio/"))


def _bucket_for_path(clean_path: str) -> str:
    settings = load_settings()
    fallback_bucket = settings.supabase_storage_bucket or "medassist-files"
    if _is_phi_path(clean_path):
        return (os.getenv("SUPABASE_PHI_BUCKET") or "").strip() or fallback_bucket
    return (os.getenv("SUPABASE_PUBLIC_BUCKET") or "").strip() or fallback_bucket


def _supabase_config(clean_path: str = "") -> Tuple[str, str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = _bucket_for_path(clean_path) if clean_path else (os.getenv("SUPABASE_STORAGE_BUCKET", "medassist-files").strip() or "medassist-files")
    return url, key, bucket


def is_supabase_storage_enabled() -> bool:
    if os.getenv("MEDASSIST_STORAGE_MODE", "auto") == "memory":
        return False
    url, key, _ = _supabase_config()
    return bool(url and key)


def _supabase_error_detail(resp: httpx.Response) -> str:
    """Extract a concise, secret-free error detail from a failed Supabase Storage response."""
    detail = ""
    try:
        payload = resp.json()
        if isinstance(payload, dict):
            parts = [str(payload.get(k)).strip() for k in ("error", "message") if payload.get(k)]
            detail = ": ".join(dict.fromkeys(p for p in parts if p))
    except Exception:
        detail = ""
    if not detail:
        raw = (resp.text or "").strip().replace("\n", " ")
        detail = raw[:180]
    return detail


def _supabase_error(resp: httpx.Response, code: str, prefix: str) -> AppError:
    detail = _supabase_error_detail(resp)
    log.warning("%s (status=%s, detail=%s)", prefix, resp.status_code, detail or "none")
    msg = f"{prefix} ({resp.status_code}: {detail})" if detail else f"{prefix} ({resp.status_code})"
    return AppError(502, code, msg)


async def upload_object(object_path: str, data: bytes, content_type: str) -> Dict[str, str]:
    """Upload bytes to Supabase (private PHI bucket vs public bucket) or local fallback.

    PHI paths (documents/, audio/) never expose public Supabase bucket URLs; they return
    authenticated gateway endpoints.
    """
    clean_path = object_path.lstrip("/")
    gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
    auth_gateway_url = f"{gateway_base}/api/files/raw/{clean_path}"

    if is_supabase_storage_enabled():
        supa_url, supa_key, bucket = _supabase_config(clean_path)
        upload_url = f"{supa_url}/storage/v1/object/{bucket}/{clean_path}"
        headers = {
            "Authorization": f"Bearer {supa_key}",
            "apikey": supa_key,
            "Content-Type": content_type or "application/octet-stream",
            "x-upsert": "true",
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(upload_url, content=data, headers=headers)
            if resp.status_code in (400, 404) and bucket != (load_settings().supabase_storage_bucket or "medassist-files"):
                fallback_bucket = load_settings().supabase_storage_bucket or "medassist-files"
                fallback_url = f"{supa_url}/storage/v1/object/{fallback_bucket}/{clean_path}"
                resp_fb = await client.post(fallback_url, content=data, headers=headers)
                if resp_fb.status_code < 400:
                    resp = resp_fb
                    bucket = fallback_bucket
        if resp.status_code >= 400:
            raise _supabase_error(resp, "STORAGE_UPLOAD_FAILED", "Supabase Storage upload failed")
        resolved_url = (
            auth_gateway_url
            if _is_phi_path(clean_path)
            else f"{supa_url}/storage/v1/object/public/{bucket}/{clean_path}"
        )
        return {
            "storage_backend": "supabase",
            "bucket": bucket,
            "object_path": clean_path,
            "public_url": resolved_url,
        }

    # Local / test storage fallback
    disk_path = os.path.abspath(os.path.join(FILE_STORE_DIR, clean_path))
    if not disk_path.startswith(os.path.abspath(FILE_STORE_DIR)):
        raise AppError(400, "INVALID_INPUT", "Invalid storage object path")
    os.makedirs(os.path.dirname(disk_path), exist_ok=True)
    with open(disk_path, "wb") as f:
        f.write(data)
    with open(f"{disk_path}.meta.json", "w", encoding="utf-8") as mf:
        json.dump({"content_type": content_type or "application/octet-stream"}, mf)

    return {
        "storage_backend": "local",
        "bucket": "local",
        "object_path": clean_path,
        "public_url": auth_gateway_url,
    }


async def download_object(object_path: str) -> Tuple[bytes, str]:
    """Download raw bytes and Content-Type from the appropriate bucket or local fallback."""
    clean_path = object_path.lstrip("/")
    if is_supabase_storage_enabled():
        supa_url, supa_key, bucket = _supabase_config(clean_path)
        fetch_url = f"{supa_url}/storage/v1/object/{bucket}/{clean_path}"
        headers = {
            "Authorization": f"Bearer {supa_key}",
            "apikey": supa_key,
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(fetch_url, headers=headers)
            if resp.status_code in (400, 404) and bucket != (load_settings().supabase_storage_bucket or "medassist-files"):
                fallback_bucket = load_settings().supabase_storage_bucket or "medassist-files"
                fallback_url = f"{supa_url}/storage/v1/object/{fallback_bucket}/{clean_path}"
                resp_fb = await client.get(fallback_url, headers=headers)
                if resp_fb.status_code < 400:
                    resp = resp_fb
        if resp.status_code == 404:
            raise AppError(404, "FILE_NOT_FOUND", "Stored file not found")
        if resp.status_code >= 400:
            raise _supabase_error(resp, "STORAGE_FETCH_FAILED", "Supabase Storage fetch failed")
        return resp.content, resp.headers.get("content-type", "application/octet-stream")

    disk_path = os.path.abspath(os.path.join(FILE_STORE_DIR, clean_path))
    if not disk_path.startswith(os.path.abspath(FILE_STORE_DIR)) or not os.path.exists(disk_path):
        raise AppError(404, "FILE_NOT_FOUND", "Stored file not found")
    content_type = "application/octet-stream"
    meta_path = f"{disk_path}.meta.json"
    if os.path.exists(meta_path):
        with open(meta_path, "r", encoding="utf-8") as mf:
            content_type = json.load(mf).get("content_type", content_type)
    with open(disk_path, "rb") as f:
        return f.read(), content_type


async def create_signed_url(object_path: str, expires_in: int = 300) -> str:
    """Create a short-lived signed download URL when Supabase Storage is enabled."""
    clean_path = object_path.lstrip("/")
    if not is_supabase_storage_enabled():
        gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
        return f"{gateway_base}/api/files/raw/{clean_path}"
    supa_url, supa_key, bucket = _supabase_config(clean_path)
    sign_url = f"{supa_url}/storage/v1/object/sign/{bucket}/{clean_path}"
    headers = {
        "Authorization": f"Bearer {supa_key}",
        "apikey": supa_key,
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(sign_url, json={"expiresIn": int(expires_in)}, headers=headers)
    if resp.status_code >= 400:
        raise _supabase_error(resp, "STORAGE_SIGN_FAILED", "Failed to create signed URL")
    signed_path = resp.json().get("signedURL") or ""
    if not signed_path:
        raise AppError(502, "STORAGE_SIGN_FAILED", "Supabase did not return signedURL")
    if signed_path.startswith("http"):
        return signed_path
    return f"{supa_url}/storage/v1{signed_path}" if signed_path.startswith("/") else f"{supa_url}/storage/v1/{signed_path}"


async def create_signed_upload_url(object_path: str, expires_in: int = 300) -> Dict[str, str]:
    """Create a short-lived signed PUT URL for direct browser upload (bypasses proxy payload limits)."""
    clean_path = object_path.lstrip("/")
    if not is_supabase_storage_enabled():
        gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
        return {
            "storage_backend": "local",
            "bucket": "local",
            "object_path": clean_path,
            "upload_url": f"{gateway_base}/api/uploads/direct/{clean_path}",
            "expires_in": str(expires_in),
        }

    supa_url, supa_key, bucket = _supabase_config(clean_path)
    sign_url = f"{supa_url}/storage/v1/object/upload/sign/{bucket}/{clean_path}"
    headers = {
        "Authorization": f"Bearer {supa_key}",
        "apikey": supa_key,
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(sign_url, json={"expiresIn": int(expires_in)}, headers=headers)
    if resp.status_code >= 400:
        raise _supabase_error(resp, "STORAGE_SIGN_FAILED", "Failed to create signed upload URL")
    data = resp.json()
    signed_url = data.get("url") or data.get("signedURL") or ""
    if not signed_url:
        raise AppError(502, "STORAGE_SIGN_FAILED", "Supabase did not return signed upload URL")
    if not signed_url.startswith("http"):
        signed_url = f"{supa_url}/storage/v1{signed_url}" if signed_url.startswith("/") else f"{supa_url}/storage/v1/{signed_url}"
    return {
        "storage_backend": "supabase",
        "bucket": bucket,
        "object_path": clean_path,
        "upload_url": signed_url,
        "expires_in": str(expires_in),
    }
