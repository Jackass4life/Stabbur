"""Kernen og modulsystemet: valg af moduler, afhængigheder, og at moduler kan slås fra."""
import pytest
from fastapi.testclient import TestClient

from app.core.config import Config
from app.core.loader import discover, select
from conftest import PW, Api, build


def names(mods):
    return [m.name for m in mods]


def test_all_modules_are_discovered():
    assert {"auth", "households", "checklist", "catalog", "inventory", "locations", "audit", "backup"} <= set(discover())


def test_dependencies_come_first():
    order = names(select(discover(), Config(modules=["all"], disabled=[])))
    for before, after in [("auth", "households"), ("checklist", "catalog"), ("catalog", "inventory")]:
        assert order.index(before) < order.index(after)


def test_required_modules_cannot_be_disabled():
    with pytest.raises(RuntimeError, match="påkrævet"):
        select(discover(), Config(modules=["all"], disabled=["auth"]))


def test_missing_dependency_is_reported():
    with pytest.raises(RuntimeError, match="kræver catalog"):
        select(discover(), Config(modules=["all"], disabled=["catalog"]))


def test_unknown_module_is_reported():
    with pytest.raises(RuntimeError, match="Ukendte moduler"):
        select(discover(), Config(modules=["all"], disabled=["findesikke"]))


def test_minimal_install_only_required_modules(tmp_path):
    with TestClient(build(tmp_path, modules=["auth"])) as client:
        a = Api(client)
        assert sorted(m["name"] for m in a.get("/modules")) == ["auth", "households"]
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        s = a.get("/status")
        assert "items" not in s and "alerts" not in s and s["households"]
        a.get("/lots", expect=404)                     # modulets endpoints findes ikke


def test_checklist_works_without_inventory(tmp_path):
    with TestClient(build(tmp_path, disabled=["inventory", "locations"])) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        s = a.get("/status")
        assert "locations" not in s and "alerts" not in s
        water = next(x for x in s["items"] if x["name"] == "Drikkevand")
        assert water["have"] == 0 and water["target"] == 18
        pin = next(x for x in s["items"] if x["name"].startswith("Pinkoder"))
        a.patch(f"/items/{pin['id']}", json={"checked": True})
        assert a.get("/status")["readiness"]["done"] == 1


def test_inventory_works_without_locations(tmp_path):
    with TestClient(build(tmp_path, disabled=["locations"])) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        pid = a.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
        a.post("/lots", json={"product_id": pid, "qty": 2})
        a.post("/lots", json={"product_id": pid, "qty": 2, "location_id": 1}, expect=404)
        assert a.get("/lots")[0]["location"] is None


def test_csrf_header_required(api):
    r = api.c.post("/api/items", json={"name": "x"})
    assert r.status_code == 403


def test_settings_are_owned_by_modules(api):
    s = api.put("/settings", json={"adults": 3, "warn_days": 40})
    assert s["adults"] == 3 and s["warn_days"] == 40
    api.put("/settings", json={"nonsense": 1}, expect=400)
    api.put("/settings", json={"adults": 0, "children": 0}, expect=400)     # checklist-regel
    api.put("/settings", json={"crit_days": 50, "warn_days": 10}, expect=400)  # inventory-regel
