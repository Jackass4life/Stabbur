from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core import context
from ...core.db import tx
from . import service

router = Router(prefix="/api/households")


class HouseholdIn(BaseModel):
    name: str
    note: Optional[str] = None
    settings: dict = {}          # husstandsindstillinger fra modulerne, f.eks. {"adults": 2, "days": 7}


class HouseholdPatch(BaseModel):
    name: Optional[str] = None
    note: Optional[str] = None
    settings: dict = {}


@router.get("")
def list_households():
    with tx() as c:
        return service.list_all(c)


@router.post("")
def create(body: HouseholdIn):
    with tx() as c:
        return {"id": service.create(c, body.name, body.note, body.settings)}


@router.post("/{hid}/select")
def select(hid: int):
    with tx() as c:
        return service.select(c, context.user()["id"], hid)


@router.patch("/{hid}")
def update(hid: int, body: HouseholdPatch):
    with tx() as c:
        service.update(c, hid, body.name, body.note, body.settings, note_set="note" in body.model_fields_set)
        return {"ok": True}


@router.delete("/{hid}")
def delete(hid: int, move_to: Optional[int] = None):
    with tx() as c:
        return service.delete(c, hid, move_to)
