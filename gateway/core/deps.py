"""FastAPI dependencies for authentication and RBAC."""
from __future__ import annotations

from typing import Any, Callable, Dict

from fastapi import Request

from core.security import require_roles


def current_user(request: Request) -> Dict[str, Any]:
    """Require any authenticated user."""
    return require_roles(request)


def roles(*allowed_roles: str) -> Callable[[Request], Dict[str, Any]]:
    """Build a FastAPI Depends() guard requiring one of allowed_roles."""

    def _dependency(request: Request) -> Dict[str, Any]:
        return require_roles(request, *allowed_roles)

    return _dependency
