# Stabbur

Stabbur er det nordiske forrådshus, hvor maden lå sikkert vinteren over. Selvhostet lagerregistrering til hjemmeberedskab. Varer registreres med stregkode (USB/Bluetooth-scanner eller kamera), mængde, købsdato og udløbsdato. Appen viser varer, der nærmer sig udløb, og regner dækning ud mod et mål pr. kategori (personer × døgn), så det fremgår, hvad der mangler eller slet ikke er købt.

Brugerfladen er lavet til telefon og tablet: menu i bunden (telefon) eller i siden (tablet), en stor **Tilføj vare**-knap og en kort hjemmeskærm. Registrering sker med spørgsmål i et felt øverst; mere avancerede ting kan skrives som kommandoer (**Mere → Skriv en kommando**). Appen kræver login.

## Arkitektur

Appen er bygget af moduler, der kan slås til og fra. Se **[ARCHITECTURE.md](ARCHITECTURE.md)** for opbygningen, hvordan SOLID-principperne er brugt, og hvordan man tilføjer et modul.

| modul | indhold | kan slås fra |
|---|---|---|
| `auth` | login, sessioner, brugere | nej |
| `households` | husstande, valgt husstand | nej |
| `checklist` | tjekliste, mål, afkrydsning, procent klar | ja (kræves af catalog) |
| `catalog` | varekartotek, stregkoder, Open Food Facts | ja (kræves af inventory) |
| `inventory` | partier, forbrug, udløbsvarsler | ja |
| `locations` | placeringer i et træ | ja |
| `printout` | nødprint som PDF og påmindelse om at printe igen | ja |
| `audit` | historik | ja |
| `backup` | eksport og backup | ja |

`DISABLED_MODULES=locations,backup` slår moduler fra. `MODULES=auth,households,checklist` vælger præcist hvilke. Kommandoen `moduler` i appen viser, hvilke moduler der er aktive.


```
Browser (vanilla JS, ZXing vendored → virker offline)
   │  REST /api/*
FastAPI (uvicorn) ── SQLite (/data/stabbur.db, WAL)
   └─ valgfrit: Open Food Facts-opslag af ukendte stregkoder (4 s timeout, fejler stille offline)
```

Én container, én volume, ingen eksterne afhængigheder ved runtime.

### Datamodel

| tabel | indhold |
|---|---|
| `households` | husstande, f.eks. Hjem og Sommerhus: navn, voksne, børn, børns madbehov, døgn, note. Hver bruger husker sin valgte husstand |
| `item_checks` | afkrydsning af tjek-punkter pr. husstand |
| `items` | punkter på tjeklisten: sektion, navn, enhed (L, g, stk, rl, pk, kr), type `stock` (måles via lager) eller `check` (afkrydses), valgfri, mål = `fast + pr_person·personer + pr_døgn·personer·døgn` |
| `products` | stregkode (unik, valgfri), navn, punkt, `amount` = indhold pr. stk i punktets enhed (1,5 L vand, 400 g bønner, 8 rl toiletpapir) |
| `locations` | placeringer i et træ: `Bryggers › Skab`, `Skur › Hylde 2`. `parent_id` NULL = rum/område. Navne er unikke pr. niveau |
| `lots` | parti: antal, købt, udløb (NULL = holder ikke for sig), `location_id` |
| `events` | log over tilføj, brug, ret og slet |
| `settings` | globale indstillinger: varsel (dage), kritisk (dage) |

Forbrug trækker fra partiet med den tidligste udløbsdato først (FEFO). Udløbne partier tæller ikke med i dækningen.

### Tjeklisten (`app/modules/checklist/seed.json`)

Punkterne kommer fra tjeklisten "Dit hjemmeberedskab" og Fødevarestyrelsens forslag til en person i tre døgn. De oprettes ved første start, og nye punkter i filen tilføjes ved opgradering uden at røre eksisterende mål.

