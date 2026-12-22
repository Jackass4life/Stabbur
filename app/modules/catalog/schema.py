from ...core.module import Migration


def _001(c):
    c.executescript("""
    -- En vare (typisk én stregkode). amount = indhold pr. stk i punktets enhed (1,5 L, 400 g, 8 rl).
    CREATE TABLE IF NOT EXISTS products (
        id          INTEGER PRIMARY KEY,
        barcode     TEXT UNIQUE,
        name        TEXT NOT NULL,
        brand       TEXT,
        item_id     INTEGER NOT NULL REFERENCES items(id),
        amount      REAL NOT NULL DEFAULT 1,
        shelf_days  INTEGER,
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    """)


def _002(c):
    c.execute("CREATE INDEX IF NOT EXISTS ix_products_item ON products(item_id)")


MIGRATIONS = [Migration("catalog.001", _001), Migration("catalog.002", _002)]
