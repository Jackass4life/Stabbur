"""Varekartoteket: varer med stregkode, tilknyttet et punkt på tjeklisten. Fælles for alle husstande.

Punktet slås op via porten ItemDirectory, beholdning via StockReader (valgfri).
"""
from ...core import context
from ...core.audit import log
from ...core.db import rows, update
from ...core.errors import Conflict, Invalid, NotFound
from ...core.ports import ItemDirectory, NullStock, StockReader
from ...core.registry import registry
from . import off


def _items() -> ItemDirectory:
    return registry.get(ItemDirectory)


def _stock() -> StockReader:
    return registry.get(StockReader, NullStock())


def _with_item(c, p: dict, items: dict | None = None) -> dict:
    it = (items.get(p["item_id"]) if items is not None else _items().info(c, p["item_id"])) or {}
    p.update(item=it.get("name"), section=it.get("section"), unit=it.get("unit"),
             tracks_expiry=it.get("tracks_expiry"), _sort=it.get("sort", 0))
    return p


def get(c, pid: int) -> dict:
    r = c.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
    if not r:
        raise NotFound("Vare findes ikke")
    p = _with_item(c, dict(r))
    p["stock"] = _stock().by_product(c, pid, context.require_household())
    return p


def search(c, q: str = "") -> list[dict]:
    totals = _stock().totals_by_product(c, context.require_household())
    items = _items().all(c)                          # ét opslag i stedet for ét pr. vare
    out = []
    for p in rows(c.execute("SELECT * FROM products ORDER BY name")):
        p = _with_item(c, p, items)
        if q and not any(q.lower() in str(v or "").lower() for v in (p["name"], p["barcode"], p["item"])):
            continue
        t = totals.get(p["id"], {})
        p["stock"], p["stock_all"] = t.get("here", 0), t.get("all", 0)
        out.append(p)
    return sorted(out, key=lambda p: (p.pop("_sort"), p["name"].lower()))


def lookup(c, barcode: str) -> dict:
    r = c.execute("SELECT id FROM products WHERE barcode=?", (barcode,)).fetchone()
    if r:
        return {"source": "local", "product": get(c, r["id"])}
    hit = off.lookup(barcode)
    return {"source": "off", "suggestion": hit} if hit else {"source": "none"}


def create(c, barcode, name, brand, item, amount, shelf_days) -> int:
    if not (name or "").strip():
        raise Invalid("Navn mangler")
    if amount is not None and amount <= 0:
        raise Invalid("Indhold skal være over 0")
    if barcode and c.execute("SELECT 1 FROM products WHERE barcode=?", (barcode,)).fetchone():
        raise Conflict("Stregkoden findes allerede")
    pid = c.execute("INSERT INTO products(barcode,name,brand,item_id,amount,shelf_days) VALUES(?,?,?,?,?,?)",
                    (barcode or None, name.strip(), brand, _items().resolve(c, item), amount or 1, shelf_days)).lastrowid
    log(c, "product", f"Oprettet: {name}", product_id=pid)
    return pid


def patch(c, pid: int, data: dict) -> None:
    if not c.execute("SELECT 1 FROM products WHERE id=?", (pid,)).fetchone():
        raise NotFound("Vare findes ikke")
    if "name" in data and not (data["name"] or "").strip():
        raise Invalid("Navn mangler")
    if "item" in data:
        if not data["item"]:
            raise Invalid("Punkt mangler")
        data["item_id"] = _items().resolve(c, data.pop("item"))
    if data.get("barcode") and c.execute("SELECT 1 FROM products WHERE barcode=? AND id<>?", (data["barcode"], pid)).fetchone():
        raise Conflict("Stregkoden findes allerede")
    if "amount" in data and not (data["amount"] or 0) > 0:
        raise Invalid("Indhold skal være over 0")
    update(c, "products", data, "id=?", (pid,))


def delete(c, pid: int) -> None:
    r = c.execute("SELECT name FROM products WHERE id=?", (pid,)).fetchone()
    if not r:
        raise NotFound("Vare findes ikke")
    registry.emit("product.before_delete", c, pid)     # lageret noterer, hvad der ryger med
    c.execute("DELETE FROM products WHERE id=?", (pid,))
    log(c, "delete", f"Slettet fra varekartoteket: {r['name']}", product_id=pid)


def block_item_delete(c, item_id: int) -> None:
    """Lytter på 'item.before_delete': et punkt med varer kan ikke slettes."""
    n = c.execute("SELECT COUNT(*) FROM products WHERE item_id=?", (item_id,)).fetchone()[0]
    if n:
        raise Conflict(f"Punktet har {n} vare(r). Flyt dem med 'ret #id punkt=…' eller slet dem først")
