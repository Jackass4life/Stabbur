from typing import Optional

from fastapi import Request

from ...core.http import Router
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from ...core import context
from ...core.db import tx
from . import security, service

router = Router(prefix="/api")
PUBLIC = ("/api/auth/state", "/api/auth/login", "/api/auth/setup")


class Credentials(BaseModel):
    username: str
    password: str


class PasswordChange(BaseModel):
    old: str
    new: str


class UserIn(BaseModel):
    username: str
    password: str
    role: str = "medlem"


class UserPatch(BaseModel):
    username: Optional[str] = None
    password: Optional[str] = None
    role: Optional[str] = None


def _with_cookie(resp, request: Request, token: str):
    resp.set_cookie(security.COOKIE, token, max_age=security.SESSION_DAYS * 86400, httponly=True,
                    samesite="lax", secure=security.cookie_secure(request), path="/")
    return resp


@router.get("/auth/state")
def state():
    with tx() as c:
        return {"setup_needed": service.setup_needed(c), "user": context.user()}


@router.post("/auth/setup")
def setup(body: Credentials, request: Request):
    with tx() as c:
        token = service.setup_first_admin(c, body.username, body.password)
    return _with_cookie(JSONResponse({"ok": True}), request, token)


@router.post("/auth/login")
def login(body: Credentials, request: Request):
    with tx() as c:
        token, user = service.login(c, body.username, body.password, request.client.host if request.client else "?")
    return _with_cookie(JSONResponse({"ok": True, "user": user}), request, token)


@router.post("/auth/logout")
def logout(request: Request):
    with tx() as c:
        security.drop_session(c, request.cookies.get(security.COOKIE))
    resp = JSONResponse({"ok": True})
    resp.delete_cookie(security.COOKIE, path="/")
    return resp


@router.post("/auth/password")
def password(body: PasswordChange, request: Request):
    with tx() as c:
        service.change_password(c, context.user()["id"], body.old, body.new, request.cookies.get(security.COOKIE, ""))
    return {"ok": True}


@router.get("/users")
def list_users():
    with tx() as c:
        return service.list_users(c)


@router.post("/users")
def create_user(body: UserIn):
    with tx() as c:
        return {"id": service.create_user(c, body.username, body.password, body.role)}


@router.patch("/users/{uid}")
def update_user(uid: int, body: UserPatch):
    with tx() as c:
        service.update_user(c, uid, **body.model_dump(exclude_unset=True))
        return {"ok": True}


@router.delete("/users/{uid}")
def delete_user(uid: int):
    with tx() as c:
        service.delete_user(c, uid)
        return {"ok": True}
