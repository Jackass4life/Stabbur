"""SKABELON for et nyt modul. Mapper der starter med _ indlæses ikke.

Sådan bruger du den:
  1. Kopiér mappen:      cp -r app/modules/_template app/modules/noter
  2. Kopiér frontenden:  cp app/static/js/modules/_template.js app/static/js/modules/noter.js
  3. Ret name/frontend nedenfor til "noter" og tilpas tabeller, endpoints og visninger.
  4. Genstart. Modulet er nu aktivt (MODULES=all) og kan slås fra med DISABLED_MODULES=noter.

Eksemplet: korte noter pr. husstand (f.eks. "Nøgle til skuret ligger under potten").
Det viser de fire ting, et modul typisk gør:
  - ejer sine egne tabeller (migrationer)
  - har sit eget API (router)
  - bidrager til fælles flader via hooks (status, eksport, sletning af husstand)
  - kender kun kernen, aldrig andre moduler direkte
"""
from typing import Optional

from ...core.http import Router
from pydantic import BaseModel

from ...core import context
from ...core.audit import log
from ...core.db import rows, tx
from ...core.errors import Invalid, NotFound
from ...core.module import Migration, Module

# ---------- data (migrationer skal være idempotente og have et fast id) ----------


def _001(c):
    c.execute("""CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY, household_id INTEGER NOT NULL, text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')))""")


# ---------- regler (ingen HTTP her: rejs domænefejl fra core.errors) ----------


def list_notes(c, hid):
    return rows(c.execute("SELECT * FROM notes WHERE household_id=? ORDER BY id DESC", (hid,)))


def add_note(c, hid, text):
    text = (text or "").strip()
    if not 1 <= len(text) <= 500:
        raise Invalid("Noten skal være 1-500 tegn")
    nid = c.execute("INSERT INTO notes(household_id,text) VALUES(?,?)", (hid, text)).lastrowid
    log(c, "note", f"Note oprettet: {text[:40]}")
    return nid


def delete_note(c, hid, nid):
    if c.execute("DELETE FROM notes WHERE id=? AND household_id=?", (nid, hid)).rowcount == 0:
        raise NotFound("Noten findes ikke")


# ---------- API ----------

router = Router(prefix="/api/notes")


class NoteIn(BaseModel):
    text: str


@router.get("")
def get_notes():
    with tx() as c:
        return list_notes(c, context.require_household())


@router.post("")
def post_note(body: NoteIn):
    with tx() as c:
        return {"id": add_note(c, context.require_household(), body.text)}


@router.delete("/{nid}")
def del_note(nid: int):
    with tx() as c:
        delete_note(c, context.require_household(), nid)
        return {"ok": True}


# ---------- forbind modulet til resten via hooks ----------


def setup(reg):
    reg.on("status", lambda c, hid, s: {"notes": list_notes(c, hid)[:3]}, order=50)
    reg.on("household.delete", lambda c, hid, move_to, name: c.execute(
        "UPDATE notes SET household_id=? WHERE household_id=?", (move_to, hid)) if move_to else
        c.execute("DELETE FROM notes WHERE household_id=?", (hid,)))
    reg.on("export", lambda c: {"notes": rows(c.execute("SELECT * FROM notes"))})


module = Module(
    name="template",
    title="Noter (skabelon)",
    description="Korte noter pr. husstand",
    requires=("households",),
    migrations=[Migration("template.001", _001)],
    router=router,
    setup=setup,
    frontend="_template",
)
