from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core import context, settings
from ...core.db import tx
from . import service

router = Router(prefix="/api")


class LotIn(BaseModel):
    product_id: int
    qty: float = 1
    purchased: Optional[str] = None
    expires: Optional[str] = None
    location_id: Optional[int] = None
    location: Optional[str] = None          # alternativt en sti, f.eks. "Skur/Hylde 2" (skal findes)
    note: Optional[str] = None


class LotPatch(BaseModel):
    household_id: Optional[int] = None      # flyt partiet til en anden husstand
    qty: Optional[float] = None
    purchased: Optional[str] = None
    expires: Optional[str] = None
    location_id: Optional[int] = None
    note: Optional[str] = None


class ConsumeIn(BaseModel):
    product_id: Optional[int] = None
    lot_id: Optional[int] = None
    qty: float = 1


@router.get("/lots")
def search(q: str = "", item: str = "", status: str = "", location_id: Optional[int] = None):
    hid = context.require_household()
    with tx() as c:
        return service.search(c, settings.get(c, hid), hid, q, item, status, location_id)


@router.post("/lots")
def add(body: LotIn):
    with tx() as c:
        return {"id": service.add(c, context.require_household(), **body.model_dump())}


@router.patch("/lots/{lid}")
def patch(lid: int, body: LotPatch):
    with tx() as c:
        service.patch(c, context.require_household(), lid, body.model_dump(exclude_unset=True))
        return {"ok": True}


@router.delete("/lots/{lid}")
def delete(lid: int):
    with tx() as c:
        service.delete(c, context.require_household(), lid)
        return {"ok": True}


@router.post("/consume")
def consume(body: ConsumeIn):
    with tx() as c:
        return service.consume(c, context.require_household(), body.qty, body.product_id, body.lot_id)
