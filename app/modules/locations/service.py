"""Placeringer i et træ pr. husstand, f.eks. Bryggers › Skab eller Skur › Hylde 2.

Antal partier pr. placering hentes via porten StockReader. Sletning spørger andre moduler
('location.before_delete') og lader dem flytte deres data ('location.delete').
"""
from ...core import context
from ...core.audit import log
from ...core.db import rows
from ...core.errors import Conflict, Invalid, NotFound
from ...core.ports import NullStock, StockReader
from ...core.registry import registry

SEPARATORS = ("/", ">", "›")


def split(path: str) -> list[str]:
    for sep in SEPARATORS[1:]:
        path = path.replace(sep, "/")
    parts = [p.strip() for p in (path or "").split("/") if p.strip()]
    if not parts:
        raise Invalid("Tom placering")
    if any(len(p) > 60 for p in parts):
        raise Invalid("Navne på placeringer må højst være 60 tegn")
    return parts


def _child(c, parent, name, hid):
    r = c.execute("SELECT id FROM locations WHERE household_id=? AND COALESCE(parent_id,0)=? AND name=? COLLATE NOCASE",
                  (hid, parent or 0, name)).fetchone()
    return r["id"] if r else None


def _get(c, lid, hid):
    r = c.execute("SELECT * FROM locations WHERE id=? AND household_id=?", (lid, hid)).fetchone()
    if not r:
        raise NotFound("Placering findes ikke")
    return r


class Directory:
    """Implementering af porten LocationDirectory."""
    def exists(self, c, location_id, household_id):
        return bool(c.execute("SELECT 1 FROM locations WHERE id=? AND household_id=?", (location_id, household_id)).fetchone())

    def resolve(self, c, path, household_id, create):
        parent = None
        for name in split(path):
            lid = _child(c, parent, name, household_id)
            if lid is None:
                if not create:
                    raise NotFound(f"Placering findes ikke: {path}")
                lid = c.execute("INSERT INTO locations(name,parent_id,household_id) VALUES(?,?,?)",
                                (name, parent, household_id)).lastrowid
                log(c, "location", f"Placering oprettet: {name}")
            parent = lid
        return parent

    def descendants(self, c, location_id):
        return [r[0] for r in c.execute(
            "WITH RECURSIVE d(id) AS (SELECT ? UNION ALL SELECT l.id FROM locations l JOIN d ON l.parent_id=d.id) "
            "SELECT id FROM d", (location_id,))]

    def paths(self, c, household_id):
        return {r["id"]: r["path"] for r in c.execute(
            "SELECT lp.id, lp.path FROM location_paths lp JOIN locations l ON l.id=lp.id WHERE l.household_id=?",
            (household_id,))}


directory = Directory()


def tree(c, hid) -> list[dict]:
    per = registry.get(StockReader, NullStock()).per_location(c, hid)
    locs = rows(c.execute(
        "SELECT l.id, l.name, l.parent_id, l.note, lp.path, lp.depth FROM locations l "
        "JOIN location_paths lp ON lp.id=l.id WHERE l.household_id=? ORDER BY lp.path COLLATE NOCASE", (hid,)))
    by_id = {l["id"]: l for l in locs}
    for l in locs:
        l["lots_here"], l["lots_total"] = per.get(l["id"], 0), 0
    for l in locs:                                   # summer op gennem træet
        p = l
        while p:
            p["lots_total"] += l["lots_here"]
            p = by_id.get(p["parent_id"])
    return locs


def create(c, hid, name=None, path=None, parent_id=None, note=None, note_set=False) -> int:
    if path:
        lid = directory.resolve(c, path, hid, create=True)
    elif name:
        n = split(name)[0]
        if parent_id is not None:
            _get(c, parent_id, hid)
        if _child(c, parent_id, n, hid):
            raise Conflict("Placeringen findes allerede")
        lid = c.execute("INSERT INTO locations(name,parent_id,household_id) VALUES(?,?,?)", (n, parent_id, hid)).lastrowid
        log(c, "location", f"Placering oprettet: {n}")
    else:
        raise Invalid("name eller path kræves")
    if note_set:
        c.execute("UPDATE locations SET note=? WHERE id=?", (note or None, lid))
    return lid


def patch(c, hid, lid, data: dict) -> None:
    r = _get(c, lid, hid)
    name = split(data["name"])[0] if data.get("name") else r["name"]
    parent = r["parent_id"]
    if "parent_id" in data:
        parent = data["parent_id"] or None
        if parent is not None:
            _get(c, parent, hid)
            if parent in directory.descendants(c, lid):
                raise Invalid("En placering kan ikke ligge i sig selv eller en underplacering")
    other = _child(c, parent, name, hid)
    if other and other != lid:
        raise Conflict("Der findes allerede en placering med det navn samme sted")
    c.execute("UPDATE locations SET name=?, parent_id=?, note=? WHERE id=?",
              (name, parent, data.get("note", r["note"]) or None, lid))
    log(c, "location", f"Placering ændret: {name}")


def delete(c, hid, lid, move_to=None) -> dict:
    """Underplaceringer rykker et niveau op. Partier flyttes af lagermodulet (move_to=0: ingen placering)."""
    r = _get(c, lid, hid)
    if move_to:
        _get(c, move_to, hid)
        if move_to in directory.descendants(c, lid):
            raise Invalid("Kan ikke flytte til en underplacering af den, der slettes")
    registry.emit("location.before_delete", c, lid, move_to)
    for ch in c.execute("SELECT id, name FROM locations WHERE parent_id=?", (lid,)).fetchall():
        if _child(c, r["parent_id"], ch["name"], hid):
            raise Conflict(f"Underplaceringen '{ch['name']}' findes allerede et niveau op. Omdøb den først")
    moved = registry.collect("location.delete", c, lid, move_to)
    c.execute("UPDATE locations SET parent_id=? WHERE parent_id=?", (r["parent_id"], lid))
    c.execute("DELETE FROM locations WHERE id=?", (lid,))
    log(c, "location", f"Placering slettet: {r['name']}")
    return {"ok": True, "moved_lots": moved.get("moved_lots", 0)}


# ---------- lyttere ----------

def on_household_delete(c, hid, move_to, name):
    """Flyt hele træet ind under en placering med husstandens navn i den nye husstand, ellers slet det."""
    if not move_to:
        c.execute("UPDATE locations SET parent_id=NULL WHERE household_id=?", (hid,))
        c.execute("DELETE FROM locations WHERE household_id=?", (hid,))
        return {}
    root = _child(c, None, name, move_to) or c.execute(
        "INSERT INTO locations(name,parent_id,household_id) VALUES(?,NULL,?)", (name, move_to)).lastrowid
    c.execute("UPDATE locations SET parent_id=? WHERE household_id=? AND parent_id IS NULL", (root, hid))
    n = c.execute("UPDATE locations SET household_id=? WHERE household_id=?", (move_to, hid)).rowcount
    return {"moved_locations": n}


def summary(c, hid, s):
    return {"locations": c.execute("SELECT COUNT(*) FROM locations WHERE household_id=?", (hid,)).fetchone()[0]}


def current() -> int:
    return context.require_household()
