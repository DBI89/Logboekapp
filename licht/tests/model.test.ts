import { describe, it, expect } from "vitest";
import { parseObjectCsv } from "@/domain/csv";
import { DO_CSV } from "@/seed/data/csv";
import * as m from "../src/model";
import { basis, doe } from "./hulp";

const afw = { afwijkingVan: "NEN", eis: "45 mm", voorgesteld: "40 mm", motivatie: "m" };
const reg = (p: m.Project, id: string) => p.registraties.find((r) => r.id === id)!;

describe("project en team", () => {
  it("nieuw project heeft fasen, de maker als ontwerpleider en een lege inhoud", () => {
    const p = m.nieuwProject({ naam: "X", nummer: "1" }, "Sanne");
    expect(p.fasen).toEqual(["SO", "VO", "DO", "UO"]);
    expect(p.team).toEqual([expect.objectContaining({ naam: "Sanne", rol: "ontwerpleider" })]);
    expect(p.registraties).toEqual([]);
  });
  it("alleen de ontwerpleider beheert het team", () => {
    const { p, tl } = basis();
    expect(() => m.voegToeAanTeam(p, tl, { naam: "x", rol: "teamlid" })).toThrow("Alleen de ontwerpleider of ontwerpmanager");
  });
});

describe("meldingen", () => {
  it("snelinvoer koppelt een uniek object en geeft kandidaten bij twijfel", () => {
    const { p } = basis();
    expect(m.parseSnelinvoer(p, "Kabels door landhoofd #VN-LH-1")).toEqual({ titel: "Kabels door landhoofd", object: "VN-LH-1", kandidaten: [] });
    expect(m.parseSnelinvoer(p, "x #landhoofd #as-1").object).toBe("VN-LH-1");
    expect(m.parseSnelinvoer(p, "x #as-1").kandidaten.length).toBeGreaterThan(1);
  });
  it("melden, omzetten (alles-of-niets) en vervallen", () => {
    const { p, tl, oc } = basis();
    const mel = m.meld(p, tl, { titel: "Kabels", omschrijving: "x", objecten: ["VN-OV-12"] });
    expect(mel.nummer).toBe("M-0001");
    expect(() => m.zetOm(p, tl, mel.id, [{ type: "issue" }])).toThrow("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator");
    expect(() => doe(p, (k) => m.zetOm(k, oc, mel.id, [{ type: "issue" }, { type: "raakvlak" }]))).toThrow("Kies minstens twee objecten");
    expect(p.registraties).toEqual([]);
    expect(p.meldingen[0].status).toBe("nieuw");
    const [is] = doe(p, (k) => m.zetOm(k, oc, mel.id, [{ type: "issue" }]));
    expect(reg(p, is.id)).toMatchObject({ nummer: "IS-0001", status: "open", bronnen: [mel.id] });
    const m2 = m.meld(p, tl, { titel: "y", omschrijving: "y" });
    expect(() => m.laatVervallen(p, oc, m2.id, " ")).toThrow("Reden is verplicht");
  });
  it("telt werkdagen", () => {
    expect(m.werkdagenTussen(new Date("2026-11-20T10:00:00"), new Date("2026-11-23T10:00:00"))).toBe(1);
  });
});