| sektion | punkter |
|---|---|
| Drikkevand | 3 L pr. person pr. døgn · vand til dyr (valgfri) |
| Mad (gram pr. person pr. døgn = forslaget ÷ 3) | knækbrød 500 g · kød/fisk på dåse 300 g · bælgfrugter 300 g · grøntsager 1,5 kg · pasta/couscous 500 g · gryn 500 g · nødder/peanutbutter 100 g · olie/pesto · tørret frugt/syltetøj/honning · evt. mælk · chokolade/kiks · kogemulighed uden strøm |
| Hygiejne og toilet | toiletpapir · håndsprit · vådservietter · bleer/bind/tamponer · affaldsposer til afføring · andre hygiejneartikler |
| Varme | tæpper og dyner · varmt tøj |
| Nødstrøm og lys | powerbank · lommelygte · ekstra batterier · evt. stearinlys og tændstikker |
| Medicin og førstehjælp | fast medicin til 7 døgn · plejeartikler · førstehjælpskasse · jodtabletter (valgfri) |
| Dyr | foder · medicin (valgfri) |
| Betaling | kontanter 250 kr. pr. person · to kort af forskellige mærker · pinkoder husket · betaling på telefonen |
| Kommunikation | FM-radio · telefonliste på papir · aftaler med de nærmeste |
| Særlige behov | hvem kan hjælpe · børn og ældre i omgangskredsen · nogen der har svært ved at modtage information · udsat område · plan hvis transport afbrydes |

Mængder uden kilde (toiletpapir, batterier, tæpper, olie) er appens eget skøn, og det står ved punktet.

## Login og brugere

- Første gang appen åbnes, vises en opsætningsskærm, hvor den første bruger oprettes som **admin**. Skærmen lukker sig selv, så snart der findes én bruger. Alternativt kan `ADMIN_USER`/`ADMIN_PASSWORD` sættes ved første start. Åbn appen med det samme efter installation, så ingen andre på netværket når at oprette admin før dig.
- Adgangskoder gemmes som PBKDF2-SHA256 med 600.000 iterationer og salt, og skal være mindst 8 tegn.
- Sessioner gemmes som tilfældige tokens i en `HttpOnly`-cookie med `SameSite=Lax`, som også er `Secure` bag HTTPS. Databasen gemmer kun tokenets SHA-256. Levetiden er 30 dage og forlænges ved brug.
- Alle ændrende API-kald kræver headeren `X-Requested-With: stabbur`. Sammen med SameSite-cookien værner det mod CSRF.
- Efter 5 forkerte login-forsøg fra samme IP spærres der i 15 minutter.
- Skift af adgangskode logger brugerens øvrige sessioner ud. Det samme sker, når en admin nulstiller en anden brugers kode.
- Roller: **admin** styrer brugere og er den eneste, der kan eksportere data og tage backup. **medlem** kan alt andet: lager, varer, tjekliste og indstillinger.
- Hændelsesloggen registrerer, hvilken bruger der lavede hvad.

## Husstande

En installation kan have flere husstande, f.eks. et helårshus og et sommerhus. Hver husstand har sine egne voksne, børn, døgn, placeringer, lager og afkrydsninger, og målene regnes ud for den enkelte husstand. Varekartoteket (stregkoder), tjeklistens punkter og mål samt varslerne er fælles. Skift husstand ved at trykke på husstandens navn under titlen, eller skriv `hus sommerhus`. Valget huskes på brugeren på tværs af enheder. `husstande` viser alle husstande med hvor klar de er, og hvor mange varer der er udløbet.


`Indstillinger → Husstand` (eller `sæt voksne 2`, `sæt børn 1`) styrer antallet af voksne og børn. Alle punkter regnes pr. person. I sektionen Mad vægtes børn med **Børns madbehov** (`sæt barnemad 60` = 60 % af en voksens). Fødevarestyrelsens forslag er pr. voksen person, så standarden er 100 %. Vand, kontanter, tæpper osv. tæller børn som en hel person.

## CRUD-oversigt

