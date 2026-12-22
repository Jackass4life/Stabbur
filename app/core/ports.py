"""Porte: de abstraktioner moduler bruger til at tale sammen (Dependency Inversion + Interface Segregation).

Et modul, der leverer en port, registrerer en implementering med registry.provide(Port, impl).
Et modul, der bruger en port, kalder registry.get(Port) og skal virke, også hvis porten mangler
(så får det en Null-implementering). Det gør moduler valgfrie.
"""
from typing import Optional, Protocol


class ItemDirectory(Protocol):
    """Tjeklistens punkter (leveres af checklist)."""
    def resolve(self, c, ref: str | int) -> int: ...
    def info(self, c, item_id: int) -> Optional[dict]: ...
    def all(self, c) -> dict[int, dict]: ...


class StockReader(Protocol):
    """Lagerbeholdning (leveres af inventory)."""
    def by_item(self, c, household_id: int, today: str) -> dict[int, dict]: ...
    def by_product(self, c, product_id: int, household_id: int) -> list[dict]: ...
    def totals_by_product(self, c, household_id: int) -> dict[int, dict]: ...
    def per_location(self, c, household_id: int) -> dict[int, int]: ...
    def listing(self, c, household_id: int) -> list[dict]: ...


class LocationDirectory(Protocol):
    """Placeringer (leveres af locations)."""
    def exists(self, c, location_id: int, household_id: int) -> bool: ...
    def resolve(self, c, path: str, household_id: int, create: bool) -> int: ...
    def descendants(self, c, location_id: int) -> list[int]: ...
    def paths(self, c, household_id: int) -> dict[int, str]: ...


class HouseholdDirectory(Protocol):
    """Husstande (leveres af households)."""
    def exists(self, c, household_id: int) -> bool: ...
    def name(self, c, household_id: int) -> Optional[str]: ...
    def all(self, c) -> list[dict]: ...


# ---------- Null-implementeringer: bruges når et valgfrit modul er slået fra ----------

class NullStock:
    def by_item(self, c, household_id, today): return {}
    def by_product(self, c, product_id, household_id): return []
    def totals_by_product(self, c, household_id): return {}
    def per_location(self, c, household_id): return {}
    def listing(self, c, household_id): return []


class NullLocations:
    def exists(self, c, location_id, household_id): return False
    def resolve(self, c, path, household_id, create):
        from .errors import Invalid
        raise Invalid("Placeringer er slået fra")
    def descendants(self, c, location_id): return [location_id]
    def paths(self, c, household_id): return {}
