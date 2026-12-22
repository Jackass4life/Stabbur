"""Nødprint: PDF'en og hvornår det trykte regnes for forældet."""
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.core import settings
from app.core.db import tx
from app.modules.printout import service
from conftest import PW, Api, build


def add_water(api, qty=1):
    pid = next((p["id"] for p in api.get("/products") if p["name"] == "Vand"), None) or \
        api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
    return api.post("/lots", json={"product_id": pid, "qty": qty, "expires": "2099-01-01"})["id"]


def state(api):
    return api.get("/status")["printout"]


def test_empty_stock_is_not_nagged_but_unprinted_stock_is(api):
    assert state(api)["outdated"] is False
    add_water(api)
    assert state(api)["outdated"] is True and state(api)["printed_at"] is None


def test_pdf_is_recorded_and_changes_are_counted(api):
    a = add_water(api, 6)
    b = add_water(api, 2)
    r = api.post("/printout")
    assert r.content.startswith(b"%PDF") and "attachment" in r.headers["content-disposition"]
    assert state(api)["outdated"] is False
    api.post("/consume", json={"lot_id": a, "qty": 1})
    api.delete(f"/lots/{b}")
    add_water(api)
    p = state(api)
    assert (p["added"], p["changed"], p["removed"], p["outdated"]) == (1, 1, 1, False)
    api.put("/settings", json={"print_changes": 3})
    assert state(api)["outdated"] is True


def test_old_print_is_outdated_only_if_something_changed(api):
    add_water(api)
    api.post("/printout")
    later = date.today() + timedelta(days=45)
    with tx() as c:
        assert service.state(c, 1, settings.get(c, 1), later)["outdated"] is False
    add_water(api)
    with tx() as c:
        assert service.state(c, 1, settings.get(c, 1), later)["outdated"] is True


def test_pdf_handles_odd_text_and_many_rows(api):
    pid = api.post("/products", json={"name": "Æblemos 🍎 Łódź " + "meget lang " * 15, "item": "Drikkevand", "amount": 1})["id"]
    for i in range(150):
        api.post("/lots", json={"product_id": pid, "qty": i + 1, "expires": "2000-01-01", "note": "øverst"})
    assert api.post("/printout").content.startswith(b"%PDF")


def test_printout_needs_csrf_header_and_can_be_disabled(api, tmp_path):
    assert api.c.post("/api/printout").status_code == 403
    other = tmp_path / "other"
    other.mkdir()
    with TestClient(build(other, disabled=["printout"])) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        assert "printout" not in a.get("/status")
        a.post("/printout", expect=405)
