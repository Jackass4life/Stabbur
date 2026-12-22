"""Tjeklisten fra 'Dit hjemmeberedskab': punkter, mål pr. person/døgn, afkrydsning og 'hvor klar er vi'."""
from ...core.db import rows, tx
from ...core.module import Module, SettingSpec
from ...core.ports import ItemDirectory
from . import api, schema, service


def _status(c, hid, s):
    cov = service.coverage(c, hid, s)
    return {"items": cov, "readiness": service.readiness(cov)}


def _summary(c, hid, s):
    r = service.readiness(service.coverage(c, hid, s))
    return {"readiness": r["pct"], "done": r["done"], "total": r["total"]}


def _startup():
    with tx() as c:
        schema.sync_seed(c)


def setup(reg):
    reg.provide(ItemDirectory, service.directory)
    reg.on("startup", _startup)
    reg.on("status", _status, order=10)
    reg.on("household.summary", _summary, order=10)
    reg.on("settings.validate", service.validate_settings)
    reg.on("export", lambda c: {"items": rows(c.execute("SELECT * FROM items")),
                                "item_checks": rows(c.execute("SELECT * FROM item_checks"))})


module = Module(
    name="checklist",
    title="Tjekliste",
    description="Myndighedernes tjekliste og Fødevarestyrelsens forslag som mål, beregnet pr. husstand",
    requires=("households",),
    migrations=schema.MIGRATIONS,
    router=api.router,
    settings=[
        SettingSpec("adults", 2, 0, 50, "household", "Voksne"),
        SettingSpec("children", 0, 0, 50, "household", "Børn"),
        SettingSpec("child_food_pct", 100, 0, 200, "household", "Børns madbehov"),
        SettingSpec("days", 3, 1, 365, "household", "Døgn"),
    ],
    setup=setup,
    frontend="checklist",
)