| data | opret | læs | ret | slet |
|---|---|---|---|---|
| Parti (indkøb) | `t <stregkode> …` / scan | `lager`, `udløb`, `punkt` | `ret L12 antal= udløb= købt= lok= note=` (tryk på partiet), `flyt L12 hus=Sommerhus "Skur/Hylde 2"` | `slet L12`, eller `b` for forbrug |
| Vare | ved første scanning / `t "navn"` | `varer` | `ret #3 navn= punkt= indhold= holdbar= stregkode=` | `slet #3` (inkl. partier) |
| Punkt på tjeklisten | `nyt <sektion> <navn> [enhed] [type=tjek]` | `oversigt`, `mangler`, `punkt` | `ret punkt <navn> navn= sektion= enhed= udløb=`, `mål`, `valgfri`, `tjek` | `slet punkt <navn>` (kun uden varer) |
| Husstand | `hus ny Sommerhus voksne=2 børn=1 døgn=7 note=…` | `husstande`, `hus <navn>` (skifter) | `hus ret [navn] navn= voksne= børn= barnemad= døgn= note=`, `sæt voksne 2` (gælder valgt husstand) | `hus slet <navn>` (kun admin; partier og placeringer flyttes ind under en placering med husstandens navn i den husstand, du vælger) |
| Placering | `sted ny Skur/Hylde 2 [note=…]`, eller skriv en ny sti, når der spørges | `steder`, `sted skur` (viser alt i rummet inkl. underplaceringer) | `sted ret <sti> navn= under=<sti\|-> note=`, `flyt L12 <sti>` | `sted slet <sti>` (spørger hvor partierne skal hen; underplaceringer rykker et niveau op) |
| Bruger (admin) | `bruger ny <navn> [admin]` | `indstillinger` | `bruger ret <navn> rolle= navn= adgangskode` | `bruger slet <navn>` |
| Egen konto | – | `indstillinger` | `adgangskode` | `log ud` |
| Indstillinger | – | `indstillinger` | `sæt voksne/børn/barnemad/døgn/varsel/kritisk <tal>` | – |

Al sletning kræver, at du skriver `ja`. Sletning blokeres, hvor den ellers ville efterlade data uden tilknytning: et punkt med varer, den sidste admin eller dig selv.

## Nødprint

Går strømmen eller nettet, er papiret det eneste, du har. Kommandoen `print` (eller **Print** på hjemmeskærmen) laver en PDF for den valgte husstand med:

- det der er udløbet eller udløber snart
- hele lageret efter kategori med placering, udløbsdato og en tom kolonne "Brugt", så forbrug kan noteres i hånden
- det der mangler i forhold til målene
- tjeklisten med afkrydsninger

Oversigten viser, hvornår der sidst er printet, og hvad der er ændret siden (nye, brugte/slettede og ændrede partier). Printet regnes for forældet ved **10 ændringer**, eller når det er **30 dage** gammelt og noget er ændret. Grænserne ændres med `sæt printændringer 50` og `sæt printdage 60`. Er der aldrig printet, og er der varer på lager, minder appen også om det.

Appen registrerer printet, når PDF'en hentes. Den kan ikke vide, om den faktisk blev printet. Påmindelsen vises kun i appen; der sendes ingen mail eller push.

## Kommandoer

Kommandolinjen er skjult, indtil den bruges: **Mere → Skriv en kommando**, `/` eller ⌘K, eller når en stregkodescanner begynder at skrive. Den viser forslag mens du skriver: ↑↓ vælger, Tab fuldfører, Enter kører. Tekst, der ikke er en kommando, søges i lageret.

