"""Authentication, session cookies, refresh token rotation, and password reset."""
from __future__ import annotations

from datetime import date
import logging
import os
import time
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict

from core.auth_utils import (
    REFRESH_COOKIE,
    clear_auth_cookies,
    create_access_token,
    create_opaque_token,
    hash_opaque_token,
    hash_password,
    password_needs_rehash,
    set_auth_cookies,
    verify_password,
)
from core.deps import current_user
from core.errors import AppError
from core.ratelimit import limiter
from core.settings import load_settings
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profile"])

MIN_PASSWORD_LENGTH = 8
RESET_TOKEN_TTL_SECONDS = 1800  # 30 minutes


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str
    email: str
    password: str
    phone: Optional[str] = None
    date_of_birth: date
    gender: str = "male"
    address: Optional[str] = None
    preferred_language: str = "ar"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    password: str


class RefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: Optional[str] = None


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Optional[str] = None
    phone: Optional[str] = None
    preferred_language: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str
    new_password: str


class ForgotPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str
    new_password: str


def _build_token_payload(user: dict) -> dict:
    return {
        "sub": user["user_id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user["full_name"],
        "patient_id": user.get("patient_id"),
        "doctor_id": user.get("doctor_id"),
    }


def _issue_session(response: Response, user: dict) -> str:
    settings = load_settings()
    access_token = create_access_token(_build_token_payload(user))
    raw_refresh, refresh_hash = create_opaque_token()
    expires_ts = time.time() + settings.refresh_token_expire_seconds
    ClinicRepository.store_refresh_token(user["user_id"], refresh_hash, expires_ts)
    set_auth_cookies(response, access_token=access_token, refresh_token=raw_refresh)
    return access_token


async def _send_password_reset_email(email: str, reset_token: str) -> None:
    resend_key = os.getenv("RESEND_API_KEY", "").strip()
    if not resend_key:
        logger.info("Password reset token generated for account; email delivery skipped (RESEND_API_KEY unset)")
        return
    email_from = os.getenv("EMAIL_FROM", "noreply@medassist.example").strip()
    frontend_origin = (load_settings().cors_origins or ["http://localhost:3000"])[0]
    reset_url = f"{frontend_origin}/reset-password?token={reset_token}"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            await client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {resend_key}"},
                json={
                    "from": email_from,
                    "to": [email],
                    "subject": "Reset your MedAssist Clinic password",
                    "text": f"Use this link within 30 minutes to reset your password:\n\n{reset_url}",
                },
            )
    except Exception as exc:
        logger.warning("Failed to dispatch password reset email: %s", type(exc).__name__)


@router.post("/register", status_code=201)
@limiter.limit("3/minute")
def register_patient(request: Request, response: Response, req: RegisterRequest):
    if not req.full_name.strip() or not req.email.strip() or len(req.password) < MIN_PASSWORD_LENGTH:
        raise AppError(
            400,
            "INVALID_INPUT",
            f"Valid full_name, email, and password (min {MIN_PASSWORD_LENGTH} chars) are required",
        )

    email_norm = req.email.strip().lower()
    if ClinicRepository.find_user_by_email(email_norm):
        raise AppError(409, "EMAIL_EXISTS", "An account with this email already exists")

    language = req.preferred_language if req.preferred_language in ("ar", "en") else "ar"
    gender = req.gender if req.gender in ("male", "female", "other") else "male"

    user = ClinicRepository.register_patient_and_user(
        patient_data={
            "full_name": req.full_name.strip(),
            "date_of_birth": req.date_of_birth.isoformat(),
            "gender": gender,
            "phone": req.phone,
            "email": email_norm,
            "language": language,
            "address": req.address,
        },
        user_data={
            "email": email_norm,
            "phone": req.phone,
            "password_hash": hash_password(req.password),
            "full_name": req.full_name.strip(),
            "preferred_language": language,
        },
    )

    StoreRepository.write_audit(
        actor=user["user_id"],
        action="patient_self_registered",
        workflow_id="auth-service",
        entity_type="user",
        entity_id=user["user_id"],
    )

    token = _issue_session(response, user)
    return {"access_token": token, "token_type": "bearer", "user": user}


@router.post("/login")
@limiter.limit("5/minute")
def login(request: Request, response: Response, req: LoginRequest):
    user = ClinicRepository.find_user_by_email(req.email)
    if not user or not verify_password(req.password, user["password_hash"]):
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    if not user.get("is_active", True):
        raise AppError(403, "FORBIDDEN", "Account is deactivated")

    if password_needs_rehash(user["password_hash"]):
        ClinicRepository.update_user_password(user["user_id"], hash_password(req.password))

    safe_user = {k: v for k, v in user.items() if k != "password_hash"}
    token = _issue_session(response, safe_user)

    StoreRepository.write_audit(
        actor=safe_user["user_id"],
        action="user_logged_in",
        workflow_id="auth-service",
        entity_type="user",
        entity_id=safe_user["user_id"],
    )

    return {"access_token": token, "token_type": "bearer", "user": safe_user}


