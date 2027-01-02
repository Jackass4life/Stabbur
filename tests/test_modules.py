"""Domænemodulerne: CRUD og samspil gennem porte og hooks."""
import os

from fastapi.testclient import TestClient

from conftest import PW, Api, build

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "v05.db")


def test_auth_users_crud(api):
    uid = api.post("/users", json={"username": "mette", "password": "medlem1234"})["id"]
    api.post("/users", json={"username": "Mette", "password": "medlem1234"}, expect=409)
    api.patch(f"/users/{uid}", json={"role": "admin"})
    api.patch(f"/users/{uid}", json={"role": "medlem"})
    api.delete("/users/1", expect=400)                 # ikke sig selv
    api.post("/auth/logout")
    api.get("/status", expect=401)
    api.post("/auth/login", json={"username": "mette", "password": "medlem1234"})
    api.get("/users", expect=403)


def test_backup_and_export_are_admin_only(api):
    api.post("/users", json={"username": "mette", "password": "medlem1234"})
    api.post("/auth/logout")
    api.post("/auth/login", json={"username": "mette", "password": "medlem1234"})
    api.get("/backup", expect=403)
    api.get("/export", expect=403)


def test_null_names_and_non_positive_consumption_are_rejected(api):
    pid = api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
    lot = api.post("/lots", json={"product_id": pid, "qty": 2})["id"]
    for body in ({"name": None}, {"name": "  "}, {"item": None}):
        api.patch(f"/products/{pid}", json=body, expect=400)
    api.patch("/items/1", json={"name": None}, expect=400)
    api.patch("/items/1", json={"checked": None}, expect=400)
    api.patch(f"/lots/{lot}", json={"qty": None}, expect=400)
    for qty in (0, -5):
        api.post("/consume", json={"product_id": pid, "qty": qty}, expect=400)
    assert api.get("/lots")[0]["qty"] == 2


def test_login_throttle(tmp_path):
    with TestClient(build(tmp_path)) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        for _ in range(5):
            a.post("/auth/login", json={"username": "admin", "password": "forkert!!"}, expect=401)
        a.post("/auth/login", json={"username": "admin", "password": PW}, expect=429)


def test_checklist_targets_scale_with_household(api):
    api.put("/settings", json={"adults": 2, "children": 2, "child_food_pct": 50})
    items = {x["name"]: x for x in api.get("/items")}
    assert items["Drikkevand"]["target"] == 36            # 4 personer × 3 L × 3 døgn
    assert round(items["Knækbrød"]["target"]) == 1500     # (2 + 2·0,5) × 500 g
    iid = api.post("/items", json={"section": "Dyr", "name": "Kattegrus", "unit": "kg"})["id"]
    api.patch(f"/items/{iid}", json={"name": "Kattesand", "target_fixed": 10})
    api.delete(f"/items/{iid}")


def test_catalog_blocks_deleting_item_with_products(api):
    api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})
    water = next(x for x in api.get("/items") if x["name"] == "Drikkevand")
    api.delete(f"/items/{water['id']}", expect=409)


def test_inventory_fefo_and_alerts(api):
    pid = api.post("/products", json={"barcode": "5701", "name": "Makrel", "item": "Konserves kød", "amount": 125})["id"]
    old = api.post("/lots", json={"product_id": pid, "qty": 2, "expires": "2000-01-01"})["id"]
    api.post("/lots", json={"product_id": pid, "qty": 3, "expires": "2099-01-01"})
    s = api.get("/status")
    assert s["counts"]["expired"] == 1
    meat = next(x for x in s["items"] if x["name"].startswith("Konserves kød"))
    assert meat["have"] == 375 and meat["expired"] == 250
    r = api.post("/consume", json={"product_id": pid, "qty": 3})
    assert r["used"][0]["lot_id"] == old and r["short"] == 0
    assert api.get("/lookup/5701")["product"]["stock"][0]["qty"] == 2


def test_locations_tree_and_delete_moves_lots(api):
    pid = api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
    skab = api.post("/locations", json={"path": "Bryggers/Skab"})["id"]
    hylde = api.post("/locations", json={"path": "Skur > Hylde 2", "note": "venstre"})["id"]
    api.post("/lots", json={"product_id": pid, "qty": 4, "location": "skur/hylde 2"})
    tree = {l["path"]: l for l in api.get("/locations")}
    assert tree["Skur"]["lots_total"] == 1 and tree["Skur › Hylde 2"]["note"] == "venstre"
    skur = tree["Skur"]["id"]
    api.patch(f"/locations/{skur}", json={"parent_id": hylde}, expect=400)   # ingen cyklus
    assert len(api.get(f"/lots?location_id={skur}")) == 1
    api.delete(f"/locations/{hylde}", expect=409)                              # partier skal flyttes
    assert api.delete(f"/locations/{hylde}?move_to={skab}")["moved_lots"] == 1
    assert api.get("/lots")[0]["location"] == "Bryggers › Skab"