| kommando | eksempel |
|---|---|
| *(stregkode alene)* | `5701234567890` kører den aktuelle tilstand |
| `tilføj` / `t` | `t 5701234567890 6 03/27 @kælder` · `t "dåsetomater" 4 +2å` |
| `brug` / `b` | `b 5701234567890 2` · `b L12 1` |
| `tjek` / `x` | `tjek pinkoder` (skifter) · `tjek telefonnumre ja` |
| `oversigt` · `mangler` · `udløb [dage]` · `lager [søgning]` | skifter visning |
| `punkt` | `punkt knækbrød` åbner detaljer med partier |
| `mål` | `mål jodtabletter fast=1` · `mål drikkevand pr_døgn=4` · `mål kontanter pr_person=500` |
| `valgfri` | `valgfri jodtabletter nej` gør punktet påkrævet |
| `nyt` | `nyt Dyr Kattegrus kg` · `nyt "Særlige behov" "Generator testet" type=tjek` |
| `sæt` | `sæt voksne 2` · `sæt børn 1` · `sæt barnemad 60` · `sæt døgn 7` · `sæt varsel 45` |
| `indstillinger` · `varer` · `bruger …` · `adgangskode` · `log ud` | se CRUD-oversigten |
| `tilstand` | `tilstand hurtig` (1 stk, købt i dag, spørger kun om udløb) · `brug` · `info` |
| `ret` / `slet` | `ret L12 antal=3 udløb=+6m lok=kælder` · `ret #3 indhold=400 holdbar=365` · `slet L12` |
| `hus` · `husstande` | `hus sommerhus` · `hus ny Sommerhus voksne=2 børn=1 døgn=7` · `hus ret døgn=7` · `hus slet Sommerhus` |
| `sted` · `steder` · `flyt` | `sted ny Bryggers/Skab note=øverste hylde` · `sted skur` · `flyt L12 "Skur/Hylde 2"` · `t 570… 2 +6m @"Skur/Hylde 2"` |
| `scan` / `stop` · `log` · `eksport json\|db` · `hjælp` | |

Placeringer skrives som en sti med `/`, `>` eller `›` mellem niveauerne. Navne med mellemrum skal i citationstegn på kommandolinjen (`@"Skur/Hylde 2"`, `lok="Hylde 2"`). I spørgsmålet "Hvor står det?" kan du skrive frit eller vælge fra listen. En ny sti oprettes efter bekræftelse, og alle mellemliggende niveauer oprettes med. En kort søgning som `skab` er nok, hvis den kun passer på én placering.

Datoformater: `2027-03-01` · `2027-03` · `1/3-27` · `01.03.2027` · `010327` · `03/27` (sidste dag i marts) · `+90d` · `+2u` · `+6m` · `+1å` · `-` (ingen).

Rækker i oversigten kan også trykkes på: et afkrydsningspunkt skifter, og et lagerpunkt åbner detaljer.

## Ressourcer

Appen er bygget til små maskiner: én proces, én tråd-pulje på 4, SQLite og ingen baggrundsjobs. Målt på én CPU-kerne med 3 husstande, 450 varer og 900 partier:

| | |
|---|---|
| RAM i drift | **~60 MB** (højst 66 MB under belastning) |
| Gennemløb | **255 forespørgsler/s** ved 8 samtidige klienter, 290/s ved 32 |
| Svartid (8 klienter) | median 30 ms, 95 % under 51 ms |
| Én visning af oversigten | ~5 ms CPU |
| Login | ~115 ms CPU (PBKDF2, 600.000 runder) |
| Overført pr. oversigt | 3 kB (gzip, 23 kB ukomprimeret) |
| Image / afhængigheder | Python-slim + 43 MB pakker |

Anbefalet LXC: **1 kerne, 512 MB RAM og 2 GB disk** uden Docker, eller 1 kerne og 1 GB RAM med Docker (Docker-dæmonen bruger selv 80-120 MB). Containeren er begrænset til 1 CPU og 256 MB RAM i `docker-compose.yml`. Systemd-tjenesten har samme grænser.

Det er gjort for at holde forbruget nede:

- Svar serialiseres direkte med orjson i stedet for FastAPI's generiske encoder (`app/core/http.py`). Det fjernede ~60 % af CPU-tiden.
- SQLite-forbindelser genbruges pr. tråd med `WAL`, `synchronous=NORMAL`, højst 2 MB cache pr. forbindelse og en WAL-fil på højst 4 MB. Tråd-puljen er sat ned fra 40 til 4 (`THREADS`).
- Ingen N+1-forespørgsler. Udløbsvarsler filtreres i SQL, og der er indekser på de felter, der slås op ved hver visning.
- Gzip af svar over 1,4 kB. Egne statiske filer valideres med ETag (304), og biblioteker caches en uge.
- Stregkodebiblioteket (~400 kB) hentes først, når kameraet bruges i en browser uden indbygget `BarcodeDetector`. Frontend-modulerne hentes parallelt.
- `uvicorn` uden `[standard]` (ingen watchfiles, websockets eller pyyaml), men med uvloop og httptools. Én worker, ingen adgangslog, `--limit-concurrency 64`.
- `MALLOC_ARENA_MAX=2` begrænser glibc's hukommelsesarenaer.
- Historikken beholder de nyeste 20.000 hændelser (`EVENTS_KEEP`), og udløbne sessioner ryddes ved start. Containerlogs roteres ved 1 MB.

