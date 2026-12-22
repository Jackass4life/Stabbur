"""Registeret forbinder moduler uden at de kender hinanden: porte (services) og hooks (hændelser).

Open/Closed: nye moduler udvider systemet ved at registrere sig her. Eksisterende kode ændres ikke.
"""
from collections import defaultdict
from typing import Any, Callable


class Registry:
    def __init__(self):
        self.reset()

    def reset(self) -> None:
        """Tøm registeret (bruges når appen bygges, så den samme proces kan bygge den med andre moduler i tests)."""
        self.modules: dict[str, Any] = {}
        self._ports: dict[Any, Any] = {}
        self._hooks: dict[str, list[tuple[int, Callable]]] = defaultdict(list)

    # ---------- porte ----------
    def provide(self, port, impl) -> None:
        self._ports[port] = impl

    def get(self, port, default=None):
        return self._ports.get(port, default)

    def enabled(self, module_name: str) -> bool:
        return module_name in self.modules

    # ---------- hooks ----------
    def on(self, event: str, fn: Callable, order: int = 100) -> None:
        self._hooks[event].append((order, fn))
        self._hooks[event].sort(key=lambda x: x[0])

    def emit(self, event: str, *args, **kwargs) -> list:
        """Kalder alle lyttere i rækkefølge og returnerer deres svar."""
        return [fn(*args, **kwargs) for _, fn in self._hooks[event]]

    def collect(self, event: str, *args, **kwargs) -> dict:
        """Som emit, men fletter lytternes dict-svar sammen (bruges til status, eksport, opsummeringer)."""
        out: dict = {}
        for r in self.emit(event, *args, **kwargs):
            if r:
                out.update(r)
        return out

    def listeners(self, event: str) -> list[Callable]:
        return [fn for _, fn in self._hooks[event]]


registry = Registry()
