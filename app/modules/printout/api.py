from datetime import datetime

from fastapi.responses import Response

from ...core import context, settings
from ...core.db import tx
from ...core.http import Router
from ...core.ports import HouseholdDirectory
from ...core.registry import registry
from . import service

router = Router(prefix="/api")


@router.post("/printout")
def printout():
    """POST, fordi hentningen også registreres som 'sidst printet' (og dermed er CSRF-beskyttet)."""
    from . import pdf                                # fpdf2 og Pillow hentes først, når der printes
    hid = context.require_household()
    printed_at = datetime.now().strftime(service.TIME)
    with tx() as c:
        s = settings.get(c, hid)
        house = next(h for h in registry.get(HouseholdDirectory).all(c) if h["id"] == hid)
        items = registry.collect("status", c, hid, s).get("items", [])
        lots = service.lots(c, hid)
        body = pdf.build(household=house["name"], note=house["note"], settings=s, printed_at=printed_at,
                         lots=lots, items=items)
        service.record(c, hid, lots, printed_at)      # først når PDF'en faktisk er bygget
    return Response(body, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="stabbur-{printed_at[:10]}.pdf"', "Cache-Control": "no-store"})