## Drift i Proxmox LXC

### 1. Container

Brug Debian 12 eller 13, unprivileged, 1 vCPU, 512 MB RAM og 2 GB disk (1 GB RAM med Docker). Slå `nesting` til, også uden Docker: uden den kan systemd og tjenestens sandboxing fejle (`226/NAMESPACE`). Docker kræver desuden `keyctl`:

```bash
# på Proxmox-værten
pct create 210 local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst \
  --hostname stabbur --cores 1 --memory 512 --swap 0 \
  --rootfs local-lvm:4 --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1
pct start 210 && pct enter 210
```

Skabelonnavnet skal passe til det, der ligger i `pveam list local`.

### 2. Docker + app

```bash
apt update && apt install -y ca-certificates curl
curl -fsSL https://get.docker.com | sh
apt install -y git && mkdir -p /opt/stabbur && cd /opt/stabbur
git clone https://github.com/Jackass4life/Stabbur.git .
mkdir -p data && chown 1000:1000 data   # containeren kører som uid 1000
docker compose up -d --build
docker compose logs -f
```

Appen kører på `http://<lxc-ip>:8080`.

### 3. Uden Docker (anbefalet til små containere)

```bash
# i LXC'en, som root
apt update && apt install -y git
git clone https://github.com/Jackass4life/Stabbur.git && cd Stabbur
sh deploy/install.sh
```

Scriptet installerer Python og et virtualenv i `/opt/stabbur` og data i `/var/lib/stabbur`. Det opretter systemd-tjenesten `stabbur` med `MemoryMax=256M`, `CPUQuota=100%` og hærdning (`ProtectSystem=strict`, ingen rettigheder). Indstillinger ligger i `/etc/stabbur.env`.

```bash
systemctl status stabbur
journalctl -u stabbur -f
```

### Opgradering

Hent den nye kode, og kør `sh deploy/install.sh` igen (eller `docker compose up -d --build`). Databasen opgraderes automatisk ved start. Tag en backup først.

## Kamera og HTTPS

Browsere giver kun kameraadgang i en *secure context*, dvs. HTTPS eller `localhost`. Der er tre muligheder:

1. **USB/Bluetooth-stregkodescanner** (HID-tastatur). Kræver hverken HTTPS eller kamera. Scanneren skriver koden og Enter; kommandolinjen åbner selv. Det er den hurtigste løsning til at registrere mange varer.
2. **Reverse proxy med TLS** (Caddy, Nginx Proxy Manager, Traefik) foran `:8080`. Herefter virker `scan` på telefonen. Kører proxyen på en anden maskine eller container, skal `FORWARDED_ALLOW_IPS` sættes til dens IP (i `/etc/stabbur.env` eller `docker-compose.yml`). Ellers ser appen alle brugere som proxyen: fem forkerte logins spærrer for alle, og cookien markeres ikke `Secure`.
3. Cloudflare Tunnel eller tilsvarende. Login er indbygget, men sæt gerne Cloudflare Access foran, hvis appen bliver tilgængelig udefra.

Chrome og Edge på Android bruger browserens indbyggede `BarcodeDetector`. Safari på iOS og Firefox falder tilbage til den medfølgende ZXing (`static/vendor/zxing.min.js`, Apache-2.0), så der hentes intet fra CDN.

## Konfiguration (miljøvariabler)

