"""Husstande (f.eks. Hjem og Sommerhus) og brugerens valgte husstand. Påkrævet: alt data hører til en husstand."""
from ...core import context
from ...core.db import rows
from ...core.module import Module
from ...core.ports import HouseholdDirectory
from . import api, schema, service


def _context_hook(request, c, is_public):
    u = context.user()
    return [context.set_household(service.current_for_user(c, u["id"]) if u else None)]


def setup(reg):
    reg.provide(HouseholdDirectory, service.directory)
    reg.on("request.context", _context_hook, order=20)
    reg.on("settings.extra", lambda c, hid: {"household_id": hid, "household": service.directory.name(c, hid)})
    reg.on("status", lambda c, hid, s: {"households": [{"id": h["id"], "name": h["name"]} for h in service.directory.all(c)]})
    reg.on("export", lambda c: {"households": rows(c.execute("SELECT * FROM households")),
                                "household_settings": rows(c.execute("SELECT * FROM household_settings"))})


module = Module(
    name="households",
    title="Husstande",
    description="Flere husstande, f.eks. hjem og sommerhus, hver med egne data",
    requires=("auth",),
    required=True,
    migrations=schema.MIGRATIONS,
    router=api.router,
    setup=setup,
    frontend="households",
)
