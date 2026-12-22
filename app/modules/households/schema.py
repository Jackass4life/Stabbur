from ...core.db import columns
from ...core.module import Migration


def _001(c):
    c.executescript("""
    CREATE TABLE IF NOT EXISTS households (
        id         INTEGER PRIMARY KEY,
        name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
        note       TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    -- hvilken husstand hver bruger arbejder i (huskes på tværs af enheder)
    CREATE TABLE IF NOT EXISTS household_selection (
        user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE
    );
    """)
    if c.execute("SELECT COUNT(*) FROM households").fetchone()[0] == 0:
        c.execute("INSERT INTO households(id,name) VALUES(1,'Hjem')")
    if "household_id" in columns(c, "users"):            # v0.5 gemte valget på brugeren
        c.execute("INSERT OR IGNORE INTO household_selection(user_id,household_id) "
                  "SELECT u.id, u.household_id FROM users u JOIN households h ON h.id=u.household_id")


MIGRATIONS = [Migration("households.001", _001)]