| variabel | standard | formål |
|---|---|---|
| `DB_PATH` | `/data/stabbur.db` | SQLite-fil |
| `OFF_ENABLED` | `true` | opslag i Open Food Facts for ukendte stregkoder |
| `OFF_URL` | world.openfoodfacts.org v2 | egen mirror/proxy |
| `ADMIN_USER` / `ADMIN_PASSWORD` | tom | opretter første admin ved start, hvis der ikke findes brugere |
| `COOKIE_SECURE` | `auto` | `true` tvinger Secure-cookie. `auto` følger HTTPS (bag proxy: se `FORWARDED_ALLOW_IPS`) |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1,::1` | IP på din reverse proxy, hvis den kører på en anden maskine |
| `SESSION_DAYS` | `30` | sessionens levetid |
| `TZ` | `Europe/Copenhagen` | dato-beregning ("i dag") |
| `THREADS` | `4` | tråde til databasekald |
| `EVENTS_KEEP` | `20000` | hændelser i historikken |
| `GZIP` | `true` | komprimér svar |
| `PBKDF2_ITERATIONS` | `600000` | runder til nye adgangskoder (eksisterende opgraderes ved login) |
| `MODULES` | `all` | kommasepareret liste over aktive moduler |
| `DISABLED_MODULES` | tom | moduler der slås fra |

## Backup

```bash
# fra en anden maskine, f.eks. cron
# log ind som administrator og gem cookien, hent derefter backup
curl -fsS -c /tmp/bk.jar -H 'X-Requested-With: stabbur' -H 'Content-Type: application/json' \
  -d '{"username":"backup","password":"…"}' http://stabbur:8080/api/auth/login >/dev/null
curl -fsS -b /tmp/bk.jar http://stabbur:8080/api/backup -o stabbur-$(date +%F).db
```

`/api/backup` bruger SQLites online backup-API, så kopien er konsistent, også mens appen kører. `/api/export` leverer alt som JSON.

Til papirkopien: se [Nødprint](#nødprint).

## API

Alle kommandoer er tynde lag over REST, så alt kan også styres fra en shell:

```bash
H=http://stabbur:8080/api
# efter login som ovenfor (cookie i /tmp/bk.jar)
curl -s -b /tmp/bk.jar $H/status | jq '.counts, .coverage[] | select(.missing>0)'
curl -s -b /tmp/bk.jar -XPOST $H/consume -H 'X-Requested-With: stabbur' -H 'content-type: application/json' -d '{"product_id":1,"qty":2}'
```

| metode | sti |
|---|---|
| GET | `/auth/state`, `/users`, `/households`, `/locations`, `/locations/resolve?path=`, `/status`, `/lots?q=&item=&status=&location_id=`, `/products?q=`, `/products/{id}`, `/lookup/{stregkode}`, `/items`, `/settings`, `/log`, `/export`, `/backup` |
| POST | `/printout` (returnerer PDF), `/auth/setup`, `/auth/login`, `/auth/logout`, `/auth/password`, `/users`, `/households`, `/households/{id}/select`, `/locations`, `/products`, `/lots`, `/consume`, `/items` |
| PATCH | `/users/{id}`, `/households/{id}`, `/locations/{id}`, `/products/{id}`, `/lots/{id}`, `/items/{id}` |
| PUT | `/settings` |
| DELETE | `/users/{id}`, `/households/{id}?move_to=`, `/locations/{id}?move_to=`, `/products/{id}`, `/lots/{id}`, `/items/{id}` |

Alle data-kald gælder brugerens valgte husstand (`POST /households/{id}/select`).

OpenAPI-dokumentation ligger på `/docs`.

## Kendte begrænsninger i udkastet

- Alle brugere kan se og ændre alle husstande. Der er ingen adgangsstyring pr. husstand.
- Ingen push-notifikationer. Varsling sker i statuslinjen og fanetitlen (`(3) Stabbur`) og opdateres hvert 5. minut og ved fokus.
- Open Food Facts har ikke vægt eller kategori på alle danske varer. Så spørger appen, og værdien gemmes på varen, så der kun spørges én gang pr. stregkode.
- Medicin er et afkrydsningspunkt ("fast medicin til 7 døgn"), da doser ikke kan udledes af en stregkode.

## Licens

Apache-2.0, se [LICENSE](LICENSE).