describe("registraties en objecten", () => {
  it("telt door naar boven, typekoppeling geldt voor alle landhoofden, zonder dubbeltelling", () => {
    const { p, ol } = basis();
    const r = m.maakDirect(p, ol, { type: "afwijking", titel: "Dekking", objecten: ["VN-LH-1"] });
    reg(p, r.id).koppelingen.push({ soort: "type", objecttype: "Draagconstructie", toepassing: "Landhoofd", bereik: "VN" });
    expect(m.registratiesVoorObject(p, "VN-LH-1", { onderliggend: true })).toHaveLength(1);
    expect(m.registratiesVoorObject(p, "VN-LH-4", { onderliggend: false })[0].viaType).toBe(true);
    expect(m.registratiesVoorObject(p, "TN", { onderliggend: true })).toHaveLength(1);
    expect(m.registratiesVoorObject(p, "TN", { onderliggend: false })).toHaveLength(0);
  });
  it("weigert koppelen op niveau 4 en objecten die niet bestaan", () => {
    const { p, ol } = basis();
    expect(() => m.maakDirect(p, ol, { type: "issue", titel: "x", objecten: ["BESTAAT-NIET"] })).toThrow("Object bestaat niet of is niet actief");
  });
  it("eigenaar erft van het bovenliggende object", () => {
    const { p, ol, tl } = basis();
    m.zetEigenaar(p, ol, "VN", tl);
    expect(m.effectieveEigenaar(p, "VN-LH-1")).toBe(tl);
    expect(reg(p, m.maakDirect(p, ol, { type: "issue", titel: "x", objecten: ["VN-LH-1"] }).id).eigenaar).toBe(tl);
  });
  it("teamleden maken geen registratie direct", () => {
    const { p, tl } = basis();
    expect(() => m.maakDirect(p, tl, { type: "issue", titel: "x", objecten: [] })).toThrow("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator");
  });
});

