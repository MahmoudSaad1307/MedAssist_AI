import json
import os
from typing import Dict, Tuple
import httpx
from core.errors import AppError

_GATEWAY_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE_STORE_DIR = os.path.join(_GATEWAY_ROOT, "file_store")
os.makedirs(FILE_STORE_DIR, exist_ok=True)


def _supabase_config() -> Tuple[str, str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = os.getenv("SUPABASE_STORAGE_BUCKET", "medassist-files").strip() or "medassist-files"
    return url, key, bucket


def is_supabase_storage_enabled() -> bool:
    if os.getenv("MEDASSIST_STORAGE_MODE", "auto") == "memory":
        return False
    url, key, _ = _supabase_config()
    return bool(url and key)


async def upload_object(object_path: str, data: bytes, content_type: str) -> Dict[str, str]:
    """
    Uploads raw bytes to Supabase Storage when configured, or falls back to
    local gateway/file_store for local dev and automated tests.
    """
    clean_path = object_path.lstrip("/")
    if is_supabase_storage_enabled():
        supa_url, supa_key, bucket = _supabase_config()
        upload_url = f"{supa_url}/storage/v1/object/{bucket}/{clean_path}"
        headers = {
            "Authorization": f"Bearer {supa_key}",
            "apikey": supa_key,
            "Content-Type": content_type or "application/octet-stream",
            "x-upsert": "true",
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(upload_url, content=data, headers=headers)
        if resp.status_code >= 400:
            raise AppError(502, "STORAGE_UPLOAD_FAILED", f"Supabase Storage upload failed ({resp.status_code})")
        public_url = f"{supa_url}/storage/v1/object/public/{bucket}/{clean_path}"
        return {
            "storage_backend": "supabase",
            "object_path": clean_path,
            "public_url": public_url,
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

    gateway_base = os.getenv("GATEWAY_BASE_URL", "http://localhost:8000").rstrip("/")
    return {
        "storage_backend": "local",
        "object_path": clean_path,
        "public_url": f"{gateway_base}/api/files/raw/{clean_path}",
    }


async def download_object(object_path: str) -> Tuple[bytes, str]:
    """Downloads raw bytes and Content-Type from Supabase Storage or local fallback."""
    clean_path = object_path.lstrip("/")
    if is_supabase_storage_enabled():
        supa_url, supa_key, bucket = _supabase_config()
        fetch_url = f"{supa_url}/storage/v1/object/{bucket}/{clean_path}"
        headers = {
            "Authorization": f"Bearer {supa_key}",
            "apikey": supa_key,
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(fetch_url, headers=headers)
        if resp.status_code == 404:
            raise AppError(404, "FILE_NOT_FOUND", "Stored file not found")
        if resp.status_code >= 400:
            raise AppError(502, "STORAGE_FETCH_FAILED", f"Supabase Storage fetch failed ({resp.status_code})")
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
