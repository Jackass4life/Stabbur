"""SQLite-forbindelser og transaktioner. Ingen domænetabeller her: dem ejer modulerne."""
import os
import sqlite3
import threading
from contextlib import contextmanager

from .config import config


_path: str | None = None


def configure(path: str) -> None:
    """Vælg databasefil (sættes af create_app; gør det muligt at bygge flere apps i tests)."""
    global _path
    _path = path


def current_path() -> str:
    return _path or config.db_path


def connect(path: str | None = None) -> sqlite3.Connection:
    path = path or current_path()
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # Små, sikre indstillinger til en lille maskine: WAL + NORMAL er crash-sikkert og sparer fsync,
    # cachen er højst 2 MB pr. forbindelse, og WAL-filen holdes under 4 MB.
    conn.executescript("""
        PRAGMA foreign_keys=ON;
        PRAGMA busy_timeout=5000;
        PRAGMA synchronous=NORMAL;
        PRAGMA cache_size=-2000;
        PRAGMA temp_store=MEMORY;
        PRAGMA journal_size_limit=4194304;
    """)
    return conn


_local = threading.local()


@contextmanager
def tx():
    """Én transaktion: commit ved succes, rollback ved fejl.

    Forbindelsen genbruges pr. tråd (tråd-puljen er lille, se config.threads), så hver forespørgsel
    ikke skal åbne filen og sætte PRAGMAs igen. Indlejrede tx() deler transaktionen; kun den yderste committer.
    """
    st = getattr(_local, "st", None)
    path = current_path()
    if st is None or st["path"] != path:
        if st:
            st["conn"].close()
        st = _local.st = {"path": path, "conn": connect(path), "depth": 0}
    conn = st["conn"]
    st["depth"] += 1
    try:
        yield conn
        if st["depth"] == 1:
            conn.commit()
    except BaseException:
        if st["depth"] == 1:
            conn.rollback()
        raise
    finally:
        st["depth"] -= 1


def rows(cur) -> list[dict]:
    return [dict(r) for r in cur.fetchall()]


def columns(c: sqlite3.Connection, table: str) -> list[str]:
    return [r["name"] for r in c.execute(f"PRAGMA table_info({table})")]


def add_column(c: sqlite3.Connection, table: str, ddl: str) -> None:
    """Idempotent ALTER TABLE ADD COLUMN, så migrationer også kan køre på ældre databaser."""
    name = ddl.split()[0]
    if name not in columns(c, table):
        c.execute(f"ALTER TABLE {table} ADD COLUMN {ddl}")


def update(c: sqlite3.Connection, table: str, data: dict, where: str, args: tuple) -> int:
    """UPDATE med kolonnenavne fra en hvidliste (data-nøglerne kommer altid fra en Pydantic-model)."""
    if not data:
        return 0
    sets = ",".join(f"{k}=?" for k in data)
    return c.execute(f"UPDATE {table} SET {sets} WHERE {where}", (*data.values(), *args)).rowcount
