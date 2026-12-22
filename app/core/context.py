"""Forespørgslens kontekst (bruger og valgt husstand). Sættes af modulernes kontekst-hooks."""
from contextvars import ContextVar
from typing import Optional

from .errors import Forbidden, Unauthorized

_user: ContextVar[Optional[dict]] = ContextVar("user", default=None)
_household: ContextVar[Optional[int]] = ContextVar("household", default=None)


def set_user(u: Optional[dict]):
    return _user.set(u)


def set_household(hid: Optional[int]):
    return _household.set(hid)


def reset(tokens):
    for t in reversed(tokens):
        t.var.reset(t)


def user() -> Optional[dict]:
    return _user.get()


def username() -> Optional[str]:
    u = _user.get()
    return u["username"] if u else None


def household() -> Optional[int]:
    return _household.get()


def require_household() -> int:
    hid = _household.get()
    if hid is None:
        raise Unauthorized("Ingen husstand valgt")
    return hid


def require_admin() -> dict:
    u = _user.get()
    if not u or u.get("role") != "admin":
        raise Forbidden("Kun administratorer")
    return u
