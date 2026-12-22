from ...core.db import add_column, columns
from ...core.module import Migration


def _001(c):
    c.executescript("""
    -- Placeringer i et træ pr. husstand: "Skur" > "Hylde 2". parent_id NULL = rum/område.
    CREATE TABLE IF NOT EXISTS locations (
        id           INTEGER PRIMARY KEY,
        name         TEXT NOT NULL,
        parent_id    INTEGER REFERENCES locations(id),
        note         TEXT,
        household_id INTEGER,
        created_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
    """)
    add_column(c, "locations", "household_id INTEGER")
    c.execute("UPDATE locations SET household_id=(SELECT MIN(id) FROM households) WHERE household_id IS NULL")
    c.executescript("""
    DROP INDEX IF EXISTS ux_loc_name;
    CREATE UNIQUE INDEX IF NOT EXISTS ux_loc_hh_name ON locations(household_id, COALESCE(parent_id, 0), name COLLATE NOCASE);
    CREATE VIEW IF NOT EXISTS location_paths AS
    WITH RECURSIVE p(id, path, depth, root) AS (
        SELECT id, name, 0, id FROM locations WHERE parent_id IS NULL
        UNION ALL
        SELECT l.id, p.path || ' › ' || l.name, p.depth + 1, p.root FROM locations l JOIN p ON l.parent_id = p.id
    ) SELECT * FROM p;
    """)


def _002(c):
    """v0.3 gemte placering som fritekst på partiet. Lav teksten om til placeringer (kun hvis lots-tabellen findes)."""
    if "location" not in columns(c, "lots"):
        return
    for r in c.execute("SELECT DISTINCT location, household_id FROM lots "
                       "WHERE location IS NOT NULL AND location<>'' AND location_id IS NULL").fetchall():
        c.execute("INSERT OR IGNORE INTO locations(name,household_id) VALUES(?,?)", (r["location"], r["household_id"]))
        lid = c.execute("SELECT id FROM locations WHERE parent_id IS NULL AND household_id=? AND name=? COLLATE NOCASE",
                        (r["household_id"], r["location"])).fetchone()[0]
        c.execute("UPDATE lots SET location_id=? WHERE location=? AND household_id=?", (lid, r["location"], r["household_id"]))


def _003(c):
    c.executescript("""
    CREATE INDEX IF NOT EXISTS ix_loc_parent ON locations(parent_id);
    CREATE INDEX IF NOT EXISTS ix_loc_hh ON locations(household_id);
    """)


MIGRATIONS = [Migration("locations.001", _001), Migration("locations.002", _002), Migration("locations.003", _003)]
