"""Kernens egne endpoints: sundhed, aktive moduler, samlet status og indstillinger."""
from datetime import date

from .http import Router

from . import context, settings
from .db import tx
from .registry import registry

router = Router(prefix="/api")
PUBLIC = ("/api/health", "/api/modules")


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/modules")
def modules():
    """Aktive moduler. Frontenden indlæser kun disse."""
    return [{"name": m.name, "title": m.title, "description": m.description, "frontend": m.frontend,
             "required": m.required, "requires": list(m.requires)} for m in registry.modules.values()]


@router.get("/status")
def status():
    """Samlet status: kernen leverer indstillinger og dato, modulerne bidrager med resten via hooket 'status'."""
    hid = context.household()
    with tx() as c:
        s = settings.get(c, hid)
        s.update(registry.collect("settings.extra", c, hid))   # f.eks. husstandens navn
        out = {"settings": s, "today": date.today().isoformat(), "modules": list(registry.modules)}
        out.update(registry.collect("status", c, hid, s))
        return out


@router.get("/settings")
def get_settings():
    with tx() as c:
        return settings.get(c, context.household())


@router.put("/settings")
def put_settings(body: dict):
    with tx() as c:
        return settings.put(c, context.household(), body)
