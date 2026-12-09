// Portaalmodus van de lichte versie: laden uit het portaal (echte portaalclient met een geheugenadapter), opbouwen uit
// de structuur en de samenvatting, objectsync, samenvatting, de bewaarder en de regel "nooit leeg overschrijven".
import { describe, it, expect, beforeEach, vi } from "vitest";
import { verbindPortaal, type Portaal, type Projectstructuur } from "@/portaal/portaalClient";
import * as m from "../src/model";
import * as P from "../src/portaal";

const PID = "p-000996";
const obj = (id: string, code: string, naam: string, niveau: number, ouderId: string | null) => ({
  id, code, naam, niveau, ouderId, objecttype: "Gemaal", toepassing: null, locatie: null, extern: false, eigenaarOrganisatie: null, uri: null,
});
const GV = obj("obj-gv", "GV", "Gemaal Voorofsepolder", 0, null);
const GVPK = obj("obj-gv-pk", "GV.PK", "Pompkelder Voorofsepolder", 1, GV.id);
const GVPI = obj("obj-gv-pi", "GV.PI", "Pompinstallatie Voorofsepolder", 1, GV.id);
const GD = obj("obj-gd", "GD", "Gemaal Doespolder", 0, null);
const GDPK = obj("obj-gd-pk", "GD.PK", "Pompkelder Doespolder", 1, GD.id);

function structuur(objecten = [GV, GVPK, GVPI, GD, GDPK]): Projectstructuur {
  return {
    format: "projectstructuur", schemaVersion: 1, projectId: PID,
    project: { nummer: "000996", naam: "Van Boekel - Gemalen", opdrachtgever: "Waterschap", start: null, eind: null },
    fasen: ["VO", "DO", "UO"], objecten, wbs: [],
    team: [
      { id: "t1", naam: "Anna de Vries", organisatie: "Van Boekel", rol: "Projectleider", email: "anna@voorbeeld.nl" },
      { id: "t2", naam: "Mark Jansen", organisatie: "Nobleo", rol: "Ontwerpleider", email: "m.jansen@voorbeeld.nl" },
    ],
    bijgewerkt: "2026-12-08T00:00:00Z",
  };
}
const SPAD = `projecten/${PID}`;
const SAM = `projecten/${PID}/samenvattingen/logboek`;
const BRON = {
  app: "logboek",
  bijgewerkt: "2026-12-01T10:00:00.000Z",
  registraties: [
    { nummer: "IS-0001", type: "issue", titel: "Sparing pompkelder", status: "open", datum: "2026-11-03", objectIds: [GVPK.id] },
    { nummer: "IS-0002", type: "issue", titel: "Kabeltracé Doespolder", status: "in behandeling", datum: "2026-11-04", objectIds: [GDPK.id] },
    { nummer: "WZ-0003", type: "wijziging", titel: "Dompelpompen i.p.v. vijzel", status: "goedgekeurd", datum: "2026-10-15", objectIds: [GV.id, "weg"] },
    { nummer: "RV-0001", type: "raakvlak", titel: "Sparingen persleidingen", status: "afgestemd", datum: "2026-11-26", objectIds: [GVPK.id, GVPI.id] },
    { nummer: "OK-0001", type: "ontwerpkeuze", titel: "Prefab dek", status: "onbekend", datum: "2026-08-20", objectIds: [] },
    { nummer: "XX-0001", type: "notitie", titel: "Geen type", status: "open", datum: "2026-08-20", objectIds: [] },
    { nummer: "IS-0001", type: "issue", titel: "Dubbel nummer", status: "open", datum: "2026-08-20", objectIds: [] },
  ],
};

// ---------- portaal met geheugenadapter (dezelfde weg als window.__portaalTestAdapter in de browser) ----------

