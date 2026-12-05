"""Ownership and tenant access checks for patient and doctor resources.

All checks require a verified signed-in user (401 otherwise). Admins may access any record.
"""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import Request

from core.errors import AppError
from core.security import get_request_user


def _unauthorized() -> AppError:
    return AppError(401, "UNAUTHORIZED", "Authentication required")


def _forbidden() -> AppError:
    return AppError(403, "FORBIDDEN", "You do not have permission to perform this action")


def require_own_patient(request: Request, patient_id: Optional[str]) -> Dict[str, Any]:
    """Allow admin or a patient acting strictly on their own patient_id."""
    user = get_request_user(request)
    if user is None:
        raise _unauthorized()
    if user.get("role") == "admin":
        return user
    if user.get("role") == "patient" and patient_id and user.get("patient_id") == patient_id:
        return user
    raise _forbidden()


def require_patient_access(request: Request, patient_id: Optional[str]) -> Dict[str, Any]:
    """Allow doctors/admins or a patient accessing strictly their own patient_id."""
    user = get_request_user(request)
    if user is None:
        raise _unauthorized()
    if user.get("role") in ("admin", "doctor"):
        return user
    if user.get("role") == "patient" and patient_id and user.get("patient_id") == patient_id:
        return user
    raise _forbidden()


def require_own_doctor(request: Request, doctor_id: Optional[str]) -> Dict[str, Any]:
    """Allow admin or a doctor acting strictly on their own doctor_id."""
    user = get_request_user(request)
    if user is None:
        raise _unauthorized()
    if user.get("role") == "admin":
        return user
    if user.get("role") == "doctor" and doctor_id and user.get("doctor_id") == doctor_id:
        return user
    raise _forbidden()
