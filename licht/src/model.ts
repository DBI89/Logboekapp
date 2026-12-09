/**
 * Lichte versie van het Ontwerp logboek: het hele project is één JSON-bestand.
 * Alle functies werken op een Project-object. De app roept ze aan op een kopie en bewaart die kopie
 * alleen als er geen fout optrad; zo is elke handeling alles-of-niets en werkt ongedaan maken eenvoudig.
 * De regels volgen de volledige app (src/domain).
 */
import type { ImportRegel, DocumentRegel } from "@/domain/csv";
import { valideerDetails, ontbrekendeVelden, VELD_LABEL } from "@/domain/velden";
import { tekstHash } from "@/domain/hash";
import { STATUS_LABEL } from "@/domain/labels";

export type RegistratieType = "issue" | "afwijking" | "wijziging" | "ontwerpkeuze" | "raakvlak";
export type Rol = "teamlid" | "ontwerpcoordinator" | "ontwerpleider" | "ontwerpmanager";
/** Bevoegdheid uit Projectorganisatie (portaal); '' is geen bevoegdheid (bijv. opdrachtgever of externe partij). */
export type Bevoegdheid = "" | Rol;
/**
 * Teamlid. `bevoegdheid` en `actief` komen alleen uit het portaal: zonder `bevoegdheid` (lokaal team of oude
 * portaalstructuur) telt alleen de rol; `actief: false` is een lid dat niet meer (actief) in het portaal staat.
 */
export type Persoon = { id: string; naam: string; rol: Rol; bevoegdheid?: Bevoegdheid; actief?: boolean };
export type Obj = {
  code: string;
  naam: string;
  niveau: number;
  objecttype: string;
  toepassing: string | null;
  locatie: string | null;
  ouder: string | null;
  extern: boolean;
  eigenaarOrganisatie: string | null;
  eigenaar: string | null;
  actief: boolean;
};
export type Koppeling = (
  | { soort: "exemplaar"; object: string }
  | { soort: "type"; objecttype: string; toepassing: string | null; bereik: string | null }
) & { teHerkoppelen?: boolean };
export type Kant = { object: string; verantwoordelijke: string | null; afgestemdOp: string | null; bron: string | null; verwerktOp: string | null };
export type Gebeurtenis = { op: string; door: string; actie: string; info?: string };
export type Registratie = {
  id: string;
  type: RegistratieType;
  nummer: string;
  titel: string;
  omschrijving: string;
  fase: string;
  status: string;
  eigenaar: string | null;
  door: string;
  op: string;
  details: Record<string, unknown>;
  koppelingen: Koppeling[];
  kanten: Kant[];
  relaties: { soort: "vervangt" | "lost_op" | "verfijnt"; naar: string }[];
  bronnen: string[];
  voortgang: { tekst: string; door: string; op: string }[];
  goedgekeurd: { door: string; op: string; onderDelegatie: boolean } | null;
  verwerkt: { door: string; op: string } | null;
  afwijsToelichting: string | null;
  vervangenDoor: string | null;
  historie: Gebeurtenis[];
};
export type BronSoort = "waarneming" | "mail" | "overleg" | "document" | "ontwerppeil";
export type Melding = {
  id: string;
  nummer: string;
  titel: string;
  omschrijving: string;
  fase: string;
  status: "nieuw" | "omgezet" | "samengevoegd" | "vervallen";
  bron: BronSoort;
  bronRef: string | null;
  door: string;
  op: string;
  objecten: string[];
  reden: string | null;
  beoordeeldDoor: string | null;
};
export type Document = { nummer: string; titel: string; discipline: string; revisie: string; status: string; fase: string; objecten: string[] };
export type Snapshot = { document: string; revisie: string; op: string; door: string; inhoud: { id: string; nummer: string; status: string; hash: string }[] };
export type Project = {
  soort: "ontwerp-logboek";
  versie: 1;
  meta: { naam: string; nummer: string; opdrachtgever?: string };
  fasen: string[];
  actieveFase: string;
  team: Persoon[];
  delegaties: string[];
  inboxDrempel: number;
  objecten: Obj[];
  meldingen: Melding[];
  registraties: Registratie[];
  documenten: Document[];
  uitsluitingen: { document: string; registratie: string; reden: string; door: string; op: string }[];
  snapshots: Snapshot[];
  tellers: Record<string, number>;
  logboek: Gebeurtenis[];
};

export class Fout extends Error {
  constructor(melding: string) {
    super(melding);
    this.name = "Fout";
  }
}

