"""Indstillinger. Modulerne erklærer deres egne (SettingSpec); kernen gemmer, validerer og fletter dem.

Globale værdier ligger i `settings`, husstandsværdier i `household_settings`.
Validering på tværs af felter (f.eks. "mindst én person") leveres af modulerne via hooket 'settings.validate'.
"""
from .errors import Invalid
from .registry import registry

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS household_settings (
    household_id INTEGER NOT NULL,
    key          TEXT NOT NULL,
    value        TEXT NOT NULL,
    PRIMARY KEY (household_id, key)
);
"""


def specs() -> dict:
    out = {}
    for m in registry.modules.values():
        for s in m.settings:
            out[s.key] = s
    return out


def get(c, household_id: int | None) -> dict:
    sp = specs()
    g = {r["key"]: r["value"] for r in c.execute("SELECT key,value FROM settings")}
    h = {r["key"]: r["value"] for r in c.execute(
        "SELECT key,value FROM household_settings WHERE household_id=?", (household_id,))} if household_id else {}
    out = {}
    for k, s in sp.items():
        src = h if s.scope == "household" else g
        try:
            out[k] = int(float(src.get(k, s.default)))
        except ValueError:
            out[k] = s.default
    return out


def put(c, household_id: int | None, values: dict) -> dict:
    sp = specs()
    cur = get(c, household_id)
    for k, v in values.items():
        s = sp.get(k)
        if not s:
            raise Invalid(f"Ukendt indstilling: {k}")
        try:
            v = int(v)
        except (TypeError, ValueError):
            raise Invalid(f"{s.label or k} skal være et heltal")
        if not s.lo <= v <= s.hi:
            raise Invalid(f"{s.label or k} skal være mellem {s.lo} og {s.hi}")
        cur[k] = v
    registry.emit("settings.validate", cur)        # modulernes regler på tværs af felter
    for k in values:
        if sp[k].scope == "household":
            c.execute("INSERT OR REPLACE INTO household_settings(household_id,key,value) VALUES(?,?,?)",
                      (household_id, k, str(cur[k])))
        else:
            c.execute("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", (k, str(cur[k])))
    return cur


def household_scoped(values: dict) -> dict:
    sp = specs()
    return {k: v for k, v in values.items() if k in sp and sp[k].scope == "household"}
