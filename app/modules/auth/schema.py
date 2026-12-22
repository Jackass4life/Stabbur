from ...core.config import config
from ...core.module import Migration
from . import security


def _001(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id         INTEGER PRIMARY KEY,
        username   TEXT NOT NULL UNIQUE COLLATE NOCASE,
        pw_hash    TEXT NOT NULL,
        role       TEXT NOT NULL DEFAULT 'medlem' CHECK (role IN ('admin','medlem')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    """)


def bootstrap_admin(c):
    """Valgfri første admin fra ADMIN_USER/ADMIN_PASSWORD. Kører ved hver start, men kun hvis der ingen brugere er."""
    if config.admin_user and config.admin_password and c.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
        security.check_pw_rules(config.admin_password)
        c.execute("INSERT INTO users(username,pw_hash,role) VALUES(?,?,'admin')",
                  (config.admin_user, security.hash_pw(config.admin_password)))


MIGRATIONS = [Migration("auth.001", _001)]
