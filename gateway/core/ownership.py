"""Whose data M1–M13 may touch.

Each of M1–M12 is about one patient (patient_id in the address, the query or the body), and M13 about one doctor's
patients (doctor_id). With a signed-in user (a valid JWT) the gateway now checks that the id is the user's own:

- a patient may only use their own patient_id, and not M13;
- a doctor may only use M13 with their own doctor_id, and not M1–M12;
- the admin may use any.

A call with only X-MedAssist-Key and no login (internal services, tests, the website's demo logins) is a trusted
service call and passes, as with require_roles. Anything else is 403 FORBIDDEN.
"""

from typing import Optional

from fastapi import Request

from core.errors import AppError
from core.security import get_request_user


def _forbidden() -> AppError:
    return AppError(403, "FORBIDDEN", "You do not have permission to perform this action")


def require_own_patient(request: Request, patient_id: Optional[str]) -> None:
    user = get_request_user(request)
    if user is None or user.get("role") == "admin":
        return
    if user.get("role") == "patient" and patient_id and user.get("patient_id") == patient_id:
        return
    raise _forbidden()


def require_own_doctor(request: Request, doctor_id: Optional[str]) -> None:
    user = get_request_user(request)
    if user is None or user.get("role") == "admin":
        return
    if user.get("role") == "doctor" and doctor_id and user.get("doctor_id") == doctor_id:
        return
    raise _forbidden()