def test_households_isolate_data_and_delete_moves_it(api):
    pid = api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
    api.post("/lots", json={"product_id": pid, "qty": 10})
    sommer = api.post("/households", json={"name": "Sommerhus", "settings": {"adults": 2, "children": 2, "days": 7}})["id"]
    api.post("/households", json={"name": "sommerhus"}, expect=409)
    api.post(f"/households/{sommer}/select")
    s = api.get("/status")
    assert s["settings"]["household"] == "Sommerhus" and s["settings"]["days"] == 7
    assert next(x for x in s["items"] if x["name"] == "Drikkevand")["have"] == 0
    api.post("/locations", json={"path": "Skur/Hylde 2"})
    api.post("/lots", json={"product_id": pid, "qty": 4, "location": "Skur/Hylde 2"})
    api.post("/households/1/select")
    api.delete(f"/households/{sommer}", expect=409)
    r = api.delete(f"/households/{sommer}?move_to=1")
    assert r["moved_lots"] == 1 and r["moved_locations"] == 2
    paths = [l["path"] for l in api.get("/locations")]
    assert "Sommerhus › Skur › Hylde 2" in paths
    api.delete("/households/1", expect=400)                                    # mindst én


def test_audit_and_backup(api):
    api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})
    log = api.get("/log")
    assert log[0]["username"] == "admin" and log[0]["household"] == "Hjem"
    data = api.get("/export")
    assert {"items", "products", "lots", "locations", "households"} <= set(data)
    assert api.c.get("/api/backup").content[:15] == b"SQLite format 3"


def test_log_names_what_was_removed(api):
    """Efter en sletning er partiet væk, så historikken er det eneste spor."""
    pid = api.post("/products", json={"name": "Vand", "item": "Drikkevand", "amount": 1.5})["id"]
    first = api.post("/lots", json={"product_id": pid, "qty": 3})["id"]
    api.patch(f"/lots/{first}", json={"qty": 2})
    api.delete(f"/lots/{first}")
    api.post("/lots", json={"product_id": pid, "qty": 4})
    api.post("/households", json={"name": "Sommerhus"})
    api.delete(f"/products/{pid}")                              # partierne ryger med
    texts = [e["text"] for e in api.get("/log?stock=true")]
    assert texts == ["Slettet fra varekartoteket: Vand", "-4 Vand", "+4 Vand", "-2 Vand", "Vand: 3 → 2", "+3 Vand"]


def test_upgrade_from_v05(tmp_path):
    """En database fra v0.5 skal virke uændret efter opgradering."""
    with TestClient(build(tmp_path, db=FIXTURE)) as client:
        a = Api(client)
        a.post("/auth/login", json={"username": "admin", "password": PW})
        s = a.get("/status")
        assert s["settings"]["adults"] == 3 and s["settings"]["children"] == 1 and s["settings"]["child_food_pct"] == 50
        assert next(x for x in s["items"] if x["name"].startswith("Pinkoder"))["checked"]
        assert a.get("/lots")[0]["location"] == "Bryggers › Skab"
        hs = {h["name"]: h for h in a.get("/households")}
        assert hs["Sommerhus"]["days"] == 7 and hs["Sommerhus"]["lots"] == 1


def test_single_items_become_checks_without_losing_data(tmp_path):
    """Opgradering: varer på lager giver flueben og slettes ikke. Ændrede mål røres ikke."""
    with TestClient(build(tmp_path)) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        # Tilbage til tilstanden før opgraderingen
        from app.core.db import tx
        with tx() as c:
            c.execute("UPDATE items SET kind='stock', unit='stk', target_fixed=1 WHERE name IN ('Lommelygte','FM-radio')")
            c.execute("UPDATE items SET target_fixed=2 WHERE name='FM-radio'")
            c.execute("DELETE FROM schema_migrations WHERE id='checklist.003'")
        pid = a.post("/products", json={"name": "Pandelampe", "item": "Lommelygte"})["id"]
        a.post("/lots", json={"product_id": pid, "qty": 1})
        # Som i ældre databaser: partiet har ingen husstand, før inventory.001 har kørt
        with tx() as c:
            c.execute("UPDATE lots SET household_id=NULL")
            c.execute("DELETE FROM schema_migrations WHERE id='inventory.001'")
    with TestClient(build(tmp_path)) as client:
        a = Api(client)
        a.post("/auth/login", json={"username": "admin", "password": PW})
        items = {x["name"]: x for x in a.get("/status")["items"]}
        assert items["Lommelygte"]["kind"] == "check" and items["Lommelygte"]["checked"]
        assert items["FM-radio"]["kind"] == "stock"
        assert [l["name"] for l in a.get("/lots")] == ["Pandelampe"]