describe("workflow", () => {
  const afwijking = () => {
    const b = basis();
    const r = m.maakDirect(b.p, b.oc, { type: "afwijking", titel: "Dekking", objecten: ["VN-LH-1"] });
    m.werkBij(b.p, b.tl, r.id, { details: afw });
    return { ...b, id: r.id };
  };
  it("statusmenu per rol, goedkeuren, bevriezen en tekstcorrectie", () => {
    const { p, ol, oc, tl, id } = afwijking();
    expect(m.mogelijkeOvergangen(p, tl, id).map((o) => o.actie)).toEqual([]);
    expect(m.mogelijkeOvergangen(p, oc, id).map((o) => o.actie)).toEqual(["aanbieden"]);
    m.voerOvergangUit(p, oc, id, "aanbieden");
    expect(() => m.werkBij(p, oc, id, { titel: "y" })).toThrow("ter goedkeuring");
    expect(m.mogelijkeOvergangen(p, oc, id).map((o) => o.actie)).toEqual([]);
    expect(m.mogelijkeOvergangen(p, ol, id).map((o) => o.actie)).toEqual(["goedkeuren", "afwijzen"]);
    m.voerOvergangUit(p, ol, id, "goedkeuren");
    expect(reg(p, id)).toMatchObject({ status: "goedgekeurd", goedgekeurd: { door: ol, onderDelegatie: false } });
    expect(() => m.werkBij(p, ol, id, { titel: "y" })).toThrow("bevroren");
    m.werkBij(p, ol, id, { titel: "Dekking landhoofd" }, { correctie: true });
    expect(() => m.werkBij(p, tl, id, { titel: "z" }, { correctie: true })).toThrow("Alleen de ontwerpleider of ontwerpmanager");
    expect(reg(p, id).historie.map((h) => h.actie)).toEqual(["aangemaakt", "bijgewerkt", "aangeboden", "goedgekeurd", "tekstcorrectie"]);
  });
  it("aanbieden vraagt verplichte velden; opsteller keurt niet zelf goed; delegatie", () => {
    const { p, ol, oc, tl } = basis();
    const r = m.maakDirect(p, ol, { type: "afwijking", titel: "x", objecten: [] });
    expect(() => m.voerOvergangUit(p, ol, r.id, "aanbieden")).toThrow(/Ontbrekende velden: .*Eis/);
    m.werkBij(p, ol, r.id, { details: afw });
    m.voerOvergangUit(p, ol, r.id, "aanbieden");
    expect(m.mogelijkeOvergangen(p, ol, r.id)).toEqual([]);
    expect(m.mogelijkeOvergangen(p, oc, r.id)).toEqual([]);
    m.delegeer(p, ol, oc, true);
    m.voerOvergangUit(p, oc, r.id, "goedkeuren");
    expect(reg(p, r.id).goedgekeurd?.onderDelegatie).toBe(true);
    expect(() => m.delegeer(p, tl, oc, false)).toThrow("Alleen de ontwerpleider of ontwerpmanager");
  });
  it("issue: voortgang, bevriezen bij in behandeling, opgelost vraagt oplossing", () => {
    const { p, oc, tl } = basis();
    const i = m.maakDirect(p, oc, { type: "issue", titel: "Advies", objecten: [] });
    m.voegVoortgangToe(p, tl, i.id, "Gebeld");
    m.voerOvergangUit(p, tl, i.id, "in_behandeling");
    expect(() => m.werkBij(p, tl, i.id, { titel: "x" })).toThrow("Issue is in behandeling");
    expect(() => m.voerOvergangUit(p, tl, i.id, "opgelost", {})).toThrow("Kies de registratie die het issue oplost");
    const k = m.maakDirect(p, oc, { type: "ontwerpkeuze", titel: "Keuze", objecten: [] });
    m.voerOvergangUit(p, tl, i.id, "opgelost", { oplossing: k.id });
    expect(() => m.voegVoortgangToe(p, tl, i.id, "x")).toThrow("Issue is afgerond");
    expect(reg(p, i.id).voortgang[0].tekst).toBe("Gebeld");
  });
  it("raakvlak: zelfde niveau, afstemmen per kant, bevriezen, eindoordeel", () => {
    const { p, ol, oc, tl, tl2 } = basis();
    m.zetEigenaar(p, ol, "VN", tl);
    expect(() => m.maakDirect(p, oc, { type: "raakvlak", titel: "x", objecten: ["VN-OV-12", "VN-LH-1"] })).toThrow("hetzelfde niveau");
    const rv = m.maakDirect(p, oc, { type: "raakvlak", titel: "Oplegging", objecten: ["VN-OV-12", "VN-SP-2"] });
    expect(reg(p, rv.id).kanten.map((k) => k.verantwoordelijke)).toEqual([tl, tl]);
    expect(() => m.kantAfgestemd(p, tl2, rv.id, 0)).toThrow("Alleen de verantwoordelijke");
    m.kantAfgestemd(p, tl, rv.id, 0);
    expect(() => m.werkBij(p, tl, rv.id, { details: { afspraak: "B" } })).toThrow("Afstemming is begonnen");
    m.kantAfgestemd(p, tl, rv.id, 1);
    expect(reg(p, rv.id).status).toBe("afgestemd");
    m.kantVerwerkt(p, tl, rv.id, 0);
    m.kantVerwerkt(p, tl, rv.id, 1);
    expect(m.mogelijkeOvergangen(p, ol, rv.id).map((o) => o.actie)).toEqual(["vaststellen", "terugsturen"]);
    m.voerOvergangUit(p, ol, rv.id, "terugsturen", { opmerking: "Detail", kanten: [1] });
    expect(reg(p, rv.id).status).toBe("afgestemd");
    m.kantVerwerkt(p, tl, rv.id, 1);
    m.voerOvergangUit(p, ol, rv.id, "vaststellen");
    expect(reg(p, rv.id).status).toBe("vastgesteld");
  });
  it("externe kant vraagt een bron", () => {
    const { p, ol, oc } = basis();
    const rv = m.maakDirect(p, oc, { type: "raakvlak", titel: "Kabel", objecten: ["EXT-KL", "TN-WL-RB-R"] });
    expect(() => m.kantAfgestemd(p, ol, rv.id, 0)).toThrow("bron");
  });
});

