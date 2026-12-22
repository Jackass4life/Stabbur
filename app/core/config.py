"""Konfiguration fra miljøvariabler. Ét sted at læse dem (SRP)."""
import os
from dataclasses import dataclass, field


def _list(v: str) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


@dataclass(frozen=True)
class Config:
    db_path: str = field(default_factory=lambda: os.environ.get("DB_PATH", "/data/stabbur.db"))
    # MODULES=all (standard) eller en kommasepareret liste. DISABLED_MODULES fjerner fra listen.
    modules: list[str] = field(default_factory=lambda: _list(os.environ.get("MODULES", "all")))
    disabled: list[str] = field(default_factory=lambda: _list(os.environ.get("DISABLED_MODULES", "")))
    cookie_secure: str = field(default_factory=lambda: os.environ.get("COOKIE_SECURE", "auto"))
    session_days: int = field(default_factory=lambda: int(os.environ.get("SESSION_DAYS", "30")))
    admin_user: str = field(default_factory=lambda: os.environ.get("ADMIN_USER", ""))
    admin_password: str = field(default_factory=lambda: os.environ.get("ADMIN_PASSWORD", ""))
    off_enabled: bool = field(default_factory=lambda: os.environ.get("OFF_ENABLED", "true").lower() in ("1", "true", "yes"))
    # Ressourcer: tråde til databasekald, hvor mange hændelser loggen beholder, og gzip af svar
    threads: int = field(default_factory=lambda: int(os.environ.get("THREADS", "4")))
    events_keep: int = field(default_factory=lambda: int(os.environ.get("EVENTS_KEEP", "20000")))
    gzip: bool = field(default_factory=lambda: os.environ.get("GZIP", "true").lower() in ("1", "true", "yes"))
    pbkdf2_iterations: int = field(default_factory=lambda: int(os.environ.get("PBKDF2_ITERATIONS", "600000")))
    off_url: str = field(default_factory=lambda: os.environ.get("OFF_URL", "https://world.openfoodfacts.org/api/v2/product/{}.json"))


config = Config()
