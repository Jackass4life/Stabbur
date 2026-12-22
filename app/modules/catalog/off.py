"""Open Food Facts-opslag. Valgfrit: appen virker fuldt uden internet."""
import json
import re
import urllib.request

from ...core.config import config

OFF_ENABLED = config.off_enabled
OFF_URL = config.off_url
FIELDS = "product_name,product_name_da,brands,quantity,product_quantity,product_quantity_unit,categories_tags"
UA = "stabbur/0.1 (selfhosted)"

# OFF-kategori-tags (suffiks) -> punkt på tjeklisten. Første match vinder.
CATEGORY_HINTS = [
    ("waters", "Drikkevand"), ("crispbreads", "Knækbrød"), ("crackers", "Knækbrød"),
    ("canned-fishes", "Konserves kød/fisk"), ("canned-meats", "Konserves kød/fisk"), ("mackerels", "Konserves kød/fisk"),
    ("tunas", "Konserves kød/fisk"), ("canned-legumes", "Konserves bælgfrugter"), ("chickpeas", "Konserves bælgfrugter"),
    ("kidney-beans", "Konserves bælgfrugter"), ("beans", "Konserves bælgfrugter"), ("lentils", "Konserves bælgfrugter"),
    ("canned-vegetables", "Konserves grøntsager"), ("canned-tomatoes", "Konserves grøntsager"), ("tomatoes", "Konserves grøntsager"),
    ("pastas", "Pasta/couscous"), ("couscous", "Pasta/couscous"), ("rolled-oats", "Gryn"), ("oat-flakes", "Gryn"),
    ("cereals", "Gryn"), ("peanut-butters", "Nødder/peanutbutter"), ("nuts", "Nødder/peanutbutter"),
    ("vegetable-oils", "Planteolie/pesto"), ("pestos", "Planteolie/pesto"), ("dried-fruits", "Tørret frugt/syltetøj/honning"),
    ("jams", "Tørret frugt/syltetøj/honning"), ("honeys", "Tørret frugt/syltetøj/honning"),
    ("milk-powders", "Mælkepulver/langtidsholdbar mælk"), ("uht-milks", "Mælkepulver/langtidsholdbar mælk"),
    ("plant-based-milks", "Mælkepulver/langtidsholdbar mælk"), ("chocolates", "Chokolade/kiks"), ("biscuits", "Chokolade/kiks"),
    ("toilet-paper", "Toiletpapir"), ("batteries", "Ekstra batterier"), ("pet-food", "Dyrefoder"), ("dog-food", "Dyrefoder"),
    ("cat-food", "Dyrefoder"),
]


def _to_float(v):
    try:
        return float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None


def _quantity(p):
    """Returnerer (mængde, enhed) normaliseret til g eller ml."""
    q = _to_float(p.get("product_quantity"))
    unit = (p.get("product_quantity_unit") or "").lower()
    if q is None:
        m = re.search(r"([\d.,]+)\s*(kg|g|l|cl|ml)\b", (p.get("quantity") or "").lower())
        if not m:
            return None, None
        q, unit = _to_float(m.group(1)), m.group(2)
        q = q * {"kg": 1000, "g": 1, "l": 1000, "cl": 10, "ml": 1}[unit]
        unit = "ml" if unit in ("l", "cl", "ml") else "g"
    return q, (unit or "g")


def suggest_item(tags):
    tags = tags or []
    for hint, item in CATEGORY_HINTS:
        if any(t.endswith(hint) for t in tags):
            return item
    return None


def suggest_amounts(p):
    """Indhold pr. stk som {'g': .., 'L': ..} ud fra OFF-mængden."""
    q, qunit = _quantity(p)
    if not q:
        return {}
    return {"L": round(q / 1000, 3)} if qunit == "ml" else {"g": round(q)}


def lookup(barcode: str):
    if not OFF_ENABLED:
        return None
    req = urllib.request.Request(OFF_URL.format(barcode) + f"?fields={FIELDS}", headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=4) as r:
            data = json.load(r)
    except Exception:
        return None
    if data.get("status") != 1:
        return None
    p = data.get("product") or {}
    name = p.get("product_name_da") or p.get("product_name") or ""
    if p.get("quantity") and p["quantity"] not in name:
        name = f"{name} {p['quantity']}".strip()
    return {
        "name": name,
        "brand": (p.get("brands") or "").split(",")[0].strip() or None,
        "item": suggest_item(p.get("categories_tags")),
        "amounts": suggest_amounts(p),
    }
