from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core import context, settings
from ...core.db import tx
from . import service

router = Router(prefix="/api/items")


class ItemIn(BaseModel):
    section: str = "Andet"
    name: str
    unit: str = "stk"
    kind: str = "stock"
    tracks_expiry: bool = True
    optional: bool = False


class ItemPatch(BaseModel):
    name: Optional[str] = None
    section: Optional[str] = None
    unit: Optional[str] = None
    tracks_expiry: Optional[bool] = None
    optional: Optional[bool] = None
    checked: Optional[bool] = None
    target_fixed: Optional[float] = None
    target_per_person: Optional[float] = None
    target_per_person_day: Optional[float] = None
    source: Optional[str] = None


@router.get("")
def list_items():
    hid = context.require_household()
    with tx() as c:
        return service.coverage(c, hid, settings.get(c, hid))


@router.post("")
def create(body: ItemIn):
    with tx() as c:
        return {"id": service.create(c, **body.model_dump())}


@router.patch("/{iid}")
def patch(iid: int, body: ItemPatch):
    with tx() as c:
        service.patch(c, iid, body.model_dump(exclude_unset=True))
        return {"ok": True}


@router.delete("/{iid}")
def delete(iid: int):
    with tx() as c:
        service.delete(c, iid)
        return {"ok": True}
