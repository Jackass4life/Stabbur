# Changelog

## [Unreleased]

### Ændret
- Nyt design til telefon og tablet: menu i bunden eller i siden, stor **Tilføj vare**-knap, kort hjemmeskærm og en side pr. kategori.
- Kommandolinjen er skjult, indtil den bruges (**Mere → Skriv en kommando**, `/`, ⌘K eller en stregkodescanner). Den har nu knapperne OK og Luk.
- Login har en knap.

### Sikkerhed
- Eksport og backup kræver nu administrator. Før kunne alle brugere hente hele databasen.
- Enheder på tjeklisten kan ikke længere bruges til at køre script i andres browser.

### Rettet
- Tomme navne og mængder giver en fejlbesked i stedet for serverfejl.
- Forbrug af nul eller negativt antal afvises.
- README: reverse proxy på en anden maskine kræver `FORWARDED_ALLOW_IPS`, og LXC skal have `nesting`.
