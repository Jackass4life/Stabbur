"""Historik: viser hændelsesloggen (hvem gjorde hvad, i hvilken husstand). Selve loggen skrives af kernen."""
from ...core.http import Router

from ...core import context
from ...core.db import rows, tx
from ...core.module import Module

router = Router(prefix="/api")


@router.get("/log")
def get_log(limit: int = 30, stock: bool = False):
    """stock=true: kun det, der har ændret lager eller varekartotek (det Historik viser)."""
    hid = context.household()
    with tx() as c:
        has_hh = bool(c.execute("SELECT 1 FROM sqlite_master WHERE name='households'").fetchone())
        name = "(SELECT name FROM households h WHERE h.id=e.household_id)" if has_hh else "NULL"
        only = (" AND (e.kind IN ('add','use','qty') OR (e.kind='delete' AND "
                "(e.product_id IS NOT NULL OR e.lot_id IS NOT NULL)))") if stock else ""
        return rows(c.execute(f"SELECT e.*, {name} AS household FROM events e "
                              f"WHERE (e.household_id=? OR e.household_id IS NULL){only} ORDER BY e.id DESC LIMIT ?",
                              (hid, max(1, min(limit, 500)))))


module = Module(
    name="audit",
    title="Historik",
    description="Hændelseslog med bruger og husstand",
    requires=("auth",),
    router=router,
    frontend="audit",
)
