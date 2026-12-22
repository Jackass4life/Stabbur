# Arkitektur

Appen er bygget af en lille **kerne** og en række selvstændige **moduler**. Kernen kender ingen moduler ved navn. Et modul ejer sine egne tabeller, sit API, sine kommandoer og visninger, og det kan slås til og fra uden at røre anden kode.

```
app/
├── main.py                  composition root: vælger moduler, kører migrationer, samler appen
├── core/                    kernen (intet domæne)
│   ├── config.py            miljøvariabler
│   ├── db.py                forbindelser, transaktioner, idempotente ALTER-hjælpere
│   ├── errors.py            domænefejl (Invalid, NotFound, Conflict …) → HTTP-svar
│   ├── http.py              Router med hurtig JSON (brug den i stedet for fastapi.APIRouter)
│   ├── context.py           forespørgslens bruger og husstand
│   ├── module.py            modulkontrakten: Module, Migration, SettingSpec
│   ├── ports.py             abstraktioner moduler taler gennem + Null-implementeringer
│   ├── registry.py          porte (services) og hooks (hændelser)
│   ├── settings.py          gemmer/validerer indstillinger, som modulerne erklærer
│   ├── audit.py             hændelseslog, som alle moduler skriver til
│   ├── loader.py            finder, vælger, sorterer moduler og kører migrationer
│   └── api.py               /api/health, /api/modules, /api/status, /api/settings
├── modules/
│   ├── auth/                påkrævet  login, sessioner, brugere
│   ├── households/          påkrævet  husstande og valgt husstand
│   ├── checklist/           tjekliste, mål, afkrydsning, "hvor klar er vi"
│   ├── catalog/             varekartotek, stregkoder, Open Food Facts
│   ├── inventory/           partier, forbrug, udløb
│   ├── locations/           placeringer i et træ
│   ├── audit/               visning af historik
│   ├── backup/              eksport og backup
│   └── _template/           skabelon til nye moduler (indlæses ikke)
└── static/js/
    ├── main.js              indlæser kun de moduler serveren har slået til
    ├── core/                api, kommandolinje, registre, formattering, UI-byggesten
    └── modules/             én fil pr. modul + _template.js
```

## Afhængigheder

```
auth ─▶ households ─▶ checklist ─▶ catalog ─▶ inventory
            │                                    ▲
            └────────────▶ locations ············┘  (valgfri, via port)
auth ─▶ audit
auth ─▶ backup
```

Fuldt optrukne pile er `requires`: modulet kan ikke køre uden. Den prikkede pil er en **port**. Lageret bruger placeringer, hvis modulet er der, og ellers ikke. Tjeklisten bruger lagerbeholdning gennem porten `StockReader` og virker uden lager som en ren afkrydsningsliste.

## SOLID i praksis

| Princip | Hvor |
|---|---|
| **S** Single responsibility | Hvert modul har én opgave og deler den op i `schema.py` (tabeller), `service.py` (regler og data), `api.py` (HTTP) og `__init__.py` (hvordan modulet kobles på). Services kender ikke HTTP; de rejser domænefejl, som kernen oversætter. |
| **O** Open/closed | Nye funktioner tilføjes ved at registrere sig, ikke ved at ændre eksisterende kode: hooks (`status`, `household.summary`, `household.delete`, `export` …), indstillinger (`SettingSpec`), og i frontenden `app.command`, `app.view`, `app.overview`, `app.settings`, `app.dataRow`, `app.suggest`. Flere moduler kan dele et verbum. F.eks. har `ret` en handler for `L12` (lager), en for `#3` (varer) og en for `punkt` (tjekliste), og hver handler har sin egen `match`-funktion. |
| **L** Liskov substitution | Alle implementeringer af en port kan erstatte hinanden, også Null-implementeringerne (`NullStock`, `NullLocations`). Et modul, der bruger en port, opfører sig korrekt, uanset hvilken implementering det får. |
| **I** Interface segregation | Portene er små og målrettede: `ItemDirectory`, `StockReader`, `LocationDirectory`, `HouseholdDirectory`. Et modul afhænger kun af de metoder, det bruger. |
| **D** Dependency inversion | Moduler importerer aldrig hinanden. De afhænger af abstraktioner i `core.ports` og får implementeringer fra registret (`registry.get(StockReader, NullStock())`). I frontenden sker det samme via `app.services.<navn>?.funktion()`. |