type Docs = Map<string, string>;
let docs: Docs;
let faalSchrijf = false;
function zetPortaal(inhoud: Record<string, unknown>, objectId: string | null = null) {
  docs = new Map(Object.entries(inhoud).map(([k, v]) => [k, JSON.stringify(v)]));
  faalSchrijf = false;
  const opslag = new Map<string, string>([["portaal:context", JSON.stringify({ projectId: PID, objectId })]]);
  const g = globalThis as unknown as Record<string, unknown>;
  g.sessionStorage = { getItem: (k: string) => opslag.get(k) ?? null, setItem: (k: string, v: string) => void opslag.set(k, v) };
  g.window = {
    __portaalTestAdapter: {
      async lees(p: string) { return docs.has(p) ? JSON.parse(docs.get(p)!) : null; },
      async schrijf(p: string, d: unknown) { if (faalSchrijf) throw new Error("opslag weg"); docs.set(p, JSON.stringify(d)); },
      async verwijder(p: string) { docs.delete(p); },
      async lijst(c: string) {
        const diepte = c.split("/").length + 1;
        return [...docs.keys()].filter((k) => k.startsWith(c + "/") && k.split("/").length === diepte).map((k) => ({ id: k.split("/").pop(), data: JSON.parse(docs.get(k)!) }));
      },
    },
  };
}
const verbind = async () => (await verbindPortaal(P.PORTAAL_OPTIES))!;
const staatDoc = (tekst: string) => ({ [`${SPAD}/appstaat/logboek`]: { rev: "r1", totaal: 1, bijgewerkt: "x" }, [`${SPAD}/appstaat/logboek-r1-0`]: { deel: 0, totaal: 1, rev: "r1", tekst } });
async function opgeslagenProject(portaal: Portaal) {
  const t = await portaal.laadAppStaat();
  return t ? m.leesProject(t) : null;
}
const sam = () => (docs.has(SAM) ? JSON.parse(docs.get(SAM)!) : null);

beforeEach(() => zetPortaal({ [SPAD]: structuur() }));

describe("opties", () => {
  it("de pagina staat op apps/logboek.html: app logboek, terug via ../index.html", () => {
    expect(P.PORTAAL_OPTIES).toEqual({ app: "logboek", basis: "../index.html" });
  });
});

describe("project uit de portaalstructuur", () => {
  it("nummer, naam, opdrachtgever, fasen en team uit het portaal; de ontwerpleider uit het team", async () => {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    expect(p.meta).toEqual({ nummer: "000996", naam: "Van Boekel - Gemalen", opdrachtgever: "Waterschap" });
    expect(p.fasen).toEqual(["VO", "DO", "UO"]);
    expect(p.actieveFase).toBe("VO");
    expect(p.team).toEqual([
      { id: "t1", naam: "Anna de Vries", rol: "teamlid" },
      { id: "t2", naam: "Mark Jansen", rol: "ontwerpleider" },
    ]);
    expect(p.registraties).toEqual([]);
  });
  it("bij het koppelen blijven naam en nummer staan als het portaal ze niet heeft", () => {
    const p = P.projectUitStructuur(structuur());
    P.koppelPortaal(p, { ...structuur(), project: { nummer: "", naam: "" } });
    expect(p.meta).toMatchObject({ nummer: "000996", naam: "Van Boekel - Gemalen" });
  });
  it("zonder ontwerpleider of fasen in het portaal: standaardfasen en een ontwerpleider (portaal)", async () => {
    const s = { ...structuur(), fasen: [], team: [{ id: "t1", naam: "Anna", rol: "Projectleider" }] };
    const p = P.projectUitStructuur(s);
    expect(p.fasen).toEqual(["SO", "VO", "DO", "UO"]);
    expect(p.team.find((t) => t.rol === "ontwerpleider")).toEqual({ id: "portaal-ontwerpleider", naam: "Ontwerpleider (portaal)", rol: "ontwerpleider" });
  });
});

