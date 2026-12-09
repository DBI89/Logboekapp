# Ontwerp logboek — lichte HTML-versie

Een tijdelijke testversie van het Ontwerp logboek in één HTML-bestand, met dezelfde opbouw als de
begrotings-, planning- en ontwerpregie-apps. Er is geen server of database nodig: het hele project
staat in één projectbestand `<nummer> <naam>.logboek.json`.

## Gebruiken

1. Open `dist/ontwerp-logboek.html` in Edge of Chrome (dubbelklikken).
2. Kies **Nieuw project**, **Project openen** of **Voorbeeldproject**.
3. Kies rechtsboven als wie je werkt; zo test je de rollen (ontwerpmanager, ontwerpleider, coördinator, teamlid). Een ontwerpmanager heeft
   de rechten van een ontwerpleider.
4. **Opslaan** vraagt de eerste keer waar het projectbestand moet komen (projectschijf of gesynchroniseerde
   SharePoint-map). Daarna schrijft de app elke wijziging direct terug. Binnen de deelbare link wordt opslaan
   een download.

De browser bewaart steeds een kopie van het laatst geopende project. ↶/↷ (Ctrl+Z/Ctrl+Y) maken handelingen
ongedaan. Er is geen AI in deze versie; het voorstel bij meldingen werkt op trefwoorden.

Let op: als twee mensen tegelijk in hetzelfde projectbestand werken, wint de laatste die opslaat.

## In het Projectportaal

Het portaal zet dit bestand als `apps/logboek.html` neer en opent het met een project (en eventueel een object) als
context. De app herkent dat zelf en werkt dan in portaalmodus:

- Het projectbestand staat als appstaat `logboek` in het portaal; er is geen browserkopie en geen bestand op schijf.
  Zonder appstaat maakt de app een project uit de portaalstructuur (nummer, naam, team, fasen, objecten) en neemt
  hij de registraties eenmalig over uit de logboek-samenvatting van het portaal.
- Bij elke start worden de objecten uit het portaal bijgewerkt; registraties blijven altijd staan.
- Het team komt uit Projectorganisatie: bij elke start worden leden bijgewerkt op portaal-id (naam, rol uit de
  bevoegdheid; zonder bevoegdheid uit de vrije rol). Wie niet meer of niet actief in het portaal staat, wordt inactief.
  *Ik ben* toont alleen actieve leden met een bevoegdheid. Team en rollen zijn hier niet te wijzigen; delegeren wel.
- Na elke wijziging (1 s later) en bij **← Portaal** bewaart de app de appstaat en de samenvatting in het portaal.
- Is de app vanuit een object geopend, dan staat er een filterbalk *Gefilterd op …*; ✕ heft het filter op.
- Nieuw, Openen, Opslaan als bestand, Voorbeeldproject en de import van de objectstructuur zijn er niet; exports wel.
- Is de appstaat niet te lezen, dan opent de app alleen-lezen. Is het portaal niet bereikbaar, dan meldt de app dat.

## Bouwen en testen

```bash
npm run build:licht
```

```bash
npm run e2e:licht            # alle browsertests van de lichte versie, ook de portaalmodus
npm run e2e:licht:portaal    # alleen de portaalmodus
```

De regels staan in `src/model.ts` en volgen de volledige app (`/src/domain`); de unittests staan in
`tests/model.test.ts` en `tests/portaal.test.ts` en draaien mee met `npm test`.
