"""Placeringer i flere niveauer pr. husstand. Valgfrit: uden modulet har partier blot ingen placering."""
from ...core.db import rows
from ...core.module import Module
from ...core.ports import LocationDirectory
from . import api, schema, service


def setup(reg):
    reg.provide(LocationDirectory, service.directory)
    reg.on("status", lambda c, hid, s: {"locations": service.tree(c, hid)}, order=30)
    reg.on("household.summary", service.summary, order=30)
    reg.on("household.delete", service.on_household_delete, order=10)
    reg.on("export", lambda c: {"locations": rows(c.execute("SELECT * FROM locations"))})


module = Module(
    name="locations",
    title="Placeringer",
    description="Placeringer i et træ, f.eks. Skur › Hylde 2, med flytning og sletning",
    requires=("households",),
    migrations=schema.MIGRATIONS,
    router=api.router,
    setup=setup,
    frontend="locations",
)
