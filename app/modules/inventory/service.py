"""Lageret: partier (indkøb), forbrug efter først-udløbne-først-ud og udløbsstatus.

Placeringer bruges gennem porten LocationDirectory og er valgfrie.
Modulet læser (aldrig skriver) varer og punkter, som det har erklæret afhængighed af.
"""
from datetime import date, timedelta

from ...core import context
from ...core.audit import log
from ...core.db import rows, update
from ...core.errors import Conflict, Invalid, NotFound
from ...core.ports import HouseholdDirectory, LocationDirectory, NullLocations
from ...core.registry import registry

LOT_SELECT = """
SELECT l.id, l.qty, l.purchased, l.expires, l.location_id, l.note, l.household_id,
       p.id AS product_id, p.name, p.brand, p.barcode, p.amount,
       i.id AS item_id, i.name AS item, i.section, i.unit, i.sort AS _sort
FROM lots l JOIN products p ON p.id = l.product_id JOIN items i ON i.id = p.item_id
"""


def _locs() -> LocationDirectory:
    return registry.get(LocationDirectory, NullLocations())


def parse_date(s):
    if s in (None, "", "-"):
        return None
    try:
        return date.fromisoformat(s).isoformat()
    except ValueError:
        raise Invalid(f"Ugyldig dato: {s} (forventer YYYY-MM-DD)")


def expiry_status(expires, s: dict, today: date | None = None):
    """(status, dage tilbage). Ren funktion: let at teste og genbruge."""
    if not expires:
        return "none", None
    d = (date.fromisoformat(expires) - (today or date.today())).days
    if d < 0:
        return "expired", d
    if d <= s["crit_days"]:
        return "critical", d
    if d <= s["warn_days"]:
        return "warning", d
    return "ok", d


def _enrich(c, lots: list[dict], s: dict, hid: int) -> list[dict]:
    paths = _locs().paths(c, hid) if lots else {}
    today = date.today()
    for l in lots:
        l["status"], l["days_left"] = expiry_status(l["expires"], s, today)
        l["location"] = paths.get(l["location_id"])
        l.pop("_sort", None)
    return lots


def _own(c, lid: int, hid: int) -> dict:
    r = c.execute("SELECT * FROM lots WHERE id=? AND household_id=?", (lid, hid)).fetchone()
    if not r:
        raise NotFound("Parti findes ikke i denne husstand")
    return dict(r)


def _product_name(c, pid: int) -> str:
    return c.execute("SELECT name FROM products WHERE id=?", (pid,)).fetchone()["name"]


def _check_location(c, loc_id, hid):
    if loc_id is not None and not _locs().exists(c, loc_id, hid):
        raise NotFound("Placering findes ikke i husstanden")


# ---------- læsning ----------

def search(c, s, hid, q="", item="", status="", location_id=None) -> list[dict]:
    where, args = "", []
    if location_id == 0:
        where = " AND l.location_id IS NULL"
    elif location_id:
        ids = _locs().descendants(c, location_id)
        where = f" AND l.location_id IN ({','.join('?' * len(ids))})"
        args = ids
    res = rows(c.execute(LOT_SELECT + " WHERE l.household_id=? AND i.name LIKE ?" + where +
                         " ORDER BY i.sort, l.expires IS NULL, l.expires, p.name", (hid, f"{item}%", *args)))
    res = _enrich(c, res, s, hid)
    if q:
        ql = q.lower()
        res = [l for l in res if any(ql in str(v or "").lower() for v in (l["name"], l["barcode"], l["location"]))]
    return [l for l in res if l["status"] in status.split(",")] if status else res


def alerts(c, s, hid) -> dict:
    # Kun partier inden for varslet hentes; resten af lageret rører vi ikke (bruger indekset household_id, expires).
    until = (date.today() + timedelta(days=s["warn_days"])).isoformat()
    lots = _enrich(c, rows(c.execute(LOT_SELECT + " WHERE l.household_id=? AND l.expires IS NOT NULL AND l.expires<=? "
                                     "ORDER BY l.expires", (hid, until))), s, hid)
    al = [l for l in lots if l["status"] in ("expired", "critical", "warning")]
    return {"alerts": al, "counts": {k: sum(1 for l in al if l["status"] == k) for k in ("expired", "critical", "warning")}}


