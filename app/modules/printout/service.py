"""Hvad stod der på det sidste print, og hvad er ændret siden?"""
import json
from datetime import date, datetime

from ...core import context
from ...core.audit import log
from ...core.ports import NullStock, StockReader
from ...core.registry import registry

TIME = "%Y-%m-%d %H:%M"


def lots(c, hid: int) -> list[dict]:
    """Alle partier i husstanden, sorteret som på papiret. Tom, hvis lagermodulet er slået fra."""
    return registry.get(StockReader, NullStock()).listing(c, hid)


def snapshot(items: list[dict]) -> dict:
    return {l["uid"]: [l["qty"], l["expires"], l["location"]] for l in items}


def diff(old: dict, new: dict) -> dict:
    return {"added": len(new.keys() - old.keys()), "removed": len(old.keys() - new.keys()),
            "changed": sum(1 for k in new.keys() & old.keys() if new[k] != old[k])}


def state(c, hid: int, s: dict, today: date | None = None) -> dict:
    """Er det trykte forældet? Ja, hvis der er ændret meget, eller det er gammelt og noget er ændret."""
    now = snapshot(lots(c, hid))
    r = c.execute("SELECT printed_at, username, snapshot FROM printouts WHERE household_id=?", (hid,)).fetchone()
    if not r:
        return {"printed_at": None, "days": None, "added": len(now), "removed": 0, "changed": 0,
                "outdated": bool(now)}
    d = diff(json.loads(r["snapshot"]), now)
    days = ((today or date.today()) - datetime.strptime(r["printed_at"], TIME).date()).days
    total = sum(d.values())
    return {"printed_at": r["printed_at"], "username": r["username"], "days": days, **d,
            "outdated": total >= s["print_changes"] or (total > 0 and days >= s["print_days"])}


def record(c, hid: int, items: list[dict], printed_at: str) -> None:
    c.execute("INSERT OR REPLACE INTO printouts(household_id,printed_at,username,snapshot) VALUES(?,?,?,?)",
              (hid, printed_at, context.username(), json.dumps(snapshot(items))))
    log(c, "print", "Nødprint hentet som PDF")


def on_household_delete(c, hid, move_to, name):
    c.execute("DELETE FROM printouts WHERE household_id=?", (hid,))
