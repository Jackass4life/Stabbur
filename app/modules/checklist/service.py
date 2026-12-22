"""Tjeklisten: punkter, mål, afkrydsning og beregning af hvor klar en husstand er.

Lagerbeholdningen hentes gennem porten StockReader. Uden inventory-modulet virker tjeklisten
stadig, men som ren afkrydsningsliste (alt lager tæller 0).
"""
from datetime import date

from ...core import context
from ...core.audit import log
from ...core.db import rows, update
from ...core.errors import Conflict, Invalid, NotFound
from ...core.ports import NullStock, StockReader
from ...core.registry import registry

FOOD_SECTION = "Mad"


def persons(s: dict, section: str) -> float:
    """Personer et punkt dimensioneres efter. Børn vægtes med child_food_pct i sektionen Mad."""
    w = s["child_food_pct"] / 100 if section == FOOD_SECTION else 1
    return s["adults"] + s["children"] * w


def target_of(it: dict, s: dict) -> float:
    p = persons(s, it["section"])
    return it["target_fixed"] + it["target_per_person"] * p + it["target_per_person_day"] * p * s["days"]


def coverage(c, hid: int, s: dict) -> list[dict]:
    """Status pr. punkt for husstanden. pct=None betyder 'uden mål'."""
    stock = registry.get(StockReader, NullStock()).by_item(c, hid, date.today().isoformat())
    out = []
    for it in rows(c.execute("SELECT i.*, COALESCE(ic.checked,0) AS hh_checked FROM items i "
                             "LEFT JOIN item_checks ic ON ic.item_id=i.id AND ic.household_id=? ORDER BY i.sort, i.name",
                             (hid,))):
        sm = stock.get(it["id"], {})
        have, expired = round(sm.get("have") or 0, 2), round(sm.get("expired") or 0, 2)
        checked = bool(it["hh_checked"])
        if it["kind"] == "check":
            target, pct = 1, 100 if checked else 0
        else:
            target = round(target_of(it, s), 2)
            pct = None if target <= 0 else round(min(have / target, 9.99) * 100)
        daily = it["target_per_person_day"] * persons(s, it["section"])
        out.append({
            "id": it["id"], "section": it["section"], "name": it["name"], "unit": it["unit"], "kind": it["kind"],
            "optional": bool(it["optional"]), "checked": checked, "tracks_expiry": bool(it["tracks_expiry"]),
            "target": target, "have": have, "expired": expired,
            "missing": round(max(target - have, 0), 2) if it["kind"] == "stock" else (0 if checked else 1),
            "pct": pct, "days_covered": round(have / daily, 1) if daily > 0 and it["kind"] == "stock" else None,
            "source": it["source"], "target_fixed": it["target_fixed"],
            "target_per_person": it["target_per_person"], "target_per_person_day": it["target_per_person_day"],
        })
    return out


def readiness(cov: list[dict]) -> dict:
    req = [x for x in cov if x["pct"] is not None and not (x["optional"] and x["kind"] == "check")]
    if not req:
        return {"pct": 0, "done": 0, "total": 0}
    return {"pct": round(sum(min(x["pct"], 100) for x in req) / len(req)),
            "done": sum(1 for x in req if x["pct"] >= 100), "total": len(req)}


class Directory:
    """Implementering af porten ItemDirectory."""
    def resolve(self, c, ref):
        if isinstance(ref, int) or str(ref).isdigit():
            r = c.execute("SELECT id FROM items WHERE id=?", (int(ref),)).fetchone()
        else:
            r = (c.execute("SELECT id FROM items WHERE name=? COLLATE NOCASE", (ref,)).fetchone()
                 or c.execute("SELECT id FROM items WHERE name LIKE ? ORDER BY sort", (f"{ref}%",)).fetchone())
        if not r:
            raise Invalid(f"Ukendt punkt: {ref}")
        return r["id"]

    def info(self, c, item_id):
        r = c.execute("SELECT id, name, section, unit, kind, tracks_expiry, sort FROM items WHERE id=?", (item_id,)).fetchone()
        return dict(r) if r else None

    def all(self, c):
        return {r["id"]: dict(r) for r in c.execute("SELECT id, name, section, unit, kind, tracks_expiry, sort FROM items")}


directory = Directory()

# ---------- CRUD ----------
ITEM_FIELDS = {"name", "section", "unit", "tracks_expiry", "optional", "target_fixed", "target_per_person",
               "target_per_person_day", "source"}


def create(c, section, name, unit, kind, tracks_expiry, optional) -> int:
    if kind not in ("stock", "check"):
        raise Invalid("kind skal være stock eller check")
    if c.execute("SELECT 1 FROM items WHERE name=?", (name,)).fetchone():
        raise Conflict("Punktet findes")
    iid = c.execute("INSERT INTO items(section,name,unit,kind,tracks_expiry,optional,source,sort) "
                    "VALUES(?,?,?,?,?,?,'eget punkt',9000)",
                    (section, name, unit, kind, int(tracks_expiry), int(optional))).lastrowid
    log(c, "item", f"Punkt oprettet: {name}")
    return iid


def patch(c, iid: int, data: dict) -> None:
    if not c.execute("SELECT 1 FROM items WHERE id=?", (iid,)).fetchone():
        raise NotFound("Punkt findes ikke")
    empty = [k for k, v in data.items() if v is None or (k in ("name", "section") and not v.strip())]
    if empty:
        raise Invalid("Feltet må ikke være tomt: " + ", ".join(empty))
    if "checked" in data:                       # afkrydsning gælder kun den valgte husstand
        c.execute("INSERT INTO item_checks(household_id,item_id,checked) VALUES(?,?,?) "
                  "ON CONFLICT(household_id,item_id) DO UPDATE SET checked=excluded.checked",
                  (context.require_household(), iid, int(data.pop("checked"))))
    data = {k: (int(v) if isinstance(v, bool) else v) for k, v in data.items() if k in ITEM_FIELDS}
    for k in ("target_fixed", "target_per_person", "target_per_person_day"):
        if k in data and not (data[k] >= 0):
            raise Invalid("Mål skal være tal ≥ 0")
    if "name" in data and c.execute("SELECT 1 FROM items WHERE name=? AND id<>?", (data["name"], iid)).fetchone():
        raise Conflict("Et punkt med det navn findes allerede")
    update(c, "items", data, "id=?", (iid,))


def delete(c, iid: int) -> None:
    r = c.execute("SELECT name FROM items WHERE id=?", (iid,)).fetchone()
    if not r:
        raise NotFound("Punkt findes ikke")
    registry.emit("item.before_delete", c, iid)        # catalog afviser, hvis der er varer på punktet
    c.execute("DELETE FROM items WHERE id=?", (iid,))
    log(c, "delete", f"Punkt slettet: {r['name']}")


def validate_settings(s: dict) -> None:
    if s.get("adults", 1) + s.get("children", 0) < 1:
        raise Invalid("Husstanden skal have mindst én person")
