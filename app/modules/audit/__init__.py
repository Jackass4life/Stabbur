"""Historik: viser hændelsesloggen (hvem gjorde hvad, i hvilken husstand). Selve loggen skrives af kernen."""
from ...core.http import Router

from ...core import context
from ...core.db import rows, tx
from ...core.module import Module

router = Router(prefix="/api")


@router.get("/log")
def get_log(limit: int = 30):
    hid = context.household()
    with tx() as c:
        has_hh = bool(c.execute("SELECT 1 FROM sqlite_master WHERE name='households'").fetchone())
        name = "(SELECT name FROM households h WHERE h.id=e.household_id)" if has_hh else "NULL"
        return rows(c.execute(f"SELECT e.*, {name} AS household FROM events e "
                              "WHERE e.household_id=? OR e.household_id IS NULL ORDER BY e.id DESC LIMIT ?",
                              (hid, max(1, min(limit, 500)))))


module = Module(
    name="audit",
    title="Historik",
    description="Hændelseslog med bruger og husstand",
    requires=("auth",),
    router=router,
    frontend="audit",
)
