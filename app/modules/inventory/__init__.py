"""Lager: indkøb (partier) med antal, købs- og udløbsdato, forbrug og udløbsvarsler."""
from ...core.db import rows
from ...core.module import Module, SettingSpec
from ...core.ports import StockReader
from . import api, schema, service


def setup(reg):
    reg.provide(StockReader, service.stock)
    reg.on("status", lambda c, hid, s: service.alerts(c, s, hid), order=20)
    reg.on("household.summary", service.summary, order=20)
    reg.on("product.before_delete", service.on_product_before_delete)
    reg.on("household.before_delete", service.on_household_before_delete)
    reg.on("household.delete", service.on_household_delete, order=20)
    reg.on("location.before_delete", service.on_location_before_delete)
    reg.on("location.delete", service.on_location_delete)
    reg.on("settings.validate", service.validate_settings)
    reg.on("export", lambda c: {"lots": rows(c.execute("SELECT * FROM lots"))})


module = Module(
    name="inventory",
    title="Lager",
    description="Indkøb med antal, købs- og udløbsdato, forbrug (ældste først) og udløbsvarsler",
    requires=("catalog", "households"),
    migrations=schema.MIGRATIONS,
    router=api.router,
    settings=[
        SettingSpec("warn_days", 30, 1, 3650, "global", "Varsel"),
        SettingSpec("crit_days", 7, 0, 3650, "global", "Kritisk"),
    ],
    setup=setup,
    frontend="inventory",
)
