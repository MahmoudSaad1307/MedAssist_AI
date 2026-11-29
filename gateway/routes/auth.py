from typing import Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict
from core.auth_utils import create_access_token, hash_password, verify_password
from core.errors import AppError
from core.security import require_roles
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profile"])


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str
    email: str
    password: str
    phone: Optional[str] = None
    date_of_birth: str
    gender: str = "male"
    address: Optional[str] = None
    preferred_language: str = "ar"


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    password: str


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


def _build_token_payload(user: dict) -> dict:
    return {
        "sub": user["user_id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user["full_name"],
        "patient_id": user.get("patient_id"),
        "doctor_id": user.get("doctor_id"),
    }


@router.post("/register", status_code=201)
def register_patient(req: RegisterRequest):
    if not req.full_name.strip() or not req.email.strip() or len(req.password) < 6:
        raise AppError(400, "INVALID_INPUT", "Valid full_name, email, and password (min 6 chars) are required")

    if ClinicRepository.find_user_by_email(req.email):
        raise AppError(409, "EMAIL_EXISTS", "An account with this email already exists")

    # Create linked patient clinical record
    patient = StoreRepository.create_patient(
        {
            "full_name": req.full_name.strip(),
            "date_of_birth": req.date_of_birth,
            "gender": req.gender if req.gender in ("male", "female", "other") else "male",
            "phone": req.phone,
            "email": req.email.strip().lower(),
            "language": req.preferred_language if req.preferred_language in ("ar", "en") else "ar",
            "address": req.address,
        }
    )

    user = ClinicRepository.create_user(
        {
            "email": req.email.strip().lower(),
            "phone": req.phone,
            "password_hash": hash_password(req.password),
            "full_name": req.full_name.strip(),
            "role": "patient",
            "patient_id": patient["patient_id"],
            "doctor_id": None,
            "preferred_language": patient["language"],
        }
    )

    StoreRepository.write_audit(
        actor=user["user_id"],
        action="patient_self_registered",
        workflow_id="auth-service",
        entity_type="user",
        entity_id=user["user_id"],
    )

    token = create_access_token(_build_token_payload(user))
    return {"access_token": token, "token_type": "bearer", "user": user}


@router.post("/login")
def login(req: LoginRequest):
    user = ClinicRepository.find_user_by_email(req.email)
    if not user or not verify_password(req.password, user["password_hash"]):
        raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    if not user.get("is_active", True):
        raise AppError(403, "FORBIDDEN", "Account is deactivated")

    safe_user = {k: v for k, v in user.items() if k != "password_hash"}
    token = create_access_token(_build_token_payload(safe_user))

    StoreRepository.write_audit(
        actor=safe_user["user_id"],
        action="user_logged_in",
        workflow_id="auth-service",
        entity_type="user",
        entity_id=safe_user["user_id"],
    )

    return {"access_token": token, "token_type": "bearer", "user": safe_user}


@router.get("/me")
def get_me(request: Request):
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Bearer token required for /me")
    user = ClinicRepository.get_user_by_id(claims["sub"])
    if not user:
        raise AppError(404, "NOT_FOUND", "User not found")
    user.pop("password_hash", None)
    return {"user": user}


@router.put("/profile")
def update_profile(request: Request, req: UpdateProfileRequest):
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Bearer token required")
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
def change_password(request: Request, req: ChangePasswordRequest):
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Bearer token required")
    if len(req.new_password) < 6:
        raise AppError(400, "INVALID_INPUT", "New password must be at least 6 characters")
    user = ClinicRepository.get_user_by_id(claims["sub"])
    if not user or not verify_password(req.current_password, user["password_hash"]):
        raise AppError(400, "INVALID_CREDENTIALS", "Current password is incorrect")
    ClinicRepository.update_user_password(claims["sub"], hash_password(req.new_password))
    return {"status": "ok", "message": "Password updated"}


@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordRequest):
    # Always return generic 200 to prevent account enumeration
    return {
        "status": "ok",
        "message": "If an account exists for this email, a verification code has been sent.",
    }


@router.post("/logout")
def logout():
    return {"status": "ok"}