describe("objecten uit het portaal", () => {
  it("de OTL-csv van de client wordt de objectstructuur, met de hiërarchie", async () => {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    expect(P.synchroniseerObjecten(p, portaal.otlCsv())).toEqual({ nieuw: 5, gewijzigd: 0, verdwenen: 0, teHerkoppelen: 0 });
    expect(m.object(p, "GV.PK")).toMatchObject({ naam: "Pompkelder Voorofsepolder", niveau: 1, ouder: "GV", actief: true });
    expect(m.nakomelingen(p, "GV").sort()).toEqual(["GV.PI", "GV.PK"]);
  });
  it("zonder verschil gebeurt er niets (geen regel in het projectlogboek)", async () => {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    P.synchroniseerObjecten(p, portaal.otlCsv());
    const voor = m.schrijfProject(p);
    expect(P.synchroniseerObjecten(p, portaal.otlCsv())).toBeNull();
    expect(m.schrijfProject(p)).toBe(voor);
  });
  it("nieuwe en gewijzigde objecten worden bijgewerkt; registraties blijven altijd behouden", async () => {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    P.synchroniseerObjecten(p, portaal.otlCsv());
    P.registratiesUitSamenvatting(p, BRON, portaal.structuur);
    const aantal = p.registraties.length;
    zetPortaal({ [SPAD]: structuur([{ ...GV, naam: "Gemaal Voorofsepolder (nieuw)" }, GVPK, GVPI, GD, obj("obj-so", "SO", "Stuw Oost", 0, null)]) });
    const nieuw = await verbind();
    expect(P.synchroniseerObjecten(p, nieuw.otlCsv())).toEqual({ nieuw: 1, gewijzigd: 1, verdwenen: 1, teHerkoppelen: 1 });
    expect(m.object(p, "GV")!.naam).toBe("Gemaal Voorofsepolder (nieuw)");
    expect(m.object(p, "SO")!.actief).toBe(true);
    expect(m.object(p, "GD.PK")!.actief).toBe(false);
    expect(p.registraties.length).toBe(aantal);
    expect(m.teHerkoppelen(p).map((x) => x.nummer)).toEqual(["IS-0002"]);
  });
  it("een csv met fouten wijzigt niets en geeft een fout", () => {
    const p = P.projectUitStructuur(structuur());
    expect(() => P.synchroniseerObjecten(p, "code;naam\nX;Y\n")).toThrow(/Objecten uit het portaal/);
    expect(p.objecten).toEqual([]);
  });
});

describe("registraties uit de samenvatting", () => {
  async function opgebouwd() {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    P.synchroniseerObjecten(p, portaal.otlCsv());
    const uit = P.registratiesUitSamenvatting(p, BRON, portaal.structuur);
    return { p, uit, portaal };
  }
  it("nummer, type, titel, status, datum en objecten worden overgenomen", async () => {
    const { p } = await opgebouwd();
    expect(p.registraties.map((r) => [r.nummer, r.type, r.titel, r.status])).toEqual([
      ["IS-0001", "issue", "Sparing pompkelder", "open"],
      ["IS-0002", "issue", "Kabeltracé Doespolder", "in_behandeling"],
      ["WZ-0003", "wijziging", "Dompelpompen i.p.v. vijzel", "goedgekeurd"],
      ["RV-0001", "raakvlak", "Sparingen persleidingen", "afgestemd"],
      ["OK-0001", "ontwerpkeuze", "Prefab dek", "concept"],
    ]);
    const is1 = m.opNummer(p, "IS-0001")!;
    expect(is1.koppelingen).toEqual([{ soort: "exemplaar", object: "GV.PK" }]);
    expect(is1.fase).toBe("VO");
    expect(new Date(is1.op).getDate()).toBe(3);
    expect(m.opNummer(p, "WZ-0003")!.koppelingen).toEqual([{ soort: "exemplaar", object: "GV" }]);
    const rv = m.opNummer(p, "RV-0001")!;
    expect(rv.kanten.map((k) => [k.object, !!k.afgestemdOp])).toEqual([["GV.PK", true], ["GV.PI", true]]);
  });
  it("elke status is geldig voor zijn type in het model; wat niet om te zetten is, wordt gemeld", async () => {
    const { p, uit } = await opgebouwd();
    for (const r of p.registraties) expect(m.STATUSSEN[r.type]).toContain(r.status);
    expect(uit.aantal).toBe(5);
    expect(uit.meldingen.join("\n")).toMatch(/OK-0001.*status "onbekend".*Concept/);
    expect(uit.meldingen.join("\n")).toMatch(/XX-0001.*type "notitie"/);
    expect(uit.meldingen.join("\n")).toMatch(/IS-0001.*dubbel/);
    expect(uit.meldingen.join("\n")).toMatch(/WZ-0003.*1 object/);
  });
  it("types en statussen in een andere schrijfwijze worden omgezet", () => {
    const p = P.projectUitStructuur(structuur());
    const uit = P.registratiesUitSamenvatting(
      p,
      { registraties: [
        { nummer: "AF-0001", type: "Afwijkingen", titel: "a", status: "Ter goedkeuring", datum: "2026-01-02", objectIds: [] },
        { nummer: "RV-0002", type: "raakvlakafspraak", titel: "r", status: "Vastgesteld", datum: "2026-01-02", objectIds: [] },
        { nummer: "IS-0009", type: "issue", titel: "i", status: "afgesloten", datum: "2026-01-02", objectIds: [] },
      ] },
      structuur(),
    );
    expect(uit.aantal).toBe(3);
    expect(p.registraties.map((r) => [r.type, r.status])).toEqual([["afwijking", "ter_goedkeuring"], ["raakvlak", "vastgesteld"], ["issue", "opgelost"]]);
  });
  it("de nummering loopt door na de overgenomen nummers", async () => {
    const { p } = await opgebouwd();
    const ol = p.team.find((t) => t.rol === "ontwerpleider")!.id;
    expect(m.maakDirect(p, ol, { type: "issue", titel: "nieuw", objecten: [] }).nummer).toBe("IS-0003");
    expect(m.maakDirect(p, ol, { type: "wijziging", titel: "nieuw", objecten: [] }).nummer).toBe("WZ-0004");
  });
  it("alleen in een project zonder registraties (eenmalig)", async () => {
    const { p, portaal } = await opgebouwd();
    const voor = p.registraties.length;
    expect(P.registratiesUitSamenvatting(p, BRON, portaal.structuur).aantal).toBe(0);
    expect(p.registraties.length).toBe(voor);
  });
});

describe("samenvatting voor het portaal", () => {
  it("formaat { app, bijgewerkt, registraties: [{nummer,type,titel,status,datum,objectIds}] } met portaal-object-id's", async () => {
    const portaal = await verbind();
    const p = P.projectUitStructuur(portaal.structuur);
    P.synchroniseerObjecten(p, portaal.otlCsv());
    P.registratiesUitSamenvatting(p, BRON, portaal.structuur);
    const s = P.maakSamenvatting(p, portaal.structuur, { nu: new Date("2026-12-09T08:00:00Z") });
    expect(Object.keys(s)).toEqual(["app", "bijgewerkt", "registraties"]);
    expect(s.app).toBe("logboek");
    expect(s.bijgewerkt).toBe("2026-12-09T08:00:00.000Z");
    expect(s.registraties.map((r) => r.nummer)).toEqual(["IS-0001", "IS-0002", "OK-0001", "RV-0001", "WZ-0003"]);
    expect(s.registraties[0]).toEqual({ nummer: "IS-0001", type: "issue", titel: "Sparing pompkelder", status: "open", datum: "2026-11-03", objectIds: [GVPK.id] });
    expect(s.registraties.find((r) => r.nummer === "RV-0001")!.objectIds).toEqual([GVPK.id, GVPI.id]);
  });
  it("objecten die niet in de structuur staan en typekoppelingen vallen weg", () => {
    const p = P.projectUitStructuur(structuur());
    P.synchroniseerObjecten(p, "code;naam;niveau;objecttype;toepassing;locatie;ouder_code;extern;eigenaar_organisatie\nGV;Gemaal;0;Gemaal;;;;nee;\nLOS;Los;0;Gemaal;;;;nee;\n");
    const ol = P.ontwerpleider(p);
    const r = m.maakRegistratie(p, ol, { type: "issue", titel: "x", koppelingen: [{ soort: "exemplaar", object: "LOS" }, { soort: "exemplaar", object: "GV" }, { soort: "type", objecttype: "Gemaal", toepassing: null, bereik: null }] });
    expect(P.maakSamenvatting(p, structuur()).registraties.find((x) => x.nummer === r.nummer)!.objectIds).toEqual([GV.id]);
  });
});

