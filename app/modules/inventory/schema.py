from ...core.db import add_column
from ...core.module import Migration


def _001(c):
    c.executescript("""
    -- Et parti = et indkøb med egen købs- og udløbsdato, i en husstand og evt. på en placering.
    -- location_id har bevidst ingen fremmednøgle: placeringer er et valgfrit modul.
    CREATE TABLE IF NOT EXISTS lots (
        id           INTEGER PRIMARY KEY,
        product_id   INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        qty          REAL NOT NULL,
        purchased    TEXT,
        expires      TEXT,
        note         TEXT,
        household_id INTEGER,
        location_id  INTEGER,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
    """)
    add_column(c, "lots", "household_id INTEGER")      # ældre databaser
    add_column(c, "lots", "location_id INTEGER")
    c.executescript("""
    CREATE INDEX IF NOT EXISTS ix_lots_expires ON lots(expires);
    CREATE INDEX IF NOT EXISTS ix_lots_product ON lots(product_id);
    CREATE INDEX IF NOT EXISTS ix_lots_hh ON lots(household_id);
    """)
    c.execute("UPDATE lots SET household_id=(SELECT MIN(id) FROM households) WHERE household_id IS NULL")


def _002(c):
    """Indekser til de forespørgsler, der kører ved hver visning."""
    c.executescript("""
    CREATE INDEX IF NOT EXISTS ix_lots_hh_expires ON lots(household_id, expires);
    CREATE INDEX IF NOT EXISTS ix_lots_location ON lots(location_id);
    """)


def _003(c):
    """Stabilt id pr. parti: SQLite genbruger id'et fra et slettet parti, og nødprintet skal kunne kende forskel."""
    add_column(c, "lots", "uid TEXT")
    c.execute("UPDATE lots SET uid=lower(hex(randomblob(8))) WHERE uid IS NULL")


MIGRATIONS = [Migration("inventory.001", _001), Migration("inventory.002", _002), Migration("inventory.003", _003)]
