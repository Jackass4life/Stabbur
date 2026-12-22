from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core.db import tx
from . import service

router = Router(prefix="/api/locations")


class LocationIn(BaseModel):
    name: Optional[str] = None
    path: Optional[str] = None          # "Skur/Hylde 2" opretter manglende niveauer
    parent_id: Optional[int] = None
    note: Optional[str] = None


class LocationPatch(BaseModel):
    name: Optional[str] = None
    parent_id: Optional[int] = None     # 0 = flyt til øverste niveau
    note: Optional[str] = None


@router.get("")
def tree():
    with tx() as c:
        return service.tree(c, service.current())


@router.post("")
def create(body: LocationIn):
    with tx() as c:
        return {"id": service.create(c, service.current(), body.name, body.path, body.parent_id, body.note,
                                     note_set="note" in body.model_fields_set)}


@router.get("/resolve")
def resolve(path: str):
    with tx() as c:
        return {"id": service.directory.resolve(c, path, service.current(), create=False)}


@router.patch("/{lid}")
def patch(lid: int, body: LocationPatch):
    with tx() as c:
        service.patch(c, service.current(), lid, body.model_dump(exclude_unset=True))
        return {"ok": True}


@router.delete("/{lid}")
def delete(lid: int, move_to: Optional[int] = None):
    with tx() as c:
        return service.delete(c, service.current(), lid, move_to)
