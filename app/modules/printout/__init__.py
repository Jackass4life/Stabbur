"""Nødprint: hele husstandens lager som PDF, og en påmindelse når det trykte er forældet."""
from ...core.module import Module, SettingSpec
from . import api, schema, service


def setup(reg):
    reg.on("status", lambda c, hid, s: {"printout": service.state(c, hid, s)}, order=40)
    reg.on("household.delete", service.on_household_delete)


module = Module(
    name="printout",
    title="Nødprint",
    description="PDF af lager, udløbsdatoer og mangler, med påmindelse om at printe igen",
    requires=("households", "checklist"),
    migrations=schema.MIGRATIONS,
    router=api.router,
    settings=[
        SettingSpec("print_days", 30, 1, 3650, "global", "Dage mellem print"),
        SettingSpec("print_changes", 10, 1, 100000, "global", "Ændringer før nyt print"),
    ],
    setup=setup,
    frontend="printout",
)
