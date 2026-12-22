"""Varekartotek med stregkoder og opslag i Open Food Facts. Fælles for alle husstande."""
from ...core.db import rows
from ...core.module import Module
from . import api, schema, service


def setup(reg):
    reg.on("item.before_delete", service.block_item_delete)
    reg.on("export", lambda c: {"products": rows(c.execute("SELECT * FROM products"))})


module = Module(
    name="catalog",
    title="Varekartotek",
    description="Varer med stregkode, indhold pr. stk og opslag i Open Food Facts",
    requires=("checklist",),
    migrations=schema.MIGRATIONS,
    router=api.router,
    setup=setup,
    frontend="catalog",
)
