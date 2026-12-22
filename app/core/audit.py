"""Hændelseslog. Alle moduler skriver gennem log(). Tabellen oprettes af kernen selv."""
from . import context
from .config import config

_writes = 0

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, ts TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    kind TEXT NOT NULL, product_id INTEGER, lot_id INTEGER, qty REAL, text TEXT,
    username TEXT, household_id INTEGER
);
"""


def log(c, kind: str, text: str, product_id=None, lot_id=None, qty=None, household_id=None) -> None:
    """household_id angives kun, når hændelsen sker i en anden husstand end den valgte."""
    global _writes
    c.execute("INSERT INTO events(kind,product_id,lot_id,qty,text,username,household_id) VALUES(?,?,?,?,?,?,?)",
              (kind, product_id, lot_id, qty, text, context.username(), household_id or context.household()))
    _writes += 1
    if _writes % 500 == 0:
        prune(c)


def prune(c, keep: int | None = None) -> int:
    """Behold kun de nyeste EVENTS_KEEP hændelser, så databasen ikke vokser uden grænse."""
    keep = config.events_keep if keep is None else keep
    r = c.execute("SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?", (keep,)).fetchone()
    return c.execute("DELETE FROM events WHERE id<=?", (r[0],)).rowcount if r else 0
