import json
import os

from ...core.db import columns
from ...core.module import Migration

SEED = os.path.join(os.path.dirname(__file__), "seed.json")


def _001(c):
    c.executescript("""
    -- Et punkt på tjeklisten. kind='stock' måles via lager, kind='check' afkrydses.
    -- Mål = fast + pr_person·personer + pr_døgn·personer·døgn
    CREATE TABLE IF NOT EXISTS items (
        id            INTEGER PRIMARY KEY,
        section       TEXT NOT NULL,
        name          TEXT NOT NULL UNIQUE COLLATE NOCASE,
        unit          TEXT NOT NULL DEFAULT 'stk',
        kind          TEXT NOT NULL DEFAULT 'stock' CHECK (kind IN ('stock','check')),
        tracks_expiry INTEGER NOT NULL DEFAULT 1,
        optional      INTEGER NOT NULL DEFAULT 0,
        target_fixed  REAL NOT NULL DEFAULT 0,
        target_per_person REAL NOT NULL DEFAULT 0,
        target_per_person_day REAL NOT NULL DEFAULT 0,
        source        TEXT NOT NULL DEFAULT '',
        sort          INTEGER NOT NULL DEFAULT 100
    );
    CREATE TABLE IF NOT EXISTS item_checks (
        household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
        item_id      INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        checked      INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (household_id, item_id)
    );
    """)
    sync_seed(c)


def _002(c):
    """Flyt personer/døgn fra ældre versioner til husstandsindstillinger (v0.3: globale, v0.5: kolonner på households)."""
    first = c.execute("SELECT MIN(id) FROM households").fetchone()[0]
    g = {r["key"]: r["value"] for r in c.execute("SELECT key,value FROM settings")}
    if "persons" in g and "adults" not in g:
        g["adults"] = g["persons"]
    keys = ("adults", "children", "child_food_pct", "days")
    for k in keys:
        if k in g and first:
            c.execute("INSERT OR IGNORE INTO household_settings(household_id,key,value) VALUES(?,?,?)", (first, k, g[k]))
    c.execute("DELETE FROM settings WHERE key IN ('persons','adults','children','child_food_pct','days')")
    hc = columns(c, "households")
    for k in keys:
        if k in hc:
            c.execute(f"INSERT OR IGNORE INTO household_settings(household_id,key,value) SELECT id,'{k}',{k} FROM households")
    if "checked" in columns(c, "items") and first:          # v0.2-v0.4: afkrydsning lå på punktet
        c.execute("INSERT OR IGNORE INTO item_checks(household_id,item_id,checked) SELECT ?,id,1 FROM items WHERE checked=1", (first,))


SINGLE_ITEMS = ("Vådservietter", "Affaldsposer til afføring", "Powerbank/batteripakke", "Lommelygte", "FM-radio")


def _003(c):
    """Punkter, man blot skal have ét af, bliver til flueben. Punkter med et ændret mål røres ikke.

    Registrerede varer slettes ikke. En husstand med mindst 1 på lager får fluebenet sat."""
    lots = columns(c, "lots")                                # tom: lageret findes ikke (nyinstallation)
    # Partier uden husstand hører til den første, som inventory.001 (kører efter denne) også afgør det
    first = "(SELECT MIN(id) FROM households)"
    owner = f"COALESCE(l.household_id, {first})" if "household_id" in lots else first
    for name in SINGLE_ITEMS:
        r = c.execute("SELECT id FROM items WHERE name=? AND kind='stock' AND target_fixed=1 "
                      "AND target_per_person=0 AND target_per_person_day=0", (name,)).fetchone()
        if not r:
            continue
        c.execute("UPDATE items SET kind='check' WHERE id=?", (r["id"],))
        if lots:
            c.execute("INSERT OR IGNORE INTO item_checks(household_id,item_id,checked) "
                      f"SELECT h.id, p.item_id, 1 FROM lots l JOIN products p ON p.id=l.product_id "
                      f"JOIN households h ON h.id={owner} "
                      "WHERE p.item_id=? AND (l.expires IS NULL OR l.expires>=date('now','localtime')) "
                      "GROUP BY h.id HAVING SUM(l.qty*p.amount)>=1", (r["id"],))


def sync_seed(c):
    """Tilføj punkter fra seed.json, der mangler. Eksisterende punkter og mål røres ikke."""
    with open(SEED, encoding="utf-8") as f:
        seed = json.load(f)
    order = {s: i for i, s in enumerate(seed["sections"])}
    for i, it in enumerate(seed["items"]):
        c.execute(
            "INSERT OR IGNORE INTO items(section,name,unit,kind,tracks_expiry,optional,target_fixed,"
            "target_per_person,target_per_person_day,source,sort) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (it["s"], it["n"], it.get("u", "stk"), it.get("k", "stock"), it.get("e", 1), it.get("o", 0),
             it.get("f", 0), it.get("pp", 0), it.get("ppd", 0), it.get("src", ""), order.get(it["s"], 99) * 100 + i))


MIGRATIONS = [Migration("checklist.001", _001), Migration("checklist.002", _002),
              Migration("checklist.003", _003)]
