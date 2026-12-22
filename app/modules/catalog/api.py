from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core.db import tx
from . import service

router = Router(prefix="/api")


class ProductIn(BaseModel):
    barcode: Optional[str] = None
    name: str
    brand: Optional[str] = None
    item: str
    amount: float = 1
    shelf_days: Optional[int] = None


class ProductPatch(BaseModel):
    barcode: Optional[str] = None
    name: Optional[str] = None
    brand: Optional[str] = None
    item: Optional[str] = None
    amount: Optional[float] = None
    shelf_days: Optional[int] = None


@router.get("/lookup/{barcode}")
def lookup(barcode: str):
    with tx() as c:
        return service.lookup(c, barcode)


@router.get("/products")
def search(q: str = ""):
    with tx() as c:
        return service.search(c, q)


@router.get("/products/{pid}")
def get(pid: int):
    with tx() as c:
        return service.get(c, pid)


@router.post("/products")
def create(body: ProductIn):
    with tx() as c:
        return {"id": service.create(c, **body.model_dump())}


@router.patch("/products/{pid}")
def patch(pid: int, body: ProductPatch):
    with tx() as c:
        service.patch(c, pid, body.model_dump(exclude_unset=True))
        return {"ok": True}


@router.delete("/products/{pid}")
def delete(pid: int):
    with tx() as c:
        service.delete(c, pid)
        return {"ok": True}