describe("fasen en vervangen", () => {
  it("vervangt een VO-keuze in DO pas na goedkeuring", () => {
    const { p, ol, oc } = basis();
    const k = m.maakDirect(p, oc, { type: "ontwerpkeuze", titel: "Liggerdek", objecten: ["VN"] });
    m.werkBij(p, oc, k.id, { details: { vraagstuk: "v", alternatieven: [{ naam: "A" }, { naam: "B" }], gekozen: "B", motivatie: "m" } });
    m.voerOvergangUit(p, oc, k.id, "aanbieden");
    m.voerOvergangUit(p, ol, k.id, "goedkeuren");
    const i = m.maakDirect(p, oc, { type: "issue", titel: "Open", objecten: [] });
    expect(() => m.startFase(p, ol, "DO", [])).toThrow(`Besluit ontbreekt voor IS-0001`);
    m.startFase(p, ol, "DO", [{ registratie: i.id, actie: "meenemen" }]);
    expect(reg(p, i.id).fase).toBe("DO");
    const { nieuwNummer } = m.voerOvergangUit(p, oc, k.id, "vervangen");
    const nieuw = p.registraties.find((r) => r.nummer === nieuwNummer)!;
    expect(nieuw).toMatchObject({ fase: "DO", status: "concept" });
    expect(reg(p, k.id).status).toBe("goedgekeurd");
    m.voerOvergangUit(p, oc, nieuw.id, "aanbieden");
    m.voerOvergangUit(p, ol, nieuw.id, "goedkeuren");
    expect(reg(p, k.id)).toMatchObject({ status: "vervangen", vervangenDoor: nieuw.id });
    expect(m.vervangenInFase(p, "DO")).toEqual([{ oud: k.id, nieuw: nieuw.id }]);
  });
});

describe("import en herkoppelen", () => {
  it("verdwenen object zet koppeling op te herkoppelen, herkoppelen door OL/OC", () => {
    const { p, ol, oc, tl } = basis("so");
    const i = m.maakDirect(p, oc, { type: "issue", titel: "Fundering", objecten: ["VN-SP-3", "VN-SP-1"] });
    const diff = m.vergelijkObjecten(p, parseObjectCsv(DO_CSV).regels);
    expect(diff.verdwenen).toEqual([{ code: "VN-SP-3", naam: "Steunpunt as-3", koppelingen: 1 }]);
    expect(() => m.importeerObjecten(p, tl, "DO", "do", parseObjectCsv(DO_CSV).regels)).toThrow("Alleen de ontwerpleider of ontwerpmanager");
    expect(m.importeerObjecten(p, ol, "DO", "do", parseObjectCsv(DO_CSV).regels).teHerkoppelen).toBe(1);
    const lijst = m.teHerkoppelen(p);
    expect(lijst).toEqual([expect.objectContaining({ registratie: i.id, code: "VN-SP-3", voorstellen: ["VN-SP-3A", "VN-SP-3B"] })]);
    expect(() => m.herkoppel(p, tl, i.id, lijst[0].index, "VN-SP-3A")).toThrow("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator");
    m.herkoppel(p, ol, i.id, lijst[0].index, "VN-SP-3A");
    expect(m.teHerkoppelen(p)).toEqual([]);
    expect(reg(p, i.id).koppelingen.map((k) => k.soort === "exemplaar" && k.object)).toEqual(["VN-SP-3A", "VN-SP-1"]);
  });
});

describe("documenten en rapport", () => {
  it("importeert de documentenlijst, stelt de rapporttabel samen, legt revisies vast", () => {
    const { p, ol, oc } = basis();
    const regels = [
      { nummer: "VN-NOT-002", titel: "Nota DO", discipline: "C", revisie: "0", status: "concept", fase: "VO", objecten: ["VN"] },
    ];
    expect(() => m.importeerDocumenten(p, ol, [{ ...regels[0], fase: "ZZ", objecten: ["X"] }])).toThrow(/onbekende fase "ZZ"[\s\S]*onbekend object "X"/);
    expect(m.importeerDocumenten(p, ol, regels)).toEqual({ nieuw: 1, bijgewerkt: 0 });
    const a = m.maakDirect(p, oc, { type: "afwijking", titel: "Dekking", objecten: ["VN-LH-1"] });
    m.werkBij(p, oc, a.id, { details: afw });
    m.voerOvergangUit(p, oc, a.id, "aanbieden");
    m.maakDirect(p, oc, { type: "afwijking", titel: "Concept", objecten: ["VN-LH-1"] });
    expect(m.rapportInhoud(p, "VN-NOT-002").perType.afwijking).toEqual([]);
    m.voerOvergangUit(p, ol, a.id, "goedkeuren");
    const inhoud = m.rapportInhoud(p, "VN-NOT-002");
    expect(inhoud.perType.afwijking.map((r) => r.nummer)).toEqual(["AF-0001"]);
    const rij = m.rapportRijen(p, inhoud).afwijking[0];
    expect(rij).toMatchObject({ "Nr.": "AF-0001", "Object(en)": "VN-LH-1", Eis: "45 mm" });
    m.legRevisieVast(p, ol, "VN-NOT-002", "A");
    expect(() => m.legRevisieVast(p, ol, "VN-NOT-002", "A")).toThrow("Revisie A is al vastgelegd");
    m.werkBij(p, ol, a.id, { titel: "Dekking landhoofd" }, { correctie: true });
    expect(m.verschilMetVorige(p, "VN-NOT-002")).toEqual({ vorige: "A", nieuw: [], gewijzigd: ["AF-0001"], vervallen: [] });
    m.sluitUit(p, ol, "VN-NOT-002", a.id, "Hoort elders");
    expect(m.rapportInhoud(p, "VN-NOT-002").uitgesloten).toHaveLength(1);
  });
});

