"""Brugere og login. Ingen HTTP her: kun regler og data."""
from ...core import context
from ...core.audit import log
from ...core.db import rows
from ...core.errors import Conflict, Invalid, NotFound, Unauthorized
from . import security

ROLES = ("admin", "medlem")


def valid_username(u: str) -> str:
    u = (u or "").strip()
    if not (2 <= len(u) <= 40) or any(ch.isspace() for ch in u):
        raise Invalid("Brugernavn: 2-40 tegn uden mellemrum")
    return u


def _role(r: str) -> str:
    if r not in ROLES:
        raise Invalid("Rolle skal være admin eller medlem")
    return r


def setup_needed(c) -> bool:
    return c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def setup_first_admin(c, username: str, password: str) -> str:
    if not setup_needed(c):
        raise Conflict("Opsætningen er allerede gennemført")
    u = valid_username(username)
    security.check_pw_rules(password)
    uid = c.execute("INSERT INTO users(username,pw_hash,role) VALUES(?,?,'admin')", (u, security.hash_pw(password))).lastrowid
    log(c, "user", f"Første administrator oprettet: {u}")
    return security.create_session(c, uid)


def login(c, username: str, password: str, ip: str) -> tuple[str, dict]:
    security.throttle(ip)
    r = c.execute("SELECT * FROM users WHERE username=?", ((username or "").strip(),)).fetchone()
    if not security.verify_pw(password, r["pw_hash"] if r else security._DUMMY) or not r:
        security.fail(ip)
        raise Unauthorized("Forkert brugernavn eller adgangskode")
    security.reset(ip)
    if not r["pw_hash"].startswith(f"pbkdf2_sha256${security.ITER}$"):      # opgradér/nedgradér hash ved login
        c.execute("UPDATE users SET pw_hash=? WHERE id=?", (security.hash_pw(password), r["id"]))
    return security.create_session(c, r["id"]), {"id": r["id"], "username": r["username"], "role": r["role"]}


def change_password(c, user_id: int, old: str, new: str, keep_token: str) -> None:
    security.check_pw_rules(new)
    r = c.execute("SELECT pw_hash FROM users WHERE id=?", (user_id,)).fetchone()
    if not security.verify_pw(old, r["pw_hash"]):
        raise Invalid("Den nuværende adgangskode er forkert")
    c.execute("UPDATE users SET pw_hash=? WHERE id=?", (security.hash_pw(new), user_id))
    c.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", (user_id, security.token_hash(keep_token or "")))


# ---------- brugere (CRUD, kun admin) ----------

def list_users(c) -> list[dict]:
    context.require_admin()
    return rows(c.execute("SELECT id, username, role, created_at, last_login FROM users ORDER BY username"))


def create_user(c, username: str, password: str, role: str) -> int:
    context.require_admin()
    u, role = valid_username(username), _role(role)
    security.check_pw_rules(password)
    if c.execute("SELECT 1 FROM users WHERE username=?", (u,)).fetchone():
        raise Conflict("Brugernavnet er taget")
    uid = c.execute("INSERT INTO users(username,pw_hash,role) VALUES(?,?,?)", (u, security.hash_pw(password), role)).lastrowid
    log(c, "user", f"Bruger oprettet: {u} ({role})")
    return uid


def _admins(c) -> int:
    return c.execute("SELECT COUNT(*) FROM users WHERE role='admin'").fetchone()[0]


def _get(c, uid):
    r = c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not r:
        raise NotFound("Bruger findes ikke")
    return r


def update_user(c, uid: int, username=None, password=None, role=None) -> None:
    context.require_admin()
    r = _get(c, uid)
    if role is not None:
        _role(role)
        if r["role"] == "admin" and role != "admin" and _admins(c) == 1:
            raise Invalid("Der skal være mindst én administrator")
        c.execute("UPDATE users SET role=? WHERE id=?", (role, uid))
    if username is not None:
        u = valid_username(username)
        if c.execute("SELECT 1 FROM users WHERE username=? AND id<>?", (u, uid)).fetchone():
            raise Conflict("Brugernavnet er taget")
        c.execute("UPDATE users SET username=? WHERE id=?", (u, uid))
    if password is not None:
        security.check_pw_rules(password)
        c.execute("UPDATE users SET pw_hash=? WHERE id=?", (security.hash_pw(password), uid))
        c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    log(c, "user", f"Bruger {r['username']} ændret")


def delete_user(c, uid: int) -> None:
    me = context.require_admin()
    if uid == me["id"]:
        raise Invalid("Du kan ikke slette dig selv")
    r = _get(c, uid)
    if r["role"] == "admin" and _admins(c) == 1:
        raise Invalid("Der skal være mindst én administrator")
    c.execute("DELETE FROM users WHERE id=?", (uid,))
    log(c, "user", f"Bruger slettet: {r['username']}")
