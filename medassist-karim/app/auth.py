import hmac

from fastapi import Header

from .config import MEDASSIST_KEY
from .errors import ApiError


def require_key(x_medassist_key: str | None = Header(default=None, alias="X-MedAssist-Key")) -> None:
    """Contract rule: missing or wrong key -> 401 UNAUTHORIZED."""
    if x_medassist_key is None or not hmac.compare_digest(x_medassist_key, MEDASSIST_KEY):
        raise ApiError(401, "UNAUTHORIZED", "Missing or wrong key")