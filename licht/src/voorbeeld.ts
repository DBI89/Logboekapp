import { parseObjectCsv, parseDocumentCsv } from "@/domain/csv";
import { SO_CSV } from "@/seed/data/csv";
import { DOCUMENTEN_CSV } from "@/seed/data/documenten";
import * as m from "./model";

/** Voorbeeldproject Viaduct Noord (fictief), gelijk aan de demodata van de volledige app. */
export function maakVoorbeeld(): m.Project {
  const p = m.nieuwProject({ naam: "Traject N-weg — Viaduct Noord", nummer: "P-2026-014", opdrachtgever: "Provincie (fictief)" }, "Sanne de Vries");
  const ol = p.team[0].id;
  const oc = m.voegToeAanTeam(p, ol, { naam: "Joris Bakker", rol: "ontwerpcoordinator" });
  const constructeur = m.voegToeAanTeam(p, ol, { naam: "Fatma Yilmaz", rol: "teamlid" });
  const weg = m.voegToeAanTeam(p, ol, { naam: "Pieter Jansen", rol: "teamlid" });
  const inst = m.voegToeAanTeam(p, ol, { naam: "Lotte Visser", rol: "teamlid" });
  m.delegeer(p, ol, oc, true);
  m.importeerObjecten(p, ol, "SO", "OTL-export SO.csv", parseObjectCsv(SO_CSV).regels);
  p.actieveFase = "VO";
  m.zetEigenaar(p, ol, "VN", constructeur);
  m.zetEigenaar(p, ol, "TN-WL", weg);

  const ok = m.maakRegistratie(p, constructeur, {
    type: "ontwerpkeuze",
    titel: "Liggerdek in plaats van plaatdek",
    omschrijving: "Keuze van het dektype voor de drie overspanningen.",
    objecten: ["VN"],
    details: {
      vraagstuk: "Welk dektype past bij overspanningen tot 32 m en de bouwtijd boven de N-weg?",
      alternatieven: [
        { naam: "In het werk gestort plaatdek", voordelen: "Slank", nadelen: "Lange stremming N-weg" },
        { naam: "Prefab liggerdek", voordelen: "Korte stremming, bewezen", nadelen: "Hogere constructiehoogte" },
      ],
      criteria: "Stremming, kosten, onderhoud",
      gekozen: "Prefab liggerdek",
      motivatie: "Stremming van de N-weg blijft beperkt tot twee weekenden.",
      consequenties: "Constructiehoogte +0,3 m; aansluiting wegprofiel aanpassen.",
      instemming: { nodig: false },
    },
  });
  m.voerOvergangUit(p, constructeur, ok.id, "aanbieden");
  m.voerOvergangUit(p, ol, ok.id, "goedkeuren");

  const af = m.maakRegistratie(p, constructeur, {
    type: "afwijking",
    titel: "Betondekking steunpunten 40 mm in plaats van 45 mm",
    omschrijving: "Wapening en bekisting laten 45 mm niet toe bij de gekozen kolomafmeting.",
    koppelingen: [{ soort: "type", objecttype: "Onderbouw", toepassing: "Steunpunt", bereik: "VN" }],
    details: {
      afwijkingVan: "Programma van Eisen, eis K-112",
      artikel: "NEN-EN 1992-1-1, 4.4.1",
      eis: "Betondekking minimaal 45 mm (XD3)",
      voorgesteld: "Betondekking 40 mm met hoogwaardig beton C45/55 en coating",
      motivatie: "Gelijkwaardige duurzaamheid; past binnen de kolomafmeting.",
      gevolgen: { veiligheid: "Geen", kosten: "+ € 18.000 coating", planning: "Geen", beheer: "Coating inspecteren elke 10 jaar" },
      maatregelen: "Coating op spatzone, extra inspectie",
      instemming: { nodig: true, status: "aangevraagd", referentie: "RFC-2026-031" },
    },
  });
  af.eigenaar = constructeur;
  m.voerOvergangUit(p, constructeur, af.id, "aanbieden");

  m.maakRegistratie(p, weg, {
    type: "wijziging",
    titel: "Extra fietsstrook op het viaduct",
    omschrijving: "Opdrachtgever vraagt om een vrijliggende fietsstrook aan de noordzijde.",
    objecten: ["VN"],
    details: { aanleiding: "opdrachtgever", situatieOud: "2 rijstroken, geen fietsvoorziening", situatieNieuw: "2 rijstroken + fietsstrook 2,5 m" },
  });

  const is = m.maakRegistratie(p, constructeur, {
    type: "issue",
    titel: "Funderingsadvies steunpunt as-3 ontbreekt",
    omschrijving: "Sondering S-14 laat een slappe laag zien; geotechnisch advies nodig.",
    objecten: ["VN-SP-3"],
    details: { prioriteit: "hoog", gevolg: "Paalpuntniveau onbekend", streefdatum: "2026-12-12" },
  });
  m.voegVoortgangToe(p, constructeur, is.id, "Geotechnisch adviseur gebeld; sondering S-15 wordt aangevraagd.");

  const rv1 = m.maakRegistratie(p, constructeur, {
    type: "raakvlak",
    titel: "Oplegging overspanning as-1–as-2 op tussensteunpunt as-2",
    objecten: ["VN-OV-12", "VN-SP-2"],
    details: { soort: "fysiek", afspraak: "Elastomeer opleggingen, oplegbreedte 400 mm, ruimte voor vijzels." },
  });
  m.kantAfgestemd(p, constructeur, rv1.id, 0);
  m.kantAfgestemd(p, constructeur, rv1.id, 1);
  m.maakRegistratie(p, weg, {
    type: "raakvlak",
    titel: "Kruising middenspanningskabel met rijbaan rechts",
    omschrijving: "Netbeheerder Noord legt een nieuwe kabel onder de rijbaan.",
    objecten: ["EXT-KL", "TN-WL-RB-R"],
    details: { soort: "ruimtelijk", afspraak: "Kabel in mantelbuis op minimaal 1,2 m onder verharding." },
  });

  const oud = m.meld(p, inst, { titel: "Verlichting op viaduct: masten of leuningverlichting?", omschrijving: "Nog geen besluit; heeft invloed op de randelementen.", objecten: ["VN"] });
  oud.op = new Date(Date.now() - 10 * 86400000).toISOString();
  m.meld(p, oc, {
    titel: "Kabeltracé langs steunpunt as-1",
    omschrijving: "Besluit B-0012 uit Ontwerpteamoverleg #8: netbeheerder wil het kabeltracé langs steunpunt as-1 leggen. Afstemmen met fundering.",
    objecten: ["VN-SP-1"],
    bron: "ontwerppeil",
    bronRef: "OntwerpPeil · Ontwerpteamoverleg #8 · B-0012",
  });
  m.meld(p, constructeur, { titel: "Sparing voor afwatering ontbreekt in tekening", omschrijving: "Sparing voor afwatering ontbreekt in tekening", objecten: ["VN-SP-1"] });
  m.meld(p, weg, {
    titel: "Afwijking van de norm voor boogstraal toerit",
    omschrijving: "Boogstraal toerit noord wordt 180 m i.p.v. 250 m door ruimtebeslag.",
    objecten: ["TN-WL-RB-R"],
    bron: "mail",
    bronRef: "Mail opdrachtgever 18-11-2026",
  });

  const docs = parseDocumentCsv(DOCUMENTEN_CSV).regels.filter((d) => d.nummer !== "VN-NOT-003").map((d) => ({ ...d, revisie: "0" }));
  m.importeerDocumenten(p, ol, docs);
  m.legRevisieVast(p, ol, "VN-NOT-001", "A");
  return p;
}