describe("laden uit het portaal", () => {
  it("nog geen appstaat en geen samenvatting: nieuw project uit de structuur met objecten", async () => {
    const start = await P.laadUitPortaal(await verbind());
    expect(start.fout).toBeNull();
    expect(start.alleenLezen).toBe(false);
    expect(start.project.meta.nummer).toBe("000996");
    expect(m.actieveObjecten(start.project).map((o) => o.code).sort()).toEqual(["GD", "GD.PK", "GV", "GV.PI", "GV.PK"]);
    expect(start.project.registraties).toEqual([]);
    expect(start.portaalHeeftRegistraties).toBe(false);
  });
  it("nog geen appstaat, wel een samenvatting (zoals de demo): registraties eenmalig daaruit", async () => {
    zetPortaal({ [SPAD]: structuur(), [SAM]: BRON });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.project.registraties.length).toBe(5);
    expect(start.portaalHeeftRegistraties).toBe(true);
    expect(start.meldingen.join("\n")).toMatch(/5 registraties overgenomen/);
    expect(start.meldingen.join("\n")).toMatch(/XX-0001/);
  });
  it("een appstaat met het projectbestand wordt geladen; objecten worden bijgewerkt, registraties blijven", async () => {
    const eerst = await P.laadUitPortaal(await verbind());
    const p = eerst.project;
    const ol = P.ontwerpleider(p);
    m.maakDirect(p, ol, { type: "issue", titel: "Eigen issue", objecten: ["GD.PK"] });
    zetPortaal({ [SPAD]: structuur([GV, GVPK, GVPI, GD, GDPK, obj("obj-so", "SO", "Stuw Oost", 0, null)]), [SAM]: BRON, ...staatDoc(m.schrijfProject(p)) });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.fout).toBeNull();
    expect(start.project.registraties.map((r) => r.titel)).toEqual(["Eigen issue"]);
    expect(m.object(start.project, "SO")?.actief).toBe(true);
  });
  it("samenvatting ontbreekt bij het laden: samenvattingOnbekend; aanwezig: niet", async () => {
    expect((await P.laadUitPortaal(await verbind())).samenvattingOnbekend).toBe(true);
    zetPortaal({ [SPAD]: structuur(), [SAM]: BRON });
    expect((await P.laadUitPortaal(await verbind())).samenvattingOnbekend).toBe(false);
  });
  it("een appstaat zonder registraties (eerdere overname mislukt): de overname uit de samenvatting gebeurt alsnog", async () => {
    const leeg = P.projectUitStructuur(structuur());
    zetPortaal({ [SPAD]: structuur(), [SAM]: BRON, ...staatDoc(m.schrijfProject(leeg)) });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.fout).toBeNull();
    expect(start.project.registraties.length).toBe(5);
  });
  it("een appstaat van de oude browserversie (alleen de samenvatting) wordt opgebouwd uit structuur en samenvatting", async () => {
    zetPortaal({ [SPAD]: structuur(), ...staatDoc(JSON.stringify(BRON)) });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.fout).toBeNull();
    expect(start.project.registraties.length).toBe(5);
  });
  it("een appstaat die niet te lezen is: alleen lezen met een fout, project uit de structuur", async () => {
    zetPortaal({ [SPAD]: structuur(), [SAM]: BRON, ...staatDoc("{kapot") });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.alleenLezen).toBe(true);
    expect(start.fout).toMatch(/geen geldige JSON/);
    expect(start.project.meta.nummer).toBe("000996");
  });
  it("een onvolledig opgeslagen appstaat: ook alleen lezen", async () => {
    zetPortaal({ [SPAD]: structuur(), [`${SPAD}/appstaat/logboek`]: { rev: "r1", totaal: 2, bijgewerkt: "x" }, [`${SPAD}/appstaat/logboek-r1-0`]: { deel: 0, totaal: 2, rev: "r1", tekst: "{" } });
    const start = await P.laadUitPortaal(await verbind());
    expect(start.alleenLezen).toBe(true);
    expect(start.fout).toMatch(/onvolledig/);
  });
});