export const TYPEN: RegistratieType[] = ["issue", "afwijking", "wijziging", "ontwerpkeuze", "raakvlak"];
const PREFIX: Record<RegistratieType | "melding", string> = { melding: "M", issue: "IS", afwijking: "AF", wijziging: "WZ", ontwerpkeuze: "OK", raakvlak: "RV" };
const BEVROREN = ["goedgekeurd", "verwerkt", "vervangen", "afgestemd", "vastgesteld"];
const nu = () => new Date().toISOString();
const nieuwId = () => (typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

// ---------- Project, team, rechten ----------

export function nieuwProject(meta: { naam: string; nummer: string; opdrachtgever?: string }, maker: string): Project {
  return {
    soort: "ontwerp-logboek",
    versie: 1,
    meta: { ...meta },
    fasen: ["SO", "VO", "DO", "UO"],
    actieveFase: "SO",
    team: [{ id: nieuwId(), naam: maker.trim() || "Ontwerpleider", rol: "ontwerpleider" }],
    delegaties: [],
    inboxDrempel: 5,
    objecten: [],
    meldingen: [],
    registraties: [],
    documenten: [],
    uitsluitingen: [],
    snapshots: [],
    tellers: {},
    logboek: [],
  };
}

export function schrijfProject(p: Project): string {
  return JSON.stringify(p, null, 2);
}

export function leesProject(tekst: string): Project {
  let p: Project;
  try {
    p = JSON.parse(tekst);
  } catch {
    throw new Fout("Dit is geen logboekbestand (geen geldige JSON).");
  }
  if (p?.soort !== "ontwerp-logboek") throw new Fout("Dit is geen logboekbestand.");
  return p;
}

export const persoon = (p: Project, id: string | null | undefined) => p.team.find((t) => t.id === id);
export const naamVan = (p: Project, id: string | null | undefined) => persoon(p, id)?.naam ?? "–";
export const rolVan = (p: Project, wie: string): Rol | null => persoon(p, wie)?.rol ?? null;
export const ROL_LABEL: Record<Rol, string> = { teamlid: "Teamlid", ontwerpcoordinator: "Ontwerpcoördinator", ontwerpleider: "Ontwerpleider", ontwerpmanager: "Ontwerpmanager" };
/** Ontwerpleider en ontwerpmanager: de ontwerpmanager heeft overal minstens de rechten van een ontwerpleider. */
export const isLeiding = (rol: Rol | null | undefined) => rol === "ontwerpleider" || rol === "ontwerpmanager";
export const isOntwerpleider = (p: Project, wie: string) => isLeiding(rolVan(p, wie));
export const magBeoordelen = (p: Project, wie: string) => isLeiding(rolVan(p, wie)) || rolVan(p, wie) === "ontwerpcoordinator";
/** Kan als "Ik ben" gekozen worden: actief en met een bevoegdheid (lokaal team: altijd). */
export const kanKiezen = (t: Persoon) => t.actief !== false && t.bevoegdheid !== "";
export const kiesbaar = (p: Project) => p.team.filter(kanKiezen);
export const magKiezen = (p: Project, id: string | null | undefined) => {
  const t = persoon(p, id);
  return !!t && kanKiezen(t);
};
export const bevoegdheidLabel = (t: Persoon) => (t.bevoegdheid === "" ? "Geen bevoegdheid" : ROL_LABEL[t.rol]);

function lid(p: Project, wie: string) {
  if (!rolVan(p, wie)) throw new Fout("Je staat niet in het projectteam.");
}
function alleenOL(p: Project, wie: string, wat: string) {
  if (!isOntwerpleider(p, wie)) throw new Fout(`Alleen de ontwerpleider of ontwerpmanager ${wat}`);
}

export function magGoedkeuren(p: Project, wie: string, r: Registratie): { ok: true } | { ok: false; reden: string } {
  const rol = rolVan(p, wie);
  if (!isLeiding(rol) && rol !== "ontwerpcoordinator") return { ok: false, reden: "Geen bevoegdheid" };
  if (r.door === wie) return { ok: false, reden: "Opsteller mag niet zelf goedkeuren" };
  if (rol === "ontwerpcoordinator" && !p.delegaties.includes(wie)) return { ok: false, reden: "Geen delegatie" };
  return { ok: true };
}

export function voegToeAanTeam(p: Project, wie: string, invoer: { naam: string; rol: Rol }): string {
  alleenOL(p, wie, "beheert het team");
  if (!invoer.naam.trim()) throw new Fout("Naam is verplicht");
  const id = nieuwId();
  p.team.push({ id, naam: invoer.naam.trim(), rol: invoer.rol });
  return id;
}

export function wijzigRol(p: Project, wie: string, id: string, rol: Rol) {
  alleenOL(p, wie, "beheert het team");
  const t = persoon(p, id);
  if (!t) throw new Fout("Teamlid bestaat niet");
  if (isLeiding(t.rol) && !isLeiding(rol) && !p.team.some((x) => x.id !== id && isLeiding(x.rol) && x.actief !== false))
    throw new Fout("Er moet minstens één ontwerpleider of ontwerpmanager blijven");
  t.rol = rol;
  if (rol !== "ontwerpcoordinator") p.delegaties = p.delegaties.filter((d) => d !== id);
}

export function delegeer(p: Project, wie: string, aan: string, actief: boolean) {
  alleenOL(p, wie, "mag delegeren");
  if (rolVan(p, aan) !== "ontwerpcoordinator") throw new Fout("Delegeren kan alleen aan een ontwerpcoördinator");
  p.delegaties = p.delegaties.filter((d) => d !== aan);
  if (actief) p.delegaties.push(aan);
}

function volgendNummer(p: Project, soort: RegistratieType | "melding") {
  const k = PREFIX[soort];
  p.tellers[k] = (p.tellers[k] ?? 0) + 1;
  return `${k}-${String(p.tellers[k]).padStart(4, "0")}`;
}

function log(r: Registratie, door: string, actie: string, info?: string) {
  r.historie.push({ op: nu(), door, actie, ...(info ? { info } : {}) });
}

// ---------- Objecten ----------

export const object = (p: Project, code: string) => p.objecten.find((o) => o.code === code);
export const actieveObjecten = (p: Project) => p.objecten.filter((o) => o.actief);

export function voorouders(p: Project, code: string): string[] {
  const uit: string[] = [];
  let o = object(p, code)?.ouder ?? null;
  while (o && !uit.includes(o)) {
    uit.push(o);
    o = object(p, o)?.ouder ?? null;
  }
  return uit;
}

export function nakomelingen(p: Project, code: string): string[] {
  const actief = actieveObjecten(p);
  const uit: string[] = [];
  const stapel = actief.filter((o) => o.ouder === code).map((o) => o.code);
  while (stapel.length) {
    const c = stapel.pop()!;
    uit.push(c);
    stapel.push(...actief.filter((o) => o.ouder === c).map((o) => o.code));
  }
  return uit;
}

export function effectieveEigenaar(p: Project, code: string): string | null {
  let c: string | null = code;
  const gezien = new Set<string>();
  while (c && !gezien.has(c)) {
    gezien.add(c);
    const o = object(p, c);
    if (!o) return null;
    if (o.eigenaar) return o.eigenaar;
    c = o.ouder;
  }
  return null;
}

export function zetEigenaar(p: Project, wie: string, code: string, eigenaar: string | null) {
  alleenOL(p, wie, "wijst objecteigenaren aan");
  const o = object(p, code);
  if (!o) throw new Fout("Object bestaat niet");
  if (eigenaar && !persoon(p, eigenaar)) throw new Fout("Eigenaar moet in het projectteam staan");
  o.eigenaar = eigenaar;
}

export type ObjectDiff = { nieuw: ImportRegel[]; gewijzigd: { code: string; velden: string[] }[]; verdwenen: { code: string; naam: string; koppelingen: number }[] };

export function vergelijkObjecten(p: Project, regels: ImportRegel[]): ObjectDiff {
  const actief = actieveObjecten(p);
  const perCode = new Map(actief.map((o) => [o.code, o]));
  const codes = new Set(regels.map((r) => r.code));
  const gewijzigd: ObjectDiff["gewijzigd"] = [];
  for (const r of regels) {
    const o = perCode.get(r.code);
    if (!o) continue;
    const velden: string[] = [];
    if (o.naam !== r.naam) velden.push("naam");
    if (o.niveau !== r.niveau) velden.push("niveau");
    if (o.objecttype !== r.objecttype) velden.push("objecttype");
    if (o.toepassing !== r.toepassing) velden.push("toepassing");
    if (o.locatie !== r.locatie) velden.push("locatie");
    if (o.ouder !== r.ouderCode) velden.push("plaats in boom");
    if (velden.length) gewijzigd.push({ code: r.code, velden });
  }
  const aantal = (code: string) =>
    p.registraties.reduce((n, reg) => n + reg.koppelingen.filter((k) => k.soort === "exemplaar" && k.object === code).length, 0);
  return {
    nieuw: regels.filter((r) => !perCode.has(r.code)),
    gewijzigd,
    verdwenen: actief.filter((o) => !codes.has(o.code)).map((o) => ({ code: o.code, naam: o.naam, koppelingen: aantal(o.code) })),
  };
}

export function importeerObjecten(p: Project, wie: string, fase: string, bestand: string, regels: ImportRegel[]) {
  alleenOL(p, wie, "mag importeren");
  const codes = new Set(regels.map((r) => r.code));
  for (const r of regels) if (r.ouderCode && !codes.has(r.ouderCode)) throw new Fout(`Onbekende ouder_code "${r.ouderCode}" bij ${r.code}`);
  const diff = vergelijkObjecten(p, regels);
  for (const r of regels) {
    const bestaand = object(p, r.code);
    const velden = {
      naam: r.naam,
      niveau: r.niveau,
      objecttype: r.objecttype,
      toepassing: r.toepassing,
      locatie: r.locatie,
      ouder: r.ouderCode,
      extern: r.extern,
      eigenaarOrganisatie: r.eigenaarOrganisatie,
      actief: true,
    };
    if (bestaand) Object.assign(bestaand, velden);
    else p.objecten.push({ code: r.code, eigenaar: null, ...velden });
  }
  const weg = new Set(diff.verdwenen.map((v) => v.code));
  for (const o of p.objecten) if (weg.has(o.code)) o.actief = false;
  let teHerkoppelen = 0;
  for (const reg of p.registraties)
    for (const k of reg.koppelingen) {
      const raakt = k.soort === "exemplaar" ? weg.has(k.object) : k.bereik !== null && weg.has(k.bereik);
      if (raakt && !k.teHerkoppelen) {
        k.teHerkoppelen = true;
        teHerkoppelen++;
      }
    }
  p.logboek.push({ op: nu(), door: wie, actie: "objectimport", info: `${bestand} (${fase}): ${diff.nieuw.length} nieuw, ${diff.gewijzigd.length} gewijzigd, ${weg.size} verdwenen` });
  return { nieuw: diff.nieuw.length, gewijzigd: diff.gewijzigd.length, verdwenen: weg.size, teHerkoppelen };
}

export function teHerkoppelen(p: Project) {
  const actief = actieveObjecten(p);
  const uit: { registratie: string; nummer: string; index: number; code: string; naam: string; voorstellen: string[] }[] = [];
  for (const r of p.registraties)
    r.koppelingen.forEach((k, index) => {
      if (!k.teHerkoppelen) return;
      const code = k.soort === "exemplaar" ? k.object : k.bereik!;
      const oud = object(p, code);
      let voorstellen = actief
        .filter(
          (o) =>
            o.code.startsWith(code) ||
            (o.ouder === oud?.ouder && o.objecttype === oud?.objecttype && !!o.locatie && !!oud?.locatie && o.locatie.includes(oud.locatie)),
        )
        .map((o) => o.code);
      if (!voorstellen.length && oud?.ouder && object(p, oud.ouder)?.actief) voorstellen = [oud.ouder];
      uit.push({ registratie: r.id, nummer: r.nummer, index, code, naam: oud?.naam ?? code, voorstellen: [...new Set(voorstellen)].sort() });
    });
  return uit;
}

export function herkoppel(p: Project, wie: string, registratieId: string, index: number, code: string) {
  if (!magBeoordelen(p, wie)) throw new Fout("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator mag herkoppelen");
  const r = haal(p, registratieId);
  const k = r.koppelingen[index];
  if (!k) throw new Fout("Koppeling bestaat niet");
  if (!k.teHerkoppelen && BEVROREN.includes(r.status)) throw new Fout("Registratie is bevroren");
  if (!object(p, code)?.actief) throw new Fout("Kies een bestaand object");
  const oud = k.soort === "exemplaar" ? k.object : k.bereik;
  if (k.soort === "exemplaar") k.object = code;
  else k.bereik = code;
  delete k.teHerkoppelen;
  if (r.type === "raakvlak")
    for (const kant of r.kanten)
      if (kant.object === oud) {
        kant.object = code;
        kant.verantwoordelijke = effectieveEigenaar(p, code);
      }
  log(r, wie, "herkoppeld", `${oud} → ${code}`);
}

// ---------- Meldingen ----------

const delen = (s: string | null | undefined) => (s ?? "").toLowerCase().split(/[\s–—,;()/]+/).filter(Boolean);

export function zoekObjecten(p: Project, tokens: string[]): Obj[] {
  const t = tokens.map((x) => x.toLowerCase()).filter(Boolean);
  if (!t.length) return [];
  const actief = actieveObjecten(p);
  const exact = actief.filter((o) => t.length === 1 && o.code.toLowerCase() === t[0]);
  if (exact.length) return exact;
  return actief.filter((o) => {
    const w = new Set([...delen(o.naam), ...delen(o.locatie), ...delen(o.toepassing), o.code.toLowerCase()]);
    return t.every((x) => w.has(x));
  });
}

export function parseSnelinvoer(p: Project, tekst: string) {
  const tokens = [...tekst.matchAll(/#([^\s#]+)/g)].map((m) => m[1]);
  const titel = tekst.replace(/#[^\s#]+/g, "").replace(/\s+/g, " ").trim();
  if (!tokens.length) return { titel, object: null as string | null, kandidaten: [] as string[] };
  const treffers = zoekObjecten(p, tokens);
  if (treffers.length === 1) return { titel, object: treffers[0].code as string | null, kandidaten: [] as string[] };
  return { titel, object: null as string | null, kandidaten: treffers.map((o) => o.code).sort() };
}

function controleerObjecten(p: Project, codes: string[]) {
  for (const c of codes) {
    const o = object(p, c);
    if (!o?.actief) throw new Fout("Object bestaat niet of is niet actief");
    if (o.niveau > 3) throw new Fout("Koppelen kan alleen op niveau 0 t/m 3");
  }
}

export function meld(
  p: Project,
  wie: string,
  invoer: { titel: string; omschrijving: string; objecten?: string[]; bron?: BronSoort; bronRef?: string | null },
): Melding {
  lid(p, wie);
  if (!invoer.titel?.trim()) throw new Fout("Titel is verplicht");
  if (!invoer.omschrijving?.trim()) throw new Fout("Omschrijving is verplicht");
  const objecten = [...new Set(invoer.objecten ?? [])];
  controleerObjecten(p, objecten);
  const m: Melding = {
    id: nieuwId(),
    nummer: volgendNummer(p, "melding"),
    titel: invoer.titel.trim(),
    omschrijving: invoer.omschrijving.trim(),
    fase: p.actieveFase,
    status: "nieuw",
    bron: invoer.bron ?? "waarneming",
    bronRef: invoer.bronRef?.trim() || null,
    door: wie,
    op: nu(),
    objecten,
    reden: null,
    beoordeeldDoor: null,
  };
  p.meldingen.push(m);
  return m;
}

function haalMelding(p: Project, wie: string, id: string) {
  if (!magBeoordelen(p, wie)) throw new Fout("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator mag meldingen beoordelen");
  const m = p.meldingen.find((x) => x.id === id);
  if (!m) throw new Fout("Melding bestaat niet");
  if (m.status !== "nieuw") throw new Fout("Melding is al beoordeeld");
  return m;
}

export function zetOm(p: Project, wie: string, meldingId: string, doelen: { type: RegistratieType; titel?: string; objecten?: string[] }[]) {
  const m = haalMelding(p, wie, meldingId);
  if (!doelen.length) throw new Fout("Kies minstens één registratietype");
  const uit = doelen.map((d) => {
    const r = maakRegistratie(p, wie, { type: d.type, titel: d.titel?.trim() || m.titel, omschrijving: m.omschrijving, objecten: d.objecten ?? m.objecten, fase: m.fase });
    r.bronnen.push(m.id);
    return { id: r.id, nummer: r.nummer };
  });
  m.status = "omgezet";
  m.beoordeeldDoor = wie;
  return uit;
}

export function voegSamen(p: Project, wie: string, meldingId: string, registratieId: string) {
  const m = haalMelding(p, wie, meldingId);
  const r = haal(p, registratieId);
  if (!r.bronnen.includes(m.id)) r.bronnen.push(m.id);
  m.status = "samengevoegd";
  m.beoordeeldDoor = wie;
  log(r, wie, "melding samengevoegd", m.nummer);
}

export function laatVervallen(p: Project, wie: string, meldingId: string, reden: string) {
  if (!reden?.trim()) throw new Fout("Reden is verplicht");
  const m = haalMelding(p, wie, meldingId);
  m.status = "vervallen";
  m.reden = reden.trim();
  m.beoordeeldDoor = wie;
}

export function werkdagenTussen(van: Date, tot: Date): number {
  const d = new Date(van.getFullYear(), van.getMonth(), van.getDate());
  const eind = new Date(tot.getFullYear(), tot.getMonth(), tot.getDate());
  let n = 0;
  while (d < eind) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n++;
  }
  return n;
}

const STOP = new Set(["de", "het", "een", "van", "en", "in", "op", "bij", "voor", "met", "te", "is", "niet", "door", "aan", "naar", "of", "om", "dat", "die"]);
const woorden = (s: string) => s.toLowerCase().split(/[\s–—,.;:()/!?]+/).filter((w) => w.length > 1 && !STOP.has(w));
const REGELS: [RegExp, RegistratieType][] = [
  [/raakvlak|aansluit|interface|kabel|leiding|kruis/i, "raakvlak"],
  [/afwijk|norm\b|normen|\beis\b|eisen|richtlijn/i, "afwijking"],
  [/wijzig|scope|opdrachtgever wil|extra\b|meerwerk/i, "wijziging"],
  [/keuze|kiezen|variant|alternatie/i, "ontwerpkeuze"],
];

/** Voorstel op trefwoorden bij het beoordelen van een melding (geen AI in de lichte versie). */
export function voorstel(p: Project, meldingId: string) {
  const m = p.meldingen.find((x) => x.id === meldingId);
  if (!m) throw new Fout("Melding bestaat niet");
  const tekst = `${m.titel} ${m.omschrijving}`;
  const w = new Set(woorden(tekst));
  let objecten = m.objecten;
  if (!objecten.length) {
    const scores = actieveObjecten(p).map((o) => ({ o, s: new Set(woorden(`${o.naam} ${o.locatie ?? ""}`).filter((x) => w.has(x))).size }));
    const max = Math.max(0, ...scores.map((x) => x.s));
    objecten = max >= 2 ? scores.filter((x) => x.s === max).map((x) => x.o.code) : [];
  }
  const titelWoorden = new Set(woorden(m.titel));
  const dubbel = p.registraties
    .filter((r) => !["vervallen", "vervangen"].includes(r.status) && new Set(woorden(r.titel).filter((x) => titelWoorden.has(x))).size >= 2)
    .map((r) => r.nummer);
  return { type: REGELS.find(([re]) => re.test(tekst))?.[1] ?? ("issue" as RegistratieType), objecten, dubbel };
}

// ---------- Registraties ----------

export const haal = (p: Project, id: string) => {
  const r = p.registraties.find((x) => x.id === id);
  if (!r) throw new Fout("Registratie bestaat niet");
  return r;
};
export const opNummer = (p: Project, nummer: string) => p.registraties.find((x) => x.nummer === nummer);

export const BEGIN: Record<RegistratieType, string> = { issue: "open", afwijking: "concept", wijziging: "concept", ontwerpkeuze: "concept", raakvlak: "concept" };

/** De statussen die de workflow per type kent (zoals src/lib/soorten.ts van de volledige app); de eerste is de beginstatus. */
const GOEDKEURING = ["concept", "ter_goedkeuring", "goedgekeurd", "afgewezen", "verwerkt", "vervangen"];
export const STATUSSEN: Record<RegistratieType, string[]> = {
  issue: ["open", "in_behandeling", "opgelost", "vervallen"],
  afwijking: GOEDKEURING,
  wijziging: GOEDKEURING,
  ontwerpkeuze: GOEDKEURING,
  raakvlak: ["concept", "afgestemd", "verwerkt", "vastgesteld", "vervangen"],
};

export function maakRegistratie(
  p: Project,
  wie: string,
  invoer: { type: RegistratieType; titel: string; omschrijving?: string; objecten?: string[]; koppelingen?: Koppeling[]; details?: Record<string, unknown>; fase?: string },
): Registratie {
  lid(p, wie);
  if (!invoer.titel?.trim()) throw new Fout("Titel is verplicht");
  const objecten = [...new Set(invoer.objecten ?? [])];
  controleerObjecten(p, objecten);
  if (invoer.type === "raakvlak") {
    if (objecten.length < 2) throw new Fout("Kies minstens twee objecten");
    if (new Set(objecten.map((c) => object(p, c)!.niveau)).size > 1) throw new Fout("Raakvlak alleen tussen objecten op hetzelfde niveau");
  }
  const r: Registratie = {
    id: nieuwId(),
    type: invoer.type,
    nummer: volgendNummer(p, invoer.type),
    titel: invoer.titel.trim(),
    omschrijving: invoer.omschrijving ?? "",
    fase: invoer.fase ?? p.actieveFase,
    status: BEGIN[invoer.type],
    eigenaar: invoer.type === "raakvlak" || !objecten.length ? null : effectieveEigenaar(p, objecten[0]),
    door: wie,
    op: nu(),
    details: valideerDetails(invoer.type, invoer.details ?? {}),
    koppelingen: invoer.koppelingen ?? objecten.map((object) => ({ soort: "exemplaar" as const, object })),
    kanten:
      invoer.type === "raakvlak"
        ? objecten.map((object) => ({ object, verantwoordelijke: effectieveEigenaar(p, object), afgestemdOp: null, bron: null, verwerktOp: null }))
        : [],
    relaties: [],
    bronnen: [],
    voortgang: [],
    goedgekeurd: null,
    verwerkt: null,
    afwijsToelichting: null,
    vervangenDoor: null,
    historie: [],
  };
  log(r, wie, "aangemaakt");
  p.registraties.push(r);
  return r;
}

/** Ontwerpleider, ontwerpmanager en coördinator starten direct vanuit een overzicht; teamleden melden via de inbox. */
export function maakDirect(p: Project, wie: string, invoer: { type: RegistratieType; titel: string; objecten: string[] }) {
  if (!magBeoordelen(p, wie)) throw new Fout("Alleen ontwerpleider, ontwerpmanager of ontwerpcoördinator maakt direct een registratie");
  const r = maakRegistratie(p, wie, invoer);
  return { id: r.id, nummer: r.nummer };
}

/** Of de inhoud nog ingevuld mag worden (ronde 1, punt 4). */
export function bewerkbaar(r: Registratie) {
  if (r.type === "issue") return r.status === "open";
  if (r.type === "raakvlak") return r.status === "concept" && !r.kanten.some((k) => k.afgestemdOp);
  return ["concept", "afgewezen"].includes(r.status);
}
const CORRECTIE = ["goedgekeurd", "verwerkt", "afgestemd", "vastgesteld", "in_behandeling", "opgelost", "vervallen"];
export const magCorrigeren = (p: Project, wie: string, r: Registratie) =>
  isOntwerpleider(p, wie) && !bewerkbaar(r) && (CORRECTIE.includes(r.status) || (r.type === "raakvlak" && r.status === "concept"));

export function werkBij(
  p: Project,
  wie: string,
  id: string,
  patch: { titel?: string; omschrijving?: string; details?: Record<string, unknown>; koppelingen?: Koppeling[]; eigenaar?: string | null },
  opties: { correctie?: boolean } = {},
) {
  lid(p, wie);
  const r = haal(p, id);
  if (opties.correctie) {
    if (!isOntwerpleider(p, wie)) throw new Fout("Alleen de ontwerpleider of ontwerpmanager mag een tekstcorrectie doen");
    if (!magCorrigeren(p, wie, r)) throw new Fout("Tekstcorrectie alleen op een vastgelegde registratie");
    if (patch.koppelingen) throw new Fout("Koppelingen wijzig je niet met een tekstcorrectie");
  } else if (!bewerkbaar(r)) {
    if (r.status === "ter_goedkeuring") throw new Fout("Registratie staat ter goedkeuring; laat hem eerst afwijzen om te wijzigen");
    if (r.type === "issue" && r.status === "in_behandeling") throw new Fout("Issue is in behandeling; leg nieuwe informatie vast als voortgang");
    if (r.type === "issue") throw new Fout("Issue is afgerond");
    if (r.type === "raakvlak" && r.status === "concept") throw new Fout("Afstemming is begonnen; de afspraak ligt vast");
    throw new Fout("Registratie is bevroren");
  }
  if (patch.koppelingen) {
    for (const k of patch.koppelingen) {
      if (k.soort === "exemplaar") controleerObjecten(p, [k.object]);
      else if (k.bereik) controleerObjecten(p, [k.bereik]);
    }
    // Te herkoppelen koppelingen blijven staan tot ze via de import zijn verplaatst.
    const nieuw = patch.koppelingen.map(({ teHerkoppelen: _t, ...k }) => k as Koppeling);
    r.koppelingen = [...r.koppelingen.filter((k) => k.teHerkoppelen), ...nieuw];
  }
  if (patch.details) r.details = valideerDetails(r.type, { ...r.details, ...patch.details });
  if (patch.titel !== undefined) {
    if (!patch.titel.trim()) throw new Fout("Titel is verplicht");
    r.titel = patch.titel.trim();
  }
  if (patch.omschrijving !== undefined) r.omschrijving = patch.omschrijving;
  if (patch.eigenaar !== undefined) r.eigenaar = patch.eigenaar;
  log(r, wie, opties.correctie ? "tekstcorrectie" : "bijgewerkt");
}

/** Objecten die een registratie raakt: exemplaren en alle actieve objecten van een gekoppeld type binnen het bereik. */
export function geraakteObjecten(p: Project, r: Registratie): Set<string> {
  const uit = new Set<string>();
  for (const k of r.koppelingen) {
    if (k.teHerkoppelen) continue;
    if (k.soort === "exemplaar") uit.add(k.object);
    else {
      const binnen = k.bereik ? new Set([k.bereik, ...nakomelingen(p, k.bereik)]) : null;
      for (const o of actieveObjecten(p))
        if (o.objecttype === k.objecttype && (!k.toepassing || o.toepassing === k.toepassing) && (!binnen || binnen.has(o.code))) uit.add(o.code);
    }
  }
  return uit;
}

export function registratiesVoorObject(p: Project, code: string, opties: { onderliggend: boolean; fase?: string | null }) {
  const doel = new Set([code, ...(opties.onderliggend ? nakomelingen(p, code) : [])]);
  return p.registraties
    .filter((r) => !opties.fase || r.fase === opties.fase)
    .flatMap((r) => {
      const exemplaar = r.koppelingen.some((k) => !k.teHerkoppelen && k.soort === "exemplaar" && doel.has(k.object));
      const viaType = [...geraakteObjecten(p, { ...r, koppelingen: r.koppelingen.filter((k) => k.soort === "type") })].some((c) => doel.has(c));
      return exemplaar || viaType ? [{ ...r, viaType: !exemplaar }] : [];
    })
    .sort((a, b) => a.nummer.localeCompare(b.nummer));
}

/** Aantal registraties per object, inclusief alles eronder. */
export function telling(p: Project): Map<string, number> {
  const t = new Map<string, number>();
  for (const r of p.registraties) {
    const geraakt = new Set<string>();
    for (const c of geraakteObjecten(p, r)) {
      geraakt.add(c);
      voorouders(p, c).forEach((v) => geraakt.add(v));
    }
    for (const c of geraakt) t.set(c, (t.get(c) ?? 0) + 1);
  }
  return t;
}

export function objectenTekst(r: Registratie) {
  return r.koppelingen
    .map((k) => (k.soort === "exemplaar" ? k.object : `alle ${k.toepassing ?? k.objecttype}${k.bereik ? ` in ${k.bereik}` : ""}`) + (k.teHerkoppelen ? " (te herkoppelen)" : ""))
    .join(", ");
}

// ---------- Statusmenu en workflow ----------

export type OvergangActie =
  | "aanbieden"
  | "goedkeuren"
  | "afwijzen"
  | "verwerkt"
  | "vervangen"
  | "in_behandeling"
  | "opgelost"
  | "vervallen"
  | "heropenen"
  | "vaststellen"
  | "terugsturen";
export type Overgang = { actie: OvergangActie; label: string; vraagt?: "toelichting" | "reden" | "oplossing" | "opmerking_kanten" };
const LABEL: Record<OvergangActie, string> = {
  aanbieden: "Ter goedkeuring aanbieden",
  goedkeuren: "Goedkeuren",
  afwijzen: "Afwijzen",
  verwerkt: "Verwerkt (doorgevoerd in het ontwerp)",
  vervangen: "Vervangen door een nieuwe registratie",
  in_behandeling: "In behandeling",
  opgelost: "Opgelost",
  vervallen: "Vervallen",
  heropenen: "Terug naar open",
  vaststellen: "Vastgesteld (eindoordeel akkoord)",
  terugsturen: "Terug naar afgestemd (eindoordeel niet akkoord)",
};
const VRAAGT: Partial<Record<OvergangActie, Overgang["vraagt"]>> = { afwijzen: "toelichting", opgelost: "oplossing", vervallen: "reden", terugsturen: "opmerking_kanten" };

const lopendeVervanging = (p: Project, id: string) => p.registraties.some((r) => r.relaties.some((x) => x.soort === "vervangt" && x.naar === id));

export function mogelijkeOvergangen(p: Project, wie: string, id: string): Overgang[] {
  if (!rolVan(p, wie)) return [];
  const r = haal(p, id);
  const a: OvergangActie[] = [];
  if (r.type === "issue") {
    if (r.status === "open") a.push("in_behandeling", "opgelost", "vervallen");
    if (r.status === "in_behandeling") a.push("opgelost", "vervallen", "heropenen");
  } else if (r.type === "raakvlak") {
    if (r.status === "verwerkt" && isOntwerpleider(p, wie)) a.push("vaststellen", "terugsturen");
    if (r.status === "vastgesteld" && !lopendeVervanging(p, id)) a.push("vervangen");
  } else {
    const betrokken = r.door === wie || r.eigenaar === wie || magBeoordelen(p, wie);
    if (["concept", "afgewezen"].includes(r.status) && betrokken) a.push("aanbieden");
    if (r.status === "ter_goedkeuring" && magGoedkeuren(p, wie, r).ok) a.push("goedkeuren", "afwijzen");
    if (r.status === "goedgekeurd") a.push("verwerkt");
    if (["goedgekeurd", "verwerkt"].includes(r.status) && !lopendeVervanging(p, id)) a.push("vervangen");
  }
  return a.map((actie) => ({ actie, label: LABEL[actie], ...(VRAAGT[actie] ? { vraagt: VRAAGT[actie] } : {}) }));
}

function rondVervangingAf(p: Project, wie: string, r: Registratie) {
  for (const rel of r.relaties.filter((x) => x.soort === "vervangt")) {
    const oud = haal(p, rel.naar);
    if (oud.status === "vervangen") continue;
    oud.status = "vervangen";
    oud.vervangenDoor = r.id;
    log(oud, wie, "vervangen", r.nummer);
  }
}

export type OvergangInvoer = { toelichting?: string; reden?: string; oplossing?: string; opmerking?: string; kanten?: number[] };

export function voerOvergangUit(p: Project, wie: string, id: string, actie: OvergangActie, invoer: OvergangInvoer = {}): { nieuwNummer?: string } {
  const r = haal(p, id);
  if (actie === "aanbieden" && ["concept", "afgewezen"].includes(r.status)) {
    const ontbreekt = ontbrekendeVelden(r.type, r.details);
    if (ontbreekt.length) throw new Fout(`Ontbrekende velden: ${ontbreekt.map((v) => VELD_LABEL[v] ?? v).join(", ")}`);
  }
  if (!mogelijkeOvergangen(p, wie, id).some((o) => o.actie === actie)) throw new Fout("Deze statuswijziging is nu niet mogelijk");
  const zet = (status: string, gebeurtenis: string, info?: string) => {
    r.status = status;
    log(r, wie, gebeurtenis, info);
  };
  switch (actie) {
    case "aanbieden":
      r.afwijsToelichting = null;
      zet("ter_goedkeuring", "aangeboden");
      break;
    case "goedkeuren": {
      const ontbreekt = ontbrekendeVelden(r.type, r.details);
      if (ontbreekt.length) throw new Fout(`Ontbrekende velden: ${ontbreekt.map((v) => VELD_LABEL[v] ?? v).join(", ")}`);
      r.goedgekeurd = { door: wie, op: nu(), onderDelegatie: !isOntwerpleider(p, wie) };
      zet("goedgekeurd", "goedgekeurd");
      rondVervangingAf(p, wie, r);
      break;
    }
    case "afwijzen":
      if (!invoer.toelichting?.trim()) throw new Fout("Toelichting is verplicht");
      r.afwijsToelichting = invoer.toelichting.trim();
      zet("afgewezen", "afgewezen", r.afwijsToelichting);
      break;
    case "verwerkt":
      r.verwerkt = { door: wie, op: nu() };
      zet("verwerkt", "verwerkt");
      break;
    case "in_behandeling":
      zet("in_behandeling", "in behandeling");
      break;
    case "heropenen":
      zet("open", "heropend");
      break;
    case "opgelost": {
      if (!invoer.oplossing) throw new Fout("Kies de registratie die het issue oplost");
      const opl = haal(p, invoer.oplossing);
      if (opl.id === r.id) throw new Fout("Kies een andere registratie");
      r.relaties.push({ soort: "lost_op", naar: opl.id });
      zet("opgelost", "opgelost", opl.nummer);
      break;
    }
    case "vervallen":
      if (!invoer.reden?.trim()) throw new Fout("Reden is verplicht");
      zet("vervallen", "vervallen", invoer.reden.trim());
      break;
    case "vaststellen":
      r.goedgekeurd = { door: wie, op: nu(), onderDelegatie: false };
      zet("vastgesteld", "eindoordeel akkoord");
      rondVervangingAf(p, wie, r);
      break;
    case "terugsturen": {
      if (!invoer.opmerking?.trim()) throw new Fout("Opmerking is verplicht bij niet akkoord");
      const terug = (invoer.kanten ?? []).filter((i) => r.kanten[i]);
      if (!terug.length) throw new Fout("Kies de kant(en) die nog actie hebben");
      for (const i of terug) r.kanten[i].verwerktOp = null;
      zet("afgestemd", "eindoordeel niet akkoord", invoer.opmerking.trim());
      break;
    }
    case "vervangen":
      return { nieuwNummer: vervang(p, wie, r).nummer };
  }
  return {};
}

function vervang(p: Project, wie: string, oud: Registratie): Registratie {
  const { instemming: _i, ...details } = oud.details;
  const nieuw = maakRegistratie(p, wie, {
    type: oud.type,
    titel: oud.titel,
    omschrijving: oud.omschrijving,
    objecten: oud.type === "raakvlak" ? oud.kanten.map((k) => k.object) : [],
    koppelingen: oud.type === "raakvlak" ? undefined : oud.koppelingen.filter((k) => !k.teHerkoppelen).map((k) => ({ ...k })),
    details,
  });
  nieuw.eigenaar = oud.eigenaar;
  nieuw.relaties.push({ soort: "vervangt", naar: oud.id });
  log(oud, wie, "vervanging gestart", nieuw.nummer);
  return nieuw;
}

export function vervangenInFase(p: Project, fase: string) {
  return p.registraties
    .filter((r) => r.fase === fase)
    .flatMap((r) => r.relaties.filter((x) => x.soort === "vervangt").map((x) => ({ oud: x.naar, nieuw: r.id })))
    .filter((x) => haal(p, x.oud).fase !== fase);
}

export function zetInstemming(p: Project, wie: string, id: string, instemming: { nodig: boolean; status?: string; datum?: string; referentie?: string }) {
  lid(p, wie);
  const r = haal(p, id);
  if (!["afwijking", "wijziging", "ontwerpkeuze"].includes(r.type)) throw new Fout("Instemming geldt alleen voor afwijking, wijziging of ontwerpkeuze");
  if (r.status === "vervangen") throw new Fout("Registratie is vervangen");
  r.details = valideerDetails(r.type, { ...r.details, instemming });
  log(r, wie, "instemming", instemming.nodig ? instemming.status ?? "nog aan te vragen" : "niet nodig");
}

export function voegVoortgangToe(p: Project, wie: string, id: string, tekst: string) {
  if (!tekst?.trim()) throw new Fout("Tekst is verplicht");
  lid(p, wie);
  const r = haal(p, id);
  if (r.type !== "issue") throw new Fout("Voortgang geldt alleen voor issues");
  if (!["open", "in_behandeling"].includes(r.status)) throw new Fout("Issue is afgerond");
  r.voortgang.unshift({ tekst: tekst.trim(), door: wie, op: nu() });
  log(r, wie, "voortgang");
}

export function kantAfgestemd(p: Project, wie: string, id: string, index: number, bron?: string) {
  const r = haal(p, id);
  const kant = r.kanten[index];
  if (!kant) throw new Fout("Kant bestaat niet");
  if (kant.verantwoordelijke !== wie && !isOntwerpleider(p, wie)) throw new Fout("Alleen de verantwoordelijke van deze kant, de ontwerpleider of de ontwerpmanager");
  if (r.status !== "concept") throw new Fout("Afstemmen kan alleen bij een concept-afspraak");
  if (object(p, kant.object)?.extern && !bron?.trim()) throw new Fout("Leg de bron van het akkoord van de externe partij vast");
  kant.afgestemdOp = nu();
  kant.bron = bron?.trim() || null;
  log(r, wie, "kant afgestemd", kant.object);
  if (r.kanten.every((k) => k.afgestemdOp)) {
    r.status = "afgestemd";
    log(r, wie, "afgestemd");
  }
}

export function kantVerwerkt(p: Project, wie: string, id: string, index: number) {
  const r = haal(p, id);
  const kant = r.kanten[index];
  if (!kant) throw new Fout("Kant bestaat niet");
  if (kant.verantwoordelijke !== wie && !isOntwerpleider(p, wie)) throw new Fout("Alleen de verantwoordelijke van deze kant, de ontwerpleider of de ontwerpmanager");
  if (r.status !== "afgestemd") throw new Fout("Eerst afstemmen, dan verwerken");
  kant.verwerktOp = nu();
  log(r, wie, "kant verwerkt", kant.object);
  if (r.kanten.every((k) => k.verwerktOp)) {
    r.status = "verwerkt";
    log(r, wie, "verwerkt");
  }
}

// ---------- Fasen ----------

export function openIssuesActieveFase(p: Project) {
  return p.registraties.filter((r) => r.type === "issue" && r.fase === p.actieveFase && ["open", "in_behandeling"].includes(r.status));
}

export function startFase(p: Project, wie: string, fase: string, besluiten: { registratie: string; actie: "meenemen" | "vervallen"; reden?: string }[]) {
  alleenOL(p, wie, "start een nieuwe fase");
  if (p.fasen.indexOf(fase) <= p.fasen.indexOf(p.actieveFase)) throw new Fout("Kies een latere fase");
  const open = openIssuesActieveFase(p);
  for (const i of open) {
    const b = besluiten.find((x) => x.registratie === i.id);
    if (!b) throw new Fout(`Besluit ontbreekt voor ${i.nummer}`);
    if (b.actie === "vervallen" && !b.reden?.trim()) throw new Fout(`Reden is verplicht bij ${i.nummer}`);
  }
  for (const i of open) {
    const b = besluiten.find((x) => x.registratie === i.id)!;
    if (b.actie === "vervallen") {
      i.status = "vervallen";
      log(i, wie, "vervallen", b.reden);
    } else {
      log(i, wie, "fase meegenomen", `${i.fase} → ${fase}`);
      i.fase = fase;
    }
  }
  p.actieveFase = fase;
  p.logboek.push({ op: nu(), door: wie, actie: "fase gestart", info: fase });
}

// ---------- Documenten en rapport ----------

export function importeerDocumenten(p: Project, wie: string, regels: DocumentRegel[]) {
  alleenOL(p, wie, "mag importeren");
  const fouten: string[] = [];
  for (const r of regels) {
    if (!p.fasen.includes(r.fase)) fouten.push(`${r.nummer}: onbekende fase "${r.fase}"`);
    for (const c of r.objecten) if (!object(p, c)?.actief) fouten.push(`${r.nummer}: onbekend object "${c}"`);
  }
  if (fouten.length) throw new Fout(fouten.join("; "));
  let nieuw = 0;
  let bijgewerkt = 0;
  for (const r of regels) {
    const d = p.documenten.find((x) => x.nummer === r.nummer);
    const velden = { titel: r.titel, discipline: r.discipline, revisie: r.revisie, status: r.status, fase: r.fase, objecten: [...new Set(r.objecten)] };
    if (d) {
      Object.assign(d, velden);
      bijgewerkt++;
    } else {
      p.documenten.push({ nummer: r.nummer, ...velden });
      nieuw++;
    }
  }
  p.logboek.push({ op: nu(), door: wie, actie: "documentenlijst", info: `${nieuw} nieuw, ${bijgewerkt} bijgewerkt` });
  return { nieuw, bijgewerkt };
}

const haalDocument = (p: Project, nummer: string) => {
  const d = p.documenten.find((x) => x.nummer === nummer);
  if (!d) throw new Fout("Document bestaat niet");
  return d;
};

export function zetDocumentObjecten(p: Project, wie: string, nummer: string, objecten: string[]) {
  alleenOL(p, wie, "past de objecten van een document aan");
  controleerObjecten(p, objecten);
  haalDocument(p, nummer).objecten = [...new Set(objecten)];
}

const OPNEMEN: Record<RegistratieType, string[]> = {
  afwijking: ["goedgekeurd", "verwerkt"],
  wijziging: ["goedgekeurd", "verwerkt"],
  ontwerpkeuze: ["goedgekeurd", "verwerkt"],
  raakvlak: ["afgestemd", "verwerkt", "vastgesteld"],
  issue: ["open", "in_behandeling", "opgelost"],
};
export const RAPPORT_VOLGORDE: RegistratieType[] = ["afwijking", "wijziging", "ontwerpkeuze", "raakvlak", "issue"];

export function rapportInhoud(p: Project, nummer: string) {
  const d = haalDocument(p, nummer);
  const doel = new Set(d.objecten.flatMap((c) => [c, ...nakomelingen(p, c)]));
  const uitgesloten = new Map(p.uitsluitingen.filter((u) => u.document === nummer).map((u) => [u.registratie, u.reden]));
  const perType = Object.fromEntries(RAPPORT_VOLGORDE.map((t) => [t, [] as Registratie[]])) as Record<RegistratieType, Registratie[]>;
  const uit: { registratie: Registratie; reden: string }[] = [];
  for (const r of [...p.registraties].sort((a, b) => a.nummer.localeCompare(b.nummer))) {
    if (r.fase !== d.fase || !OPNEMEN[r.type].includes(r.status)) continue;
    if (![...geraakteObjecten(p, r)].some((c) => doel.has(c))) continue;
    if (uitgesloten.has(r.id)) uit.push({ registratie: r, reden: uitgesloten.get(r.id)! });
    else perType[r.type].push(r);
  }
  const opgenomen = new Set(RAPPORT_VOLGORDE.flatMap((t) => perType[t].map((r) => r.id)));
  const vervangen = vervangenInFase(p, d.fase)
    .filter((v) => opgenomen.has(v.nieuw))
    .map((v) => ({ oud: haal(p, v.oud), nieuw: haal(p, v.nieuw) }));
  return { perType, vervangen, uitgesloten: uit };
}

const tekst = (v: unknown) => (v === undefined || v === null ? "" : String(v));
function instemmingTekst(r: Registratie) {
  const i = r.details.instemming as { nodig?: boolean; status?: string; referentie?: string } | undefined;
  if (!i?.nodig) return "Niet nodig";
  return [i.status ?? "nog aan te vragen", i.referentie].filter(Boolean).join(" — ");
}

export function rapportKolommen(p: Project): Record<RegistratieType, { kop: string; waarde: (r: Registratie) => string }[]> {
  const d = (r: Registratie, k: string) => tekst(r.details[k]);
  const basis = [
    { kop: "Nr.", waarde: (r: Registratie) => r.nummer },
    { kop: "Titel", waarde: (r: Registratie) => r.titel },
    { kop: "Object(en)", waarde: objectenTekst },
    { kop: "Status", waarde: (r: Registratie) => STATUS_LABEL[r.status] ?? r.status },
  ];
  return {
    afwijking: [
      ...basis,
      { kop: "Afwijking van", waarde: (r) => [r.details.afwijkingVan, r.details.artikel].filter(Boolean).join(", ") },
      { kop: "Eis", waarde: (r) => d(r, "eis") },
      { kop: "Voorgesteld", waarde: (r) => d(r, "voorgesteld") },
      { kop: "Motivatie", waarde: (r) => d(r, "motivatie") },
      { kop: "Maatregelen", waarde: (r) => d(r, "maatregelen") },
      { kop: "Instemming OG", waarde: instemmingTekst },
    ],
    wijziging: [
      ...basis,
      { kop: "Aanleiding", waarde: (r) => d(r, "aanleiding") },
      { kop: "Oud", waarde: (r) => d(r, "situatieOud") },
      { kop: "Nieuw", waarde: (r) => d(r, "situatieNieuw") },
      { kop: "Instemming OG", waarde: instemmingTekst },
    ],
    ontwerpkeuze: [
      ...basis,
      { kop: "Vraagstuk", waarde: (r) => d(r, "vraagstuk") },
      { kop: "Gekozen", waarde: (r) => d(r, "gekozen") },
      { kop: "Motivatie", waarde: (r) => d(r, "motivatie") },
      { kop: "Alternatieven", waarde: (r) => ((r.details.alternatieven as { naam: string }[]) ?? []).map((a) => a.naam).join("; ") },
    ],
    raakvlak: [
      ...basis,
      { kop: "Soort", waarde: (r) => d(r, "soort") },
      { kop: "Afspraak", waarde: (r) => d(r, "afspraak") },
      { kop: "Kanten", waarde: (r) => r.kanten.map((k) => k.object).join(" ↔ ") },
    ],
    issue: [
      ...basis,
      { kop: "Prioriteit", waarde: (r) => d(r, "prioriteit") },
      { kop: "Gevolg", waarde: (r) => d(r, "gevolg") },
      { kop: "Laatste voortgang", waarde: (r) => (r.voortgang[0] ? `${new Date(r.voortgang[0].op).toLocaleDateString("nl-NL")}: ${r.voortgang[0].tekst}` : "") },
      {
        kop: "Opgelost door",
        waarde: (r) =>
          r.relaties
            .filter((x) => x.soort === "lost_op")
            .map((x) => p.registraties.find((y) => y.id === x.naar)?.nummer ?? "")
            .join(", "),
      },
    ],
  };
}

export function rapportRijen(p: Project, inhoud: ReturnType<typeof rapportInhoud>) {
  const kol = rapportKolommen(p);
  return Object.fromEntries(
    RAPPORT_VOLGORDE.map((t) => [t, inhoud.perType[t].map((r) => Object.fromEntries(kol[t].map((k) => [k.kop, k.waarde(r)])))]),
  ) as Record<RegistratieType, Record<string, string>[]>;
}

function snapshotRegels(p: Project, nummer: string) {
  const inhoud = rapportInhoud(p, nummer);
  const rijen = rapportRijen(p, inhoud);
  return RAPPORT_VOLGORDE.flatMap((t) =>
    inhoud.perType[t].map((r, i) => ({ id: r.id, nummer: r.nummer, status: r.status, hash: tekstHash(JSON.stringify(rijen[t][i])) })),
  );
}

export function legRevisieVast(p: Project, wie: string, nummer: string, revisie: string) {
  lid(p, wie);
  if (!revisie?.trim()) throw new Fout("Revisie is verplicht");
  const d = haalDocument(p, nummer);
  if (p.snapshots.some((s) => s.document === nummer && s.revisie === revisie.trim())) throw new Fout(`Revisie ${revisie.trim()} is al vastgelegd`);
  p.snapshots.push({ document: nummer, revisie: revisie.trim(), op: nu(), door: wie, inhoud: snapshotRegels(p, nummer) });
  d.revisie = revisie.trim();
}

export function verschilMetVorige(p: Project, nummer: string) {
  const vorige = [...p.snapshots].reverse().find((s) => s.document === nummer);
  const huidig = snapshotRegels(p, nummer);
  const oud = new Map((vorige?.inhoud ?? []).map((r) => [r.id, r]));
  const ids = new Set(huidig.map((r) => r.id));
  return {
    vorige: vorige?.revisie ?? null,
    nieuw: huidig.filter((r) => !oud.has(r.id)).map((r) => r.nummer),
    gewijzigd: huidig.filter((r) => oud.has(r.id) && oud.get(r.id)!.hash !== r.hash).map((r) => r.nummer),
    vervallen: [...oud.values()].filter((r) => !ids.has(r.id)).map((r) => r.nummer),
  };
}

export const opgenomenIn = (p: Project, id: string) =>
  p.snapshots.filter((s) => s.inhoud.some((i) => i.id === id)).map((s) => `${s.document} rev. ${s.revisie}`);

export function sluitUit(p: Project, wie: string, nummer: string, registratieId: string, reden: string) {
  lid(p, wie);
  if (!reden?.trim()) throw new Fout("Reden is verplicht");
  haalDocument(p, nummer);
  haal(p, registratieId);
  p.uitsluitingen = p.uitsluitingen.filter((u) => !(u.document === nummer && u.registratie === registratieId));
  p.uitsluitingen.push({ document: nummer, registratie: registratieId, reden: reden.trim(), door: wie, op: nu() });
}

export function neemOp(p: Project, wie: string, nummer: string, registratieId: string) {
  lid(p, wie);
  p.uitsluitingen = p.uitsluitingen.filter((u) => !(u.document === nummer && u.registratie === registratieId));
}

// ---------- Mijn werk en signalen ----------

const AFGEROND = ["opgelost", "vervallen", "vervangen", "vastgesteld", "verwerkt"];

type Akkoord = { registratie: Registratie; index: number; stap: "afstemmen" | "verwerken" };

export function mijnWerk(p: Project, wie: string) {
  const regs = [...p.registraties].sort((a, b) => a.nummer.localeCompare(b.nummer));
  const ol = isOntwerpleider(p, wie);
  return {
    goedkeuren: regs.filter((r) => r.status === "ter_goedkeuring" && magGoedkeuren(p, wie, r).ok),
    eindoordeel: ol ? regs.filter((r) => r.type === "raakvlak" && r.status === "verwerkt") : [],
    akkoord: regs.flatMap((r) =>
      r.kanten.flatMap((k, index): Akkoord[] =>
        k.verantwoordelijke !== wie
          ? []
          : r.status === "concept" && !k.afgestemdOp
            ? [{ registratie: r, index, stap: "afstemmen" as const }]
            : r.status === "afgestemd" && !k.verwerktOp
              ? [{ registratie: r, index, stap: "verwerken" as const }]
              : [],
      ),
    ),
    eigenaar: regs.filter((r) => r.eigenaar === wie && !AFGEROND.includes(r.status)),
    nietVerwerkt: regs.filter((r) => r.status === "goedgekeurd" && (ol || r.eigenaar === wie || r.door === wie)),
    meldingen: magBeoordelen(p, wie) ? p.meldingen.filter((m) => m.status === "nieuw") : [],
  };
}

export function signalen(p: Project) {
  const uit: { soort: string; tekst: string; tab: string }[] = [];
  const meer = (n: number, een: string, veel: string) => `${n} ${n === 1 ? een : veel}`;
  const oud = p.meldingen.filter((m) => m.status === "nieuw" && werkdagenTussen(new Date(m.op), new Date()) > p.inboxDrempel);
  if (oud.length) uit.push({ soort: "inbox_te_lang", tekst: `${meer(oud.length, "melding staat", "meldingen staan")} langer dan ${p.inboxDrempel} werkdagen in de inbox`, tab: "inbox" });
  const nv = p.registraties.filter((r) => r.status === "goedgekeurd");
  if (nv.length) uit.push({ soort: "goedgekeurd_niet_verwerkt", tekst: `${meer(nv.length, "registratie is", "registraties zijn")} goedgekeurd maar nog niet verwerkt`, tab: "project" });
  const inst = p.registraties.filter((r) => {
    const i = r.details.instemming as { nodig?: boolean; status?: string } | undefined;
    return i?.nodig && i.status !== "verleend" && i.status !== "geweigerd" && r.status !== "vervangen";
  });
  if (inst.length) uit.push({ soort: "instemming_open", tekst: `${meer(inst.length, "registratie wacht", "registraties wachten")} op instemming van de opdrachtgever`, tab: "afwijking" });
  const her = teHerkoppelen(p);
  if (her.length) uit.push({ soort: "te_herkoppelen", tekst: `${meer(her.length, "koppeling moet", "koppelingen moeten")} opnieuw worden gekoppeld`, tab: "objecten" });
  const eind = p.registraties.filter((r) => r.type === "raakvlak" && r.status === "verwerkt");
  if (eind.length) uit.push({ soort: "eindoordeel_nodig", tekst: `${meer(eind.length, "raakvlakafspraak wacht", "raakvlakafspraken wachten")} op het eindoordeel`, tab: "raakvlak" });
  return uit;
}

export function wijzigProjectgegevens(p: Project, wie: string, g: { naam?: string; nummer?: string; opdrachtgever?: string; inboxDrempel?: number }) {
  alleenOL(p, wie, "wijzigt de projectgegevens");
  if (g.naam !== undefined) {
    if (!g.naam.trim()) throw new Fout("Projectnaam is verplicht");
    p.meta.naam = g.naam.trim();
  }
  if (g.nummer !== undefined) p.meta.nummer = g.nummer.trim();
  if (g.opdrachtgever !== undefined) p.meta.opdrachtgever = g.opdrachtgever.trim();
  if (g.inboxDrempel !== undefined) {
    if (!Number.isInteger(g.inboxDrempel) || g.inboxDrempel < 1) throw new Fout("Termijn moet een heel aantal werkdagen zijn");
    p.inboxDrempel = g.inboxDrempel;
  }
}
