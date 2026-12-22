"""Husstande: navn, note og hvilken husstand en bruger arbejder i.

Husstandens øvrige data (personer, lager, placeringer, afkrydsninger) ejes af andre moduler.
De lytter på hooks og rydder op eller flytter deres egne data, når en husstand slettes (Open/Closed).
"""
from ...core import context, settings
from ...core.audit import log
from ...core.db import rows
from ...core.errors import Conflict, Invalid, NotFound
from ...core.registry import registry


class Directory:
    """Implementering af porten HouseholdDirectory."""
    def exists(self, c, household_id):
        return bool(c.execute("SELECT 1 FROM households WHERE id=?", (household_id,)).fetchone())

    def name(self, c, household_id):
        r = c.execute("SELECT name FROM households WHERE id=?", (household_id,)).fetchone()
        return r["name"] if r else None

    def all(self, c):
        return rows(c.execute("SELECT id, name, note FROM households ORDER BY id"))


directory = Directory()


def current_for_user(c, user_id: int) -> int | None:
    r = c.execute("SELECT h.id FROM household_selection s JOIN households h ON h.id=s.household_id WHERE s.user_id=?",
                  (user_id,)).fetchone() or c.execute("SELECT id FROM households ORDER BY id LIMIT 1").fetchone()
    return r["id"] if r else None


def _get(c, hid):
    r = c.execute("SELECT * FROM households WHERE id=?", (hid,)).fetchone()
    if not r:
        raise NotFound("Husstand findes ikke")
    return r


def _name(n: str) -> str:
    n = (n or "").strip()
    if not 1 <= len(n) <= 40:
        raise Invalid("Navnet skal være 1-40 tegn")
    return n


def list_all(c) -> list[dict]:
    """Alle husstande med deres indstillinger og nøgletal fra modulerne (hooket 'household.summary')."""
    out = []
    for h in rows(c.execute("SELECT id, name, note, created_at FROM households ORDER BY id")):
        s = settings.get(c, h["id"])
        h.update(settings.household_scoped(s))
        h.update(registry.collect("household.summary", c, h["id"], s))
        h["current"] = h["id"] == context.household()
        out.append(h)
    return out


def create(c, name: str, note: str | None, values: dict) -> int:
    n = _name(name)
    if c.execute("SELECT 1 FROM households WHERE name=?", (n,)).fetchone():
        raise Conflict("En husstand med det navn findes allerede")
    hid = c.execute("INSERT INTO households(name,note) VALUES(?,?)", (n, note or None)).lastrowid
    settings.put(c, hid, settings.household_scoped(values) or {})
    if set(values) - set(settings.household_scoped(values)):
        raise Invalid("Ukendte indstillinger: " + ", ".join(sorted(set(values) - set(settings.household_scoped(values)))))
    log(c, "household", f"Husstand oprettet: {n}")
    return hid


def select(c, user_id: int, hid: int) -> dict:
    h = _get(c, hid)
    c.execute("INSERT OR REPLACE INTO household_selection(user_id,household_id) VALUES(?,?)", (user_id, hid))
    return {"id": h["id"], "name": h["name"]}


def update(c, hid: int, name=None, note=None, values: dict | None = None, note_set: bool = False) -> None:
    h = _get(c, hid)
    if name is not None:
        n = _name(name)
        if c.execute("SELECT 1 FROM households WHERE name=? AND id<>?", (n, hid)).fetchone():
            raise Conflict("En husstand med det navn findes allerede")
        c.execute("UPDATE households SET name=? WHERE id=?", (n, hid))
    if note_set:
        c.execute("UPDATE households SET note=? WHERE id=?", (note or None, hid))
    if values:
        settings.put(c, hid, values)
    log(c, "household", f"Husstand ændret: {name or h['name']}")


def delete(c, hid: int, move_to: int | None) -> dict:
    """Kun admin. Modulerne tjekker først ('household.before_delete') og flytter/sletter så deres data."""
    context.require_admin()
    h = _get(c, hid)
    if c.execute("SELECT COUNT(*) FROM households").fetchone()[0] == 1:
        raise Invalid("Der skal være mindst én husstand")
    if move_to is not None and (move_to == hid or not directory.exists(c, move_to)):
        raise Invalid("Ugyldig husstand at flytte til")
    registry.emit("household.before_delete", c, hid, move_to)     # kan afvise, f.eks. hvis der er lager
    moved = registry.collect("household.delete", c, hid, move_to, h["name"])
    nxt = move_to or c.execute("SELECT id FROM households WHERE id<>? ORDER BY id LIMIT 1", (hid,)).fetchone()["id"]
    c.execute("UPDATE household_selection SET household_id=? WHERE household_id=?", (nxt, hid))
    c.execute("DELETE FROM household_settings WHERE household_id=?", (hid,))
    c.execute("UPDATE events SET household_id=NULL WHERE household_id=?", (hid,))
    c.execute("DELETE FROM households WHERE id=?", (hid,))
    log(c, "household", f"Husstand slettet: {h['name']}")
    return {"ok": True, **moved}