describe("objectfilter", () => {
  it("objectcodes van het gekozen object en alles eronder", async () => {
    zetPortaal({ [SPAD]: structuur() }, GV.id);
    const portaal = await verbind();
    const f = P.filterVoor(portaal)!;
    expect(f.naam).toBe("Gemaal Voorofsepolder");
    expect(f.code).toBe("GV");
    expect([...f.codes].sort()).toEqual(["GV", "GV.PI", "GV.PK"]);
  });
  it("zonder objectId geen filter; onbekend object: lege set", async () => {
    expect(P.filterVoor(await verbind())).toBeNull();
    zetPortaal({ [SPAD]: structuur() }, "bestaat-niet");
    const f = P.filterVoor(await verbind())!;
    expect(f.naam).toBe("onbekend object");
    expect(f.codes.size).toBe(0);
  });
  it("registraties en meldingen binnen het filter", async () => {
    zetPortaal({ [SPAD]: structuur(), [SAM]: BRON }, GV.id);
    const portaal = await verbind();
    const { project: p } = await P.laadUitPortaal(portaal);
    const f = P.filterVoor(portaal)!;
    expect(p.registraties.filter((r) => P.registratieBinnenFilter(p, r, f.codes)).map((r) => r.nummer)).toEqual(["IS-0001", "WZ-0003", "RV-0001"]);
    expect(P.objectenBinnenFilter(["GD.PK"], f.codes)).toBe(false);
    expect(P.objectenBinnenFilter(["GV.PI", "GD"], f.codes)).toBe(true);
  });
});

