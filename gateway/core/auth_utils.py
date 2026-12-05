"""Password hashing (Argon2id), PyJWT tokens, opaque refresh tokens, and cookie helpers."""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
import uuid
from typing import Any, Dict, Optional, Tuple

import jwt as pyjwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Response

from core.settings import load_settings

ACCESS_COOKIE = "ma_access"
REFRESH_COOKIE = "ma_refresh"
CSRF_COOKIE = "ma_csrf"
CONSOLE_COOKIE = "ma_console"

_PH = PasswordHasher()


def _get_jwt_secret() -> str:
    return load_settings().effective_jwt_secret


def hash_password(password: str) -> str:
    return _PH.hash(password)


def _verify_legacy_pbkdf2(password: str, stored_hash: str) -> bool:
    try:
        algo, salt, expected_hex = stored_hash.split("$", 2)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash:
        return False
    if stored_hash.startswith("pbkdf2_sha256$"):
        return _verify_legacy_pbkdf2(password, stored_hash)
    try:
        return _PH.verify(stored_hash, password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def password_needs_rehash(stored_hash: str) -> bool:
    if not stored_hash:
        return True
    if stored_hash.startswith("pbkdf2_sha256$"):
        return True
    try:
        return _PH.check_needs_rehash(stored_hash)
    except Exception:
        return True


def create_access_token(
    payload: Dict[str, Any],
    expires_seconds: Optional[int] = None,
    token_type: str = "access",
) -> str:
    settings = load_settings()
    ttl = expires_seconds if expires_seconds is not None else settings.access_token_expire_seconds
    now = int(time.time())
    claims = {
        **payload,
        "type": token_type,
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + int(ttl),
    }
    return pyjwt.encode(claims, _get_jwt_secret(), algorithm="HS256")


def decode_access_token(token: str, expected_type: str = "access") -> Optional[Dict[str, Any]]:
    if not token or not isinstance(token, str):
        return None
    try:
        claims = pyjwt.decode(
            token,
            _get_jwt_secret(),
            algorithms=["HS256"],
            options={"require": ["exp"]},
        )
        token_type = claims.get("type", "access")
        if token_type != expected_type:
            return None
        return claims
    except pyjwt.PyJWTError:
        return None
    except Exception:
        return None


def create_opaque_token() -> Tuple[str, str]:
    """Return (raw_token, sha256_hex_hash)."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_opaque_token(raw)


def hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: Optional[str] = None,
    csrf_token: Optional[str] = None,
) -> str:
    settings = load_settings()
    secure = settings.cookie_secure or settings.is_production
    samesite = "lax"
    csrf = csrf_token or secrets.token_urlsafe(32)

    response.set_cookie(
        key=ACCESS_COOKIE,
        value=access_token,
        max_age=settings.access_token_expire_seconds,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path="/api",
    )
    if refresh_token is not None:
        response.set_cookie(
            key=REFRESH_COOKIE,
            value=refresh_token,
            max_age=settings.refresh_token_expire_seconds,
            httponly=True,
            secure=secure,
            samesite=samesite,
            path="/api/auth",
        )
    response.set_cookie(
        key=CSRF_COOKIE,
        value=csrf,
        max_age=settings.refresh_token_expire_seconds,
        httponly=False,
        secure=secure,
        samesite=samesite,
        path="/",
    )
    return csrf


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=ACCESS_COOKIE, path="/api")
    response.delete_cookie(key=REFRESH_COOKIE, path="/api/auth")
    response.delete_cookie(key=CSRF_COOKIE, path="/")
    response.delete_cookie(key=CONSOLE_COOKIE, path="/api")


def issue_console_token(user_id: str, ttl_seconds: int = 1800) -> str:
    """Issue short-lived console unlock JWT bound to a specific admin user_id."""
    return create_access_token({"sub": user_id}, expires_seconds=ttl_seconds, token_type="console")


def verify_console_token(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    return decode_access_token(token, expected_type="console")


def set_console_cookie(response: Response, token: str, ttl_seconds: int = 1800) -> None:
    settings = load_settings()
    secure = settings.cookie_secure or settings.is_production
    response.set_cookie(
        key=CONSOLE_COOKIE,
        value=token,
        max_age=ttl_seconds,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/api",
    )


def clear_console_cookie(response: Response) -> None:
    response.delete_cookie(key=CONSOLE_COOKIE, path="/api")