# ---------- skrivning ----------

def add(c, hid, product_id, qty, purchased, expires, location_id, location, note) -> int:
    if not qty or qty <= 0:
        raise Invalid("Antal skal være over 0")
    p = c.execute("SELECT name FROM products WHERE id=?", (product_id,)).fetchone()
    if not p:
        raise NotFound("Vare findes ikke")
    if location_id is None and location:
        location_id = _locs().resolve(c, location, hid, create=False)
    _check_location(c, location_id, hid)
    lid = c.execute("INSERT INTO lots(product_id,qty,purchased,expires,location_id,note,household_id,uid) "
                    "VALUES(?,?,?,?,?,?,?,lower(hex(randomblob(8))))",
                    (product_id, qty, parse_date(purchased) or date.today().isoformat(), parse_date(expires),
                     location_id, note, hid)).lastrowid
    log(c, "add", f"+{qty:g} {p['name']}", product_id, lid, qty)
    return lid


def patch(c, hid, lid, data: dict) -> None:
    before = _own(c, lid, hid)
    if "qty" in data and data["qty"] is None:
        raise Invalid("Antal mangler")
    for k in ("purchased", "expires"):
        if k in data:
            data[k] = parse_date(data[k])
    target = data.get("household_id") or hid
    if "household_id" in data:
        if not registry.get(HouseholdDirectory).exists(c, target):
            raise NotFound("Husstand findes ikke")
        if target != hid and "location_id" not in data:
            data["location_id"] = None            # placeringen hører til den gamle husstand
    if data.get("location_id") is not None:
        _check_location(c, data["location_id"], target)
    update(c, "lots", data, "id=?", (lid,))
    if data.get("qty") is not None and data["qty"] <= 0:
        c.execute("DELETE FROM lots WHERE id=?", (lid,))
    name, old, new = _product_name(c, before["product_id"]), before["qty"], data.get("qty")
    if new is not None and new != old:
        log(c, "qty", f"{name}: {old:g} → {max(new, 0):g}", before["product_id"], lid, new - old)
    else:
        log(c, "edit", f"{name} ændret", before["product_id"], lid)


def delete(c, hid, lid) -> None:
    l = _own(c, lid, hid)
    c.execute("DELETE FROM lots WHERE id=?", (lid,))
    log(c, "delete", f"-{l['qty']:g} {_product_name(c, l['product_id'])}", l["product_id"], lid, l["qty"])


def consume(c, hid, qty, product_id=None, lot_id=None) -> dict:
    """Forbrug. Uden lot_id bruges partiet med tidligste udløb først (FEFO)."""
    if not qty > 0:
        raise Invalid("Antal skal være over 0")
    if lot_id:
        ls = rows(c.execute("SELECT * FROM lots WHERE id=? AND household_id=?", (lot_id, hid)))
    elif product_id:
        ls = rows(c.execute("SELECT * FROM lots WHERE product_id=? AND household_id=? "
                            "ORDER BY expires IS NULL, expires, purchased", (product_id, hid)))
    else:
        raise Invalid("product_id eller lot_id kræves")
    if not ls:
        raise NotFound("Intet på lager i denne husstand")
    left, used = qty, []
    for l in ls:
        if left <= 0:
            break
        take = min(l["qty"], left)
        if take >= l["qty"]:
            c.execute("DELETE FROM lots WHERE id=?", (l["id"],))
        else:
            c.execute("UPDATE lots SET qty=qty-? WHERE id=?", (take, l["id"]))
        used.append({"lot_id": l["id"], "qty": take, "expires": l["expires"]})
        left -= take
    pid = ls[0]["product_id"]
    name = _product_name(c, pid)
    log(c, "use", f"-{qty - left:g} {name}", pid, None, qty - left)
    return {"used": used, "short": round(left, 3), "name": name}


# ---------- porten StockReader ----------