@router.post("/refresh")
def refresh_session(request: Request, response: Response, body: Optional[RefreshRequest] = None):
    raw_refresh = (body.refresh_token if body and body.refresh_token else None) or request.cookies.get(REFRESH_COOKIE)
    if not raw_refresh:
        clear_auth_cookies(response)
        raise AppError(401, "UNAUTHORIZED", "Missing refresh token")

    user_id = ClinicRepository.consume_refresh_token(hash_opaque_token(raw_refresh), time.time())
    if not user_id:
        clear_auth_cookies(response)
        raise AppError(401, "UNAUTHORIZED", "Invalid or expired refresh token")

    user = ClinicRepository.get_user_by_id(user_id)
    if not user or not user.get("is_active", True):
        clear_auth_cookies(response)
        raise AppError(401, "UNAUTHORIZED", "User account unavailable")

    safe_user = {k: v for k, v in user.items() if k != "password_hash"}
    token = _issue_session(response, safe_user)
    return {"access_token": token, "token_type": "bearer", "user": safe_user}


@router.get("/me")
def get_me(claims: dict = Depends(current_user)):
    user = ClinicRepository.get_user_by_id(claims["sub"])
    if not user:
        raise AppError(404, "NOT_FOUND", "User not found")
    user.pop("password_hash", None)
    return {"user": user}


@router.put("/profile")
def update_profile(req: UpdateProfileRequest, claims: dict = Depends(current_user)):
    updated = ClinicRepository.update_user_profile(
        claims["sub"],
        {
            "full_name": req.full_name,
            "phone": req.phone,
            "preferred_language": req.preferred_language,
        },
    )
    return {"user": updated}


@router.put("/password")
def change_password(req: ChangePasswordRequest, claims: dict = Depends(current_user)):
    if len(req.new_password) < MIN_PASSWORD_LENGTH:
        raise AppError(400, "INVALID_INPUT", f"New password must be at least {MIN_PASSWORD_LENGTH} characters")
    user = ClinicRepository.get_user_by_id(claims["sub"])
    if not user or not verify_password(req.current_password, user["password_hash"]):
        raise AppError(400, "INVALID_CREDENTIALS", "Current password is incorrect")
    ClinicRepository.update_user_password(claims["sub"], hash_password(req.new_password))
    ClinicRepository.revoke_all_refresh_tokens(claims["sub"])
    return {"status": "ok", "message": "Password updated"}


@router.post("/forgot-password")
@limiter.limit("3/hour")
async def forgot_password(request: Request, req: ForgotPasswordRequest):
    user = ClinicRepository.find_user_by_email(req.email)
    if user and user.get("is_active", True):
        raw_token, token_hash = create_opaque_token()
        ClinicRepository.create_password_reset_token(
            user["user_id"],
            token_hash,
            time.time() + RESET_TOKEN_TTL_SECONDS,
        )
        await _send_password_reset_email(user["email"], raw_token)
    return {
        "status": "ok",
        "message": "If an account exists for this email, a verification link has been sent.",
    }


@router.post("/reset-password")
@limiter.limit("5/15minutes")
def reset_password(request: Request, req: ResetPasswordRequest):
    if len(req.new_password) < MIN_PASSWORD_LENGTH:
        raise AppError(400, "INVALID_INPUT", f"New password must be at least {MIN_PASSWORD_LENGTH} characters")
    user_id = ClinicRepository.consume_password_reset_token(hash_opaque_token(req.token), time.time())
    if not user_id:
        raise AppError(400, "INVALID_INPUT", "Invalid or expired password reset token")
    ClinicRepository.update_user_password(user_id, hash_password(req.new_password))
    ClinicRepository.revoke_all_refresh_tokens(user_id)
    StoreRepository.write_audit(
        actor=user_id,
        action="password_reset_completed",
        workflow_id="auth-service",
        entity_type="user",
        entity_id=user_id,
    )
    return {"status": "ok", "message": "Password reset successfully"}


@router.post("/logout")
def logout(request: Request, response: Response):
    raw_refresh = request.cookies.get(REFRESH_COOKIE)
    if raw_refresh:
        ClinicRepository.revoke_refresh_token(hash_opaque_token(raw_refresh))
    clear_auth_cookies(response)
    return {"status": "ok"}
