"""Finder, vælger og sorterer moduler og kører deres migrationer."""
import importlib
import logging
import pkgutil

from . import audit, settings as settings_mod
from .config import Config
from .db import add_column, tx
from .module import Module

log = logging.getLogger("stabbur")
MODULES_PKG = "app.modules"


def discover() -> dict[str, Module]:
    """Alle moduler under app/modules/ der eksporterer `module`. Mapper der starter med _ springes over."""
    pkg = importlib.import_module(MODULES_PKG)
    found = {}
    for info in pkgutil.iter_modules(pkg.__path__):
        if info.name.startswith("_"):
            continue
        mod = importlib.import_module(f"{MODULES_PKG}.{info.name}")
        m = getattr(mod, "module", None)
        if isinstance(m, Module):
            found[m.name] = m
    return found


def select(available: dict[str, Module], cfg: Config) -> list[Module]:
    """Vælg aktive moduler ud fra MODULES/DISABLED_MODULES, tjek afhængigheder og sortér topologisk."""
    wanted = set(available) if (not cfg.modules or "all" in cfg.modules) else set(cfg.modules)
    unknown = (wanted | set(cfg.disabled)) - set(available)
    if unknown:
        raise RuntimeError(f"Ukendte moduler: {', '.join(sorted(unknown))}. Findes: {', '.join(sorted(available))}")
    for name in cfg.disabled:
        if available[name].required:
            raise RuntimeError(f"Modulet '{name}' er påkrævet og kan ikke slås fra")
    wanted -= set(cfg.disabled)
    wanted |= {n for n, m in available.items() if m.required}
    for name in sorted(wanted):
        missing = [r for r in available[name].requires if r not in wanted]
        if missing:
            raise RuntimeError(f"Modulet '{name}' kræver {', '.join(missing)}, som ikke er aktivt")
    order, seen = [], set()

    def visit(n, stack=()):
        if n in seen:
            return
        if n in stack:
            raise RuntimeError("Cirkulær modulafhængighed: " + " → ".join((*stack, n)))
        for r in available[n].requires:
            visit(r, (*stack, n))
        seen.add(n)
        order.append(available[n])

    for n in sorted(wanted):
        visit(n)
    return order


def migrate(modules: list[Module]) -> list[str]:
    """Kør kernens og modulernes migrationer én gang hver, i afhængighedsrækkefølge."""
    applied_now = []
    with tx() as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')))")
        done = {r["id"] for r in c.execute("SELECT id FROM schema_migrations")}

        def core_001(c):
            c.executescript(audit.SCHEMA + settings_mod.SCHEMA)
            add_column(c, "events", "username TEXT")
            add_column(c, "events", "household_id INTEGER")

        for mig_id, fn in [("core.001", core_001)] + [(m.id, m.run) for mod in modules for m in mod.migrations]:
            if mig_id in done:
                continue
            fn(c)
            c.execute("INSERT INTO schema_migrations(id) VALUES(?)", (mig_id,))
            applied_now.append(mig_id)
    with tx() as c:
        audit.prune(c)
        c.execute("PRAGMA optimize")
    if applied_now:
        log.info("Migrationer kørt: %s", ", ".join(applied_now))
    return applied_now