class Stock:
    def by_item(self, c, household_id, today):
        return {r["item_id"]: dict(r) for r in c.execute(
            "SELECT p.item_id, "
            "SUM(CASE WHEN l.expires IS NULL OR l.expires>=? THEN l.qty*p.amount ELSE 0 END) AS have, "
            "SUM(CASE WHEN l.expires<? THEN l.qty*p.amount ELSE 0 END) AS expired "
            "FROM lots l JOIN products p ON p.id=l.product_id WHERE l.household_id=? GROUP BY p.item_id",
            (today, today, household_id))}

    def by_product(self, c, product_id, household_id):
        from ...core import settings
        s = settings.get(c, household_id)
        return _enrich(c, rows(c.execute(LOT_SELECT + " WHERE p.id=? AND l.household_id=? ORDER BY l.expires IS NULL, l.expires",
                                         (product_id, household_id))), s, household_id)

    def listing(self, c, household_id):
        res = rows(c.execute(
            "SELECT l.id, l.qty, l.expires, l.location_id, l.note, l.uid, "
            "p.name, p.amount, i.name AS item, i.section, i.unit "
            "FROM lots l JOIN products p ON p.id=l.product_id JOIN items i ON i.id=p.item_id "
            "WHERE l.household_id=? ORDER BY i.sort, i.name, l.expires IS NULL, l.expires, p.name", (household_id,)))
        paths = _locs().paths(c, household_id) if res else {}
        for r in res:
            r["location"] = paths.get(r["location_id"])
        return res

    def totals_by_product(self, c, household_id):
        return {r["product_id"]: {"here": r["here"], "all": r["total"]} for r in c.execute(
            "SELECT product_id, SUM(CASE WHEN household_id=? THEN qty ELSE 0 END) AS here, SUM(qty) AS total "
            "FROM lots GROUP BY product_id", (household_id,))}

    def per_location(self, c, household_id):
        return {r["location_id"]: r["n"] for r in c.execute(
            "SELECT location_id, COUNT(*) AS n FROM lots WHERE household_id=? AND location_id IS NOT NULL GROUP BY location_id",
            (household_id,))}


stock = Stock()


# ---------- lyttere på andre modulers hændelser ----------

def on_location_before_delete(c, location_id, move_to):
    n = c.execute("SELECT COUNT(*) FROM lots WHERE location_id=?", (location_id,)).fetchone()[0]
    if n and move_to is None:
        raise Conflict(f"Der ligger {n} parti(er) her. Angiv hvor de skal flyttes hen")


def on_location_delete(c, location_id, move_to):
    n = c.execute("UPDATE lots SET location_id=? WHERE location_id=?", (move_to or None, location_id)).rowcount
    return {"moved_lots": n}


def on_product_before_delete(c, pid):
    """Partierne slettes sammen med varen (cascade). Skriv i hver husstands historik, hvad der forsvandt."""
    name = _product_name(c, pid)
    for r in rows(c.execute("SELECT household_id, SUM(qty) AS qty FROM lots WHERE product_id=? GROUP BY household_id", (pid,))):
        log(c, "delete", f"-{r['qty']:g} {name}", pid, None, r["qty"], household_id=r["household_id"])


def on_household_before_delete(c, hid, move_to):
    n = c.execute("SELECT COUNT(*) FROM lots WHERE household_id=?", (hid,)).fetchone()[0]
    if n and move_to is None:
        raise Conflict(f"Husstanden har {n} parti(er). Angiv hvilken husstand de skal flyttes til")


def on_household_delete(c, hid, move_to, name):
    n = c.execute("UPDATE lots SET household_id=? WHERE household_id=?", (move_to, hid)).rowcount if move_to else 0
    return {"moved_lots": n}


def summary(c, hid, s):
    a = alerts(c, s, hid)["counts"]
    return {"lots": c.execute("SELECT COUNT(*) FROM lots WHERE household_id=?", (hid,)).fetchone()[0],
            "expired": a["expired"], "critical": a["critical"]}


def validate_settings(s: dict) -> None:
    if s.get("crit_days", 0) > s.get("warn_days", 10**9):
        raise Invalid("Kritisk skal være mindre end eller lig med varsel")