describe("bewaarder", () => {
  async function opzet(inhoud: Record<string, unknown> = { [SPAD]: structuur() }) {
    zetPortaal(inhoud);
    const portaal = await verbind();
    const start = await P.laadUitPortaal(portaal);
    let p: m.Project = start.project;
    const statussen: string[] = [];
    const b = P.maakBewaarder({ portaal, project: () => p, portaalHeeftRegistraties: start.portaalHeeftRegistraties, samenvattingOnbekend: start.samenvattingOnbekend, wacht: 1000, opStatus: (s) => statussen.push(s.tekst) });
    return { portaal, b, statussen, zet: (q: m.Project) => (p = q), p: () => p };
  }
  it("bewaart appstaat (het projectbestand) en samenvatting", async () => {
    const { portaal, b, p } = await opzet();
    m.maakDirect(p(), P.ontwerpleider(p()), { type: "issue", titel: "Nieuw", objecten: ["GV"] });
    expect(await b.nu()).toBe(true);
    expect((await opgeslagenProject(portaal))!.registraties.map((r) => r.titel)).toEqual(["Nieuw"]);
    expect(sam().registraties).toEqual([expect.objectContaining({ nummer: "IS-0001", objectIds: [GV.id] })]);
    expect(b.status().tekst).toBe("Opgeslagen in het portaal");
  });
  it("na een wijziging met 1 s debounce; meerdere wijzigingen geven één opslag", async () => {
    vi.useFakeTimers();
    try {
      const { portaal, b } = await opzet();
      const spy = vi.spyOn(portaal, "bewaarAppStaat");
      b.plan();
      await vi.advanceTimersByTimeAsync(500);
      b.plan();
      await vi.advanceTimersByTimeAsync(900);
      expect(spy).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("nooit een lege samenvatting over een niet-lege heen; de appstaat wel", async () => {
    const leeg = { app: "logboek", bijgewerkt: "x", registraties: [{ nummer: "XX-1", type: "notitie", titel: "t", status: "s", datum: "2026-01-01", objectIds: [] }] };
    const { portaal, b } = await opzet({ [SPAD]: structuur(), [SAM]: leeg });
    expect(await b.nu()).toBe(true);
    expect(sam()).toEqual(leeg);
    expect(await opgeslagenProject(portaal)).not.toBeNull();
    expect(b.status().tekst).toMatch(/samenvatting.*niet bijgewerkt/);
  });
  it("een lege samenvatting mag als het portaal een lege samenvatting had", async () => {
    const { b } = await opzet({ [SPAD]: structuur(), [SAM]: { app: "logboek", bijgewerkt: "x", registraties: [] } });
    await b.nu();
    expect(sam()).toMatchObject({ app: "logboek", registraties: [] });
    expect(sam().bijgewerkt).not.toBe("x");
  });
  it("samenvatting bij de start niet gelezen (ontbreekt of mislukt) en 0 registraties: de start schrijft niets", async () => {
    const { portaal, b } = await opzet();
    expect(await b.naStart()).toBe(true);
    expect(sam()).toBeNull();
    expect(await portaal.laadAppStaat()).toBeNull();
    expect(b.openstaand()).toBe(false);
  });
  it("samenvatting bij de start niet gelezen: geen lege samenvatting, ook niet na een andere wijziging", async () => {
    const { portaal, b, p } = await opzet();
    m.meld(p(), P.ontwerpleider(p()), { titel: "Hekwerk", omschrijving: "x", objecten: [] });
    expect(await b.nu()).toBe(true);
    expect(sam()).toBeNull();
    expect((await opgeslagenProject(portaal))!.meldingen.length).toBe(1);
  });
  it("samenvatting bij de start niet gelezen: een echte registratie schrijft appstaat en samenvatting", async () => {
    const { portaal, b, p } = await opzet();
    await b.naStart();
    m.maakDirect(p(), P.ontwerpleider(p()), { type: "issue", titel: "Eerste", objecten: [] });
    expect(await b.nu()).toBe(true);
    expect(sam().registraties.map((r: { titel: string }) => r.titel)).toEqual(["Eerste"]);
    expect((await opgeslagenProject(portaal))!.registraties.length).toBe(1);
  });
  it("met registraties schrijft ook de start (Ruling 14)", async () => {
    const { portaal, b } = await opzet({ [SPAD]: structuur(), [SAM]: BRON });
    expect(await b.naStart()).toBe(true);
    expect(sam().registraties.length).toBe(5);
    expect((await opgeslagenProject(portaal))!.registraties.length).toBe(5);
  });
  it("mislukt het maken van de samenvatting, dan toch de appstaat, met een melding", async () => {
    const { portaal, b, p } = await opzet();
    m.maakDirect(p(), P.ontwerpleider(p()), { type: "issue", titel: "Nieuw", objecten: [] });
    await b.nu();
    const voor = sam();
    (p().registraties[0] as unknown as { koppelingen: unknown }).koppelingen = null; // samenvatting kan niet
    p().registraties[0].titel = "Gewijzigd";
    expect(await b.nu()).toBe(true);
    expect(sam()).toEqual(voor);
    expect((await opgeslagenProject(portaal))!.registraties[0].titel).toBe("Gewijzigd");
    expect(b.status().fout).toBe(true);
    expect(b.status().tekst).toMatch(/samenvatting.*niet.*gemaakt/);
  });
  it("mislukt het schrijven, dan false en een melding; de volgende keer opnieuw", async () => {
    const { b } = await opzet();
    faalSchrijf = true;
    expect(await b.nu()).toBe(false);
    expect(b.status()).toEqual({ tekst: expect.stringMatching(/mislukt/), fout: true });
    expect(b.openstaand()).toBe(true);
    faalSchrijf = false;
    expect(await b.nu()).toBe(true);
    expect(b.openstaand()).toBe(false);
  });
});
