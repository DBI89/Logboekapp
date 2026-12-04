# Ontwerp logboek — lichte HTML-versie

Een tijdelijke testversie van het Ontwerp logboek in één HTML-bestand, met dezelfde opbouw als de
begrotings-, planning- en ontwerpregie-apps. Er is geen server of database nodig: het hele project
staat in één projectbestand `<nummer> <naam>.logboek.json`.

## Gebruiken

1. Open `dist/ontwerp-logboek.html` in Edge of Chrome (dubbelklikken).
2. Kies **Nieuw project**, **Project openen** of **Voorbeeldproject**.
3. Kies rechtsboven als wie je werkt; zo test je de rollen (ontwerpleider, coördinator, teamlid).
4. **Opslaan** vraagt de eerste keer waar het projectbestand moet komen (projectschijf of gesynchroniseerde
   SharePoint-map). Daarna schrijft de app elke wijziging direct terug. Binnen de deelbare link wordt opslaan
   een download.

De browser bewaart steeds een kopie van het laatst geopende project. ↶/↷ (Ctrl+Z/Ctrl+Y) maken handelingen
ongedaan. Er is geen AI in deze versie; het voorstel bij meldingen werkt op trefwoorden.

Let op: als twee mensen tegelijk in hetzelfde projectbestand werken, wint de laatste die opslaat.

## Bouwen en testen

```bash
npm run build:licht
```

```bash
npm run e2e:licht
```

De regels staan in `src/model.ts` en volgen de volledige app (`/src/domain`); de unittests staan in
`tests/model.test.ts` en draaien mee met `npm test`.
