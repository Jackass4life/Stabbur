"""Modulkontrakten. Et modul er en selvstændig pakke under app/modules/<navn>/ med en `module`-variabel.

Et modul må kun afhænge af kernen og af de porte (abstraktioner i core.ports), det beder om.
Det må aldrig importere et andet modul direkte (Dependency Inversion).
"""
from dataclasses import dataclass, field
from typing import Callable, Optional

from fastapi import APIRouter


@dataclass(frozen=True)
class Migration:
    """En idempotent databaseændring. id skal være unikt og stabilt, f.eks. 'inventory.001'."""
    id: str
    run: Callable


@dataclass(frozen=True)
class SettingSpec:
    """En indstilling, modulet ejer. scope='global' gælder alle, scope='household' gælder den valgte husstand."""
    key: str
    default: int
    lo: int
    hi: int
    scope: str = "global"
    label: str = ""


@dataclass
class Module:
    name: str
    title: str
    description: str = ""
    requires: tuple[str, ...] = ()           # moduler der SKAL være aktive
    required: bool = False                   # kan ikke slås fra (kernefunktion)
    migrations: list[Migration] = field(default_factory=list)
    router: Optional[APIRouter] = None
    public_paths: tuple[str, ...] = ()       # stier der ikke kræver login
    settings: list[SettingSpec] = field(default_factory=list)
    setup: Optional[Callable] = None         # setup(registry): registrér porte og hooks
    frontend: Optional[str] = None           # navn på ES-modulet i static/js/modules/
