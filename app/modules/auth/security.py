"""Kryptografi og sessioner: PBKDF2-hashede adgangskoder, tokens i HttpOnly-cookie, brute-force-værn."""
import base64
import hashlib
import hmac
import os
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import Request

from ...core.config import config
from ...core.errors import Invalid, TooMany

COOKIE = "bk_session"
SESSION_DAYS = config.session_days
COOKIE_SECURE = config.cookie_secure                          # auto | true | false
ITER = config.pbkdf2_iterations              # PBKDF2_ITERATIONS; gemte hashes bærer deres eget antal
MIN_PW = 8



def hash_pw(pw: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITER)
    return f"pbkdf2_sha256${ITER}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_pw(pw: str, stored: str) -> bool:
    try:
        _, it, salt, dk = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(salt), int(it))
        return hmac.compare_digest(calc, base64.b64decode(dk))
    except Exception:
        return False


# Et ugyldigt hash bruges ved ukendt brugernavn, så svartiden ikke afslører om brugeren findes
_DUMMY = hash_pw(secrets.token_hex(8))


def check_pw_rules(pw: str):
    if len(pw or "") < MIN_PW:
        raise Invalid(f"Adgangskoden skal være mindst {MIN_PW} tegn")


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now():
    return datetime.now(timezone.utc)


def create_session(c, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    exp = (_now() + timedelta(days=SESSION_DAYS)).isoformat()
    c.execute("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)", (token_hash(token), user_id, exp))
    c.execute("DELETE FROM sessions WHERE expires_at < ?", (_now().isoformat(),))
    c.execute("UPDATE users SET last_login=datetime('now') WHERE id=?", (user_id,))
    return token


def session_user(c, token: str | None):
    if not token:
        return None
    r = c.execute("SELECT u.id, u.username, u.role, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id "
                  "WHERE s.token_hash=?", (token_hash(token),)).fetchone()
    if not r or r["expires_at"] < _now().isoformat():
        return None
    # glidende udløb: forny når mindre end halvdelen af levetiden er tilbage
    if r["expires_at"] < (_now() + timedelta(days=SESSION_DAYS / 2)).isoformat():
        c.execute("UPDATE sessions SET expires_at=? WHERE token_hash=?",
                  ((_now() + timedelta(days=SESSION_DAYS)).isoformat(), token_hash(token)))
    return {"id": r["id"], "username": r["username"], "role": r["role"]}


def drop_session(c, token: str | None):
    if token:
        c.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash(token),))


def cookie_secure(request: Request) -> bool:
    if COOKIE_SECURE in ("true", "false"):
        return COOKIE_SECURE == "true"
    return request.url.scheme == "https"


# ---------- brute-force-beskyttelse (pr. IP, i hukommelsen) ----------
_fails: dict[str, list[float]] = {}
WINDOW, MAX_FAILS = 15 * 60, 5


def throttle(ip: str):
    now = time.monotonic()
    hits = [t for t in _fails.get(ip, []) if now - t < WINDOW]
    _fails[ip] = hits
    if len(hits) >= MAX_FAILS:
        raise TooMany(f"For mange forsøg. Prøv igen om {int((WINDOW - (now - hits[0])) // 60) + 1} min.")


def fail(ip: str):
    _fails.setdefault(ip, []).append(time.monotonic())


def reset(ip: str):
    _fails.pop(ip, None)