## Modulkontrakten

```python
module = Module(
    name="inventory",                 # unikt navn, bruges i MODULES/DISABLED_MODULES
    title="Lager", description="…",
    requires=("catalog", "households"),
    required=False,                   # True = kan ikke slås fra
    migrations=[Migration("inventory.001", fn)],   # idempotente, kører én gang
    router=api.router,                # FastAPI-router
    public_paths=(),                  # stier uden login
    settings=[SettingSpec("warn_days", 30, 1, 3650, "global", "Varsel")],
    setup=setup,                      # setup(registry): provide(...) og on(...)
    frontend="inventory",             # static/js/modules/inventory.js
)
```

**Dataregel.** Et modul skriver kun i sine egne tabeller. Det må *læse* tabeller fra moduler, det har erklæret i `requires` (f.eks. joiner lageret varer og punkter for at kunne sortere). Alt andet samarbejde går gennem porte og hooks.

### Hooks

| Hook | Kaldes med | Bruges til |
|---|---|---|
| `request.context` | `(request, conn, is_public)` | auth sætter brugeren (eller svarer 401), households sætter husstanden |
| `startup` | `()` | seed-data, bootstrap af admin |
| `status` | `(conn, household_id, settings)` → dict | felter i `/api/status` |
| `settings.extra` | `(conn, household_id)` → dict | ekstra felter i indstillinger, f.eks. husstandens navn |
| `settings.validate` | `(merged_settings)` | regler på tværs af felter. Rejser `Invalid` |
| `household.summary` | `(conn, household_id, settings)` → dict | nøgletal på oversigten over husstande |
| `household.before_delete` / `household.delete` | `(conn, hid, move_to[, name])` | afvis, eller flyt/slet modulets data |
| `location.before_delete` / `location.delete` | `(conn, location_id, move_to)` | lageret flytter sine partier |
| `item.before_delete` | `(conn, item_id)` | varekartoteket afviser, hvis der er varer på punktet |
| `export` | `(conn)` → dict | tabeller i JSON-eksporten |

### Frontendens udvidelsespunkter

```js
export default function register(app) {
  app.command('navn', { aliases, help, run(args), match?(args) });
  app.view('navn', async (screen, status) => html, { title, tab });  // title = stor overskrift, tab = markeret menupunkt
  app.tab(order, { view, label, icon });     // punkt i menuen (tabbar/sidebar)
  app.primaryAction({ label, action });      // den store knap i menuen
  app.overview(order, (status) => html, kol); // kort på hjemmeskærmen, kolonne 0 eller 1
  app.settings(order, (status) => html);     // sektion under Indstillinger
  app.dataRow(order, (status) => html);      // række under Mere
  app.header(order, (status) => html);       // del af linjen under titlen
  app.suggest((tekst) => [{ k, d, fill, submit }]);
  app.action('navn', (element) => …);        // data-act="navn"
  app.settingAlias('voksne', 'adults');      // til kommandoen sæt
  app.on('status' | 'login' | 'logout', fn);
  app.services.mitmodul = { … };             // tilbyd funktioner til andre moduler
}
```

## Tilføj et modul

1. `cp -r app/modules/_template app/modules/noter`
2. `cp app/static/js/modules/_template.js app/static/js/modules/noter.js`
3. Ret `name`, migrations-id og `frontend` til `noter`, og tilpas tabeller, regler, API og visninger.
4. Genstart. Modulet er aktivt og kan slås fra med `DISABLED_MODULES=noter`.

Ingen andre filer skal ændres.

## Fjern eller slå et modul fra

- **Slå fra:** `DISABLED_MODULES=locations,backup`, eller vælg præcist med `MODULES=auth,households,checklist`. Appen nægter at starte med en tydelig fejl, hvis et aktivt modul mangler et modul, det kræver.
- **Fjern helt:** slet mappen under `app/modules/` og filen under `static/js/modules/`. Modulets tabeller bliver liggende i databasen og bruges igen, hvis modulet kommer tilbage.

## Tests

```bash
pip install -r requirements-dev.txt
pytest -q
```

Testene bygger appen med forskellige modulsæt, f.eks. kun de påkrævede moduler, tjekliste uden lager og lager uden placeringer. De kører hele CRUD-forløbet gennem API'et og opgraderer en database fra v0.5 (`tests/fixtures/v05.db`).
