# Changelog

## [Unreleased]

### Rettet
- En scanning, mens Tilføj vare er åben, tilføjer altid varen, uanset scanningstilstanden (#11).
- Et langsomt stregkodeopslag overskriver ikke længere en formular, der er åbnet imens (#11).
- Paneler har et navn for skærmlæsere, holder på fokus og giver det tilbage ved lukning (#11).
- Ret af en vare bevarer indhold pr. stk for varer med enheden stk (#7).
- En stregkodescanner virker, selv om et informationspanel eller Tilføj vare er åbent (#7).
- Tastatur og skærmlæser flyttes med ind i nye paneler (#7).

### Ændret
- Vådservietter, affaldsposer, powerbank, lommelygte og FM-radio bekræftes med ét tryk som flueben. Har du dem allerede på lager, er fluebenet sat. Registrerede varer bevares, og punkter med et ændret mål røres ikke.
- **Historik** viser, hvad der er tilføjet, brugt, slettet og rettet, med varenavn og antal, dag for dag. Slettes en vare, noteres også det antal, der forsvandt.
- Nyt design til telefon og tablet: menu i bunden eller i siden, stor **Tilføj vare**-knap, kort hjemmeskærm og en side pr. kategori.
- Login har en knap.
- Alt gøres med knapper og formularer.

### Fjernet
- Kommandolinjen og de skrevne kommandoer.

### Sikkerhed
- Eksport og backup kræver nu administrator. Før kunne alle brugere hente hele databasen.
- Enheder på tjeklisten kan ikke længere bruges til at køre script i andres browser.

### Rettet
- Tomme navne og mængder giver en fejlbesked i stedet for serverfejl.
- Forbrug af nul eller negativt antal afvises.
- README: reverse proxy på en anden maskine kræver `FORWARDED_ALLOW_IPS`, og LXC skal have `nesting`.