describe("mijn werk en signalen", () => {
  it("toont goedkeuring, akkoord per kant en signalen", () => {
    const { p, ol, oc, tl } = basis();
    const a = m.maakDirect(p, oc, { type: "afwijking", titel: "x", objecten: [] });
    m.werkBij(p, oc, a.id, { details: afw });
    m.voerOvergangUit(p, oc, a.id, "aanbieden");
    expect(m.mijnWerk(p, ol).goedkeuren.map((r) => r.nummer)).toEqual(["AF-0001"]);
    m.zetEigenaar(p, ol, "VN", tl);
    m.maakDirect(p, oc, { type: "raakvlak", titel: "x", objecten: ["VN-OV-12", "VN-SP-2"] });
    expect(m.mijnWerk(p, tl).akkoord).toHaveLength(2);
    const mel = m.meld(p, tl, { titel: "Oud", omschrijving: "x" });
    mel.op = new Date(Date.now() - 12 * 86400000).toISOString();
    expect(m.signalen(p).map((s) => s.soort)).toContain("inbox_te_lang");
  });
});

describe("bestand", () => {
  it("leest een bewaard project terug en weigert een ander bestand", () => {
    const { p } = basis();
    expect(m.leesProject(m.schrijfProject(p))).toEqual(p);
    expect(() => m.leesProject('{"iets":1}')).toThrow("Dit is geen logboekbestand");
  });
});

describe("voorbeeldproject", () => {
  it("is volledig en goed te bewaren", async () => {
    const { maakVoorbeeld } = await import("../src/voorbeeld");
    const p = maakVoorbeeld();
    expect(p.registraties.map((r) => `${r.nummer}:${r.status}`).sort()).toEqual([
      "AF-0001:ter_goedkeuring", "IS-0001:open", "OK-0001:goedgekeurd", "RV-0001:afgestemd", "RV-0002:concept", "WZ-0001:concept",
    ]);
    expect(p.meldingen).toHaveLength(4);
    expect(p.documenten.map((d) => d.nummer).sort()).toEqual(["TN-NOT-001", "VN-NOT-001", "VN-NOT-002"]);
    expect(m.signalen(p).map((s) => s.soort)).toContain("inbox_te_lang");
    expect(m.leesProject(m.schrijfProject(p))).toEqual(p);
  });
});

describe("projectgegevens", () => {
  it("alleen de ontwerpleider wijzigt naam, nummer en inbox-termijn", () => {
    const { p, ol, tl } = basis();
    expect(() => m.wijzigProjectgegevens(p, tl, { naam: "x" })).toThrow("Alleen de ontwerpleider of ontwerpmanager");
    expect(() => m.wijzigProjectgegevens(p, ol, { naam: " " })).toThrow("Projectnaam is verplicht");
    m.wijzigProjectgegevens(p, ol, { naam: "Viaduct Zuid", nummer: "P-2", opdrachtgever: "RWS", inboxDrempel: 3 });
    expect(p.meta).toEqual({ naam: "Viaduct Zuid", nummer: "P-2", opdrachtgever: "RWS" });
    expect(p.inboxDrempel).toBe(3);
  });
});
