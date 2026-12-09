/**
 * Portaalmodus van de lichte versie (zonder DOM): laden uit het Projectportaal, een nieuw project uit de
 * projectstructuur, objecten bijwerken, registraties eenmalig uit de logboek-samenvatting, de samenvatting maken
 * en bewaren (appstaat + samenvatting). Het projectbestand staat als appstaat "logboek" in het portaal; het is
 * hetzelfde JSON als een .logboek.json.
 */
import { parseObjectCsv } from "@/domain/csv";
import { STATUS_LABEL, TYPE_LABEL } from "@/domain/labels";
import type { Portaal, Projectstructuur } from "@/portaal/portaalClient";
import * as m from "./model";

/** De pagina staat in het portaal op apps/logboek.html; terug naar het portaal is ../index.html. */
export const PORTAAL_OPTIES = { app: "logboek", basis: "../index.html" } as const;

export type LogboekRegistratie = { nummer: string; type: m.RegistratieType; titel: string; status: string; datum: string; objectIds: string[] };
/** Formaat "logboek" uit docs/samenvattingen.md van het portaal. */
export type LogboekSamenvatting = { app: "logboek"; bijgewerkt: string; registraties: LogboekRegistratie[] };
type Bron = { registraties?: unknown } | null | undefined;

const tekst = (v: unknown) => (v == null ? "" : String(v));
const STANDAARD_FASEN = ["SO", "VO", "DO", "UO"];
const OL_PORTAAL: m.Persoon = { id: "portaal-ontwerpleider", naam: "Ontwerpleider (portaal)", rol: "ontwerpleider" };
const nieuwId = () => (typeof globalThis.crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

/** Ruwe vorm van een logboek-samenvatting? (De regels worden bij het overnemen één voor één gecontroleerd.) */
export function alsSamenvatting(x: unknown): { app: "logboek"; registraties: unknown[] } | null {
  if (!x || typeof x !== "object") return null;
  const s = x as { app?: unknown; registraties?: unknown };
  return s.app === "logboek" && Array.isArray(s.registraties) ? (s as { app: "logboek"; registraties: unknown[] }) : null;
}

// ---------- Project en team ----------

const rolUitPortaal = (rol: unknown): m.Rol =>
  /ontwerpleider/i.test(tekst(rol)) ? "ontwerpleider" : /co[oö]rdinator/i.test(tekst(rol)) ? "ontwerpcoordinator" : "teamlid";

const BEVOEGDHEDEN: m.Bevoegdheid[] = ["", "ontwerpmanager", "ontwerpleider", "ontwerpcoordinator", "teamlid"];
/** Bevoegdheid uit Projectorganisatie (schema 2), of null zonder (geldige) bevoegdheid: dan geldt de vrije rol. */
const bevoegdheidUitPortaal = (v: unknown): m.Bevoegdheid | null => (typeof v === "string" && (BEVOEGDHEDEN as string[]).includes(v) ? (v as m.Bevoegdheid) : null);

const zetActief = (t: m.Persoon, actief: boolean) => {
  if (actief) delete t.actief;
  else t.actief = false;
};

/** De (eerste) ontwerpleider of ontwerpmanager, bij voorkeur actief: hij voert de objectsync en de overname uit. */
export const ontwerpleider = (p: m.Project) => (p.team.find((t) => m.isLeiding(t.rol) && t.actief !== false) ?? p.team.find((t) => m.isLeiding(t.rol))!).id;

/**
 * Het project bij het portaal houden: naam en nummer uit het portaal, ontbrekende fasen erbij en het team uit het
 * portaal (Projectorganisatie) als bron:
 * - bestaande leden worden bijgewerkt op portaal-id (naam, rol uit de bevoegdheid; zonder bevoegdheid uit de vrije
 *   rol), nieuwe leden komen erbij;
 * - leden die niet (meer) of niet actief in het portaal staan worden inactief, niet verwijderd (registraties verwijzen
 *   ernaar). Zonder team in het portaal blijft het lokale team zoals het is;
 * - delegaties blijven lokaal en vervallen bij wie geen ontwerpcoördinator meer is;
 * - de plaatshouder-ontwerpleider alleen als er geen actieve ontwerpleider of ontwerpmanager is.
 */
export function koppelPortaal(p: m.Project, s: Projectstructuur) {
  const naam = tekst(s.project?.naam).trim();
  if (naam) p.meta.naam = naam;
  const nummer = tekst(s.project?.nummer).trim();
  if (nummer) p.meta.nummer = nummer;
  const og = tekst(s.project?.opdrachtgever).trim();
  if (og && !p.meta.opdrachtgever) p.meta.opdrachtgever = og;
  for (const f of (s.fasen ?? []).map((x) => tekst(x).trim()).filter(Boolean)) if (!p.fasen.includes(f)) p.fasen.push(f);

  const portaalTeam = (Array.isArray(s.team) ? s.team : []).filter((t) => t && typeof t === "object");
  const portaalIds = new Set(portaalTeam.map((t) => tekst(t.id).trim()).filter(Boolean));
  const bijgewerkt = new Set<m.Persoon>();
  for (const t of portaalTeam) {
    const id = tekst(t.id).trim();
    const tNaam = tekst(t.naam).trim() || "Teamlid";
    const bevoegdheid = bevoegdheidUitPortaal(t.bevoegdheid);
    const rol: m.Rol = bevoegdheid === null ? rolUitPortaal(t.rol) : bevoegdheid || "teamlid";
    // Op portaal-id; een lokaal lid zonder portaal-id met dezelfde naam (van vóór de koppeling) telt als hetzelfde lid.
    const lid =
      (id ? p.team.find((x) => x.id === id) : undefined) ??
      p.team.find((x) => !bijgewerkt.has(x) && !portaalIds.has(x.id) && x.id !== OL_PORTAAL.id && x.naam === tNaam);
    const doel = lid ?? { id: id || nieuwId(), naam: tNaam, rol };
    if (!lid) p.team.push(doel);
    doel.naam = tNaam;
    doel.rol = rol;
    if (bevoegdheid === null) delete doel.bevoegdheid;
    else doel.bevoegdheid = bevoegdheid;
    zetActief(doel, t.actief !== false);
    bijgewerkt.add(doel);
  }
  // Het portaalteam is de bron: wie er niet (meer) in staat wordt inactief. Zonder portaalteam: niets wijzigen.
  if (portaalTeam.length) for (const t of p.team) if (!bijgewerkt.has(t) && t.id !== OL_PORTAAL.id) zetActief(t, false);
  p.delegaties = p.delegaties.filter((d) => m.rolVan(p, d) === "ontwerpcoordinator");

  const leiding = p.team.some((t) => t.id !== OL_PORTAAL.id && m.isLeiding(t.rol) && t.actief !== false);
  const ph = p.team.find((t) => t.id === OL_PORTAAL.id);
  if (leiding) {
    if (ph) zetActief(ph, false);
  } else if (ph) {
    ph.rol = "ontwerpleider";
    zetActief(ph, true);
  } else p.team.push({ ...OL_PORTAAL });
}

/** Nieuw project voor het portaal: nummer, naam en opdrachtgever, fasen (eerste actief) en team uit de structuur. */
export function projectUitStructuur(s: Projectstructuur): m.Project {
  const p = m.nieuwProject({ naam: tekst(s.project?.naam).trim() || "Project uit het portaal", nummer: tekst(s.project?.nummer).trim() }, "");
  const og = tekst(s.project?.opdrachtgever).trim();
  if (og) p.meta.opdrachtgever = og;
  p.team = [];
  const fasen = [...new Set((s.fasen ?? []).map((f) => tekst(f).trim()).filter(Boolean))];
  p.fasen = fasen.length ? fasen : [...STANDAARD_FASEN];
  p.actieveFase = p.fasen[0];
  koppelPortaal(p, s);
  return p;
}

// ---------- Objecten ----------

/**
 * Objecten uit het portaal (de OTL-csv van portaal.otlCsv()), gekoppeld op code, via dezelfde import als de
 * objectimport van de lichte versie. Zonder verschil gebeurt er niets (null). Registraties blijven altijd staan;
 * koppelingen aan verdwenen objecten komen bij "Te herkoppelen". Een csv met fouten wijzigt niets.
 */
export function synchroniseerObjecten(p: m.Project, otlCsv: string) {
  const { regels, fouten } = parseObjectCsv(otlCsv);
  if (fouten.length) throw new m.Fout(`Objecten uit het portaal zijn niet over te nemen: ${fouten.join("; ")}`);
  const diff = m.vergelijkObjecten(p, regels);
  const overig = regels.some((r) => {
    const o = m.object(p, r.code);
    return o && o.actief && (o.extern !== r.extern || (o.eigenaarOrganisatie ?? null) !== r.eigenaarOrganisatie);
  });
  if (!diff.nieuw.length && !diff.gewijzigd.length && !diff.verdwenen.length && !overig) return null;
  return m.importeerObjecten(p, ontwerpleider(p), p.actieveFase, "Projectportaal", regels);
}

// ---------- Registraties uit de samenvatting ----------

const TYPE_ALIAS: Record<string, m.RegistratieType> = {
  issues: "issue",
  afwijkingen: "afwijking",
  wijzigingen: "wijziging",
  ontwerpkeuzes: "ontwerpkeuze",
  raakvlakken: "raakvlak",
  raakvlakafspraak: "raakvlak",
  raakvlakafspraken: "raakvlak",
};
const STATUS_ALIAS: Partial<Record<m.RegistratieType, Record<string, string>>> = {
  issue: { afgesloten: "opgelost", gesloten: "opgelost", afgehandeld: "opgelost" },
};
const sleutel = (v: unknown) => tekst(v).trim().toLowerCase().replace(/[\s-]+/g, "_");

function typeVan(v: unknown): m.RegistratieType | null {
  const k = sleutel(v);
  if ((m.TYPEN as string[]).includes(k)) return k as m.RegistratieType;
  return TYPE_ALIAS[k] ?? null;
}
function statusVan(type: m.RegistratieType, v: unknown): string | null {
  const k = sleutel(v);
  const s = STATUS_ALIAS[type]?.[k] ?? k;
  return m.STATUSSEN[type].includes(s) ? s : null;
}

/**
 * Registraties uit de logboek-samenvatting van het portaal, alleen in een project zonder registraties (eenmalig).
 * Nummer, type, titel, status en datum worden overgenomen; objectIds → portaalobject → code → object in het project.
 * Types en statussen in een andere schrijfwijze worden omgezet; een status die niet bij het type hoort wordt de
 * beginstatus. Onbekende types en dubbele nummers vallen weg. Alles wat niet (helemaal) over te nemen was, staat in
 * `meldingen`. De nummering loopt door na de overgenomen nummers.
 */
export function registratiesUitSamenvatting(p: m.Project, bron: Bron, s: Pick<Projectstructuur, "objecten">) {
  const lijst = Array.isArray(bron?.registraties) ? (bron.registraties as Record<string, unknown>[]) : [];
  const meldingen: string[] = [];
  if (!lijst.length || p.registraties.length) return { aantal: 0, meldingen };
  const ol = ontwerpleider(p);
  const codeVanId = new Map((s.objecten ?? []).filter(Boolean).map((o) => [tekst(o.id), tekst(o.code)]));
  const gezien = new Set<string>();
  let aantal = 0;
  for (const b of lijst) {
    if (!b || typeof b !== "object") continue;
    const nummer = tekst(b.nummer).trim();
    const type = typeVan(b.type);
    if (!nummer) {
      meldingen.push(`Registratie zonder nummer ("${tekst(b.titel)}") is niet overgenomen.`);
      continue;
    }
    if (!type) {
      meldingen.push(`${nummer}: type "${tekst(b.type)}" bestaat niet in het logboek; niet overgenomen.`);
      continue;
    }
    if (gezien.has(nummer)) {
      meldingen.push(`${nummer}: nummer komt dubbel voor; alleen de eerste is overgenomen.`);
      continue;
    }
    gezien.add(nummer);
    let status = statusVan(type, b.status);
    if (!status) {
      status = m.STATUSSEN[type][0];
      meldingen.push(`${nummer}: status "${tekst(b.status)}" bestaat niet bij ${TYPE_LABEL[type].toLowerCase()}; overgenomen als ${STATUS_LABEL[status]}.`);
    }
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tekst(b.datum).trim());
    const op = (d ? new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), 12) : new Date()).toISOString();
    const ids = Array.isArray(b.objectIds) ? b.objectIds.map(tekst) : [];
    const codes = [...new Set(ids.map((id) => codeVanId.get(id) ?? "").filter((c) => c && m.object(p, c)?.actief))];
    const weg = new Set(ids).size - codes.length;
    if (weg > 0) meldingen.push(`${nummer}: ${weg} object${weg === 1 ? "" : "en"} niet in de objectstructuur; niet gekoppeld.`);
    const afgestemd = ["afgestemd", "verwerkt", "vastgesteld"].includes(status);
    const verwerkt = ["verwerkt", "vastgesteld"].includes(status);
    const r: m.Registratie = {
      id: nieuwId(),
      type,
      nummer,
      titel: tekst(b.titel).trim() || nummer,
      omschrijving: "",
      fase: p.actieveFase,
      status,
      eigenaar: type === "raakvlak" || !codes.length ? null : m.effectieveEigenaar(p, codes[0]),
      door: ol,
      op,
      details: {},
      koppelingen: codes.map((object) => ({ soort: "exemplaar" as const, object })),
      kanten:
        type === "raakvlak"
          ? codes.map((object) => ({ object, verantwoordelijke: m.effectieveEigenaar(p, object), afgestemdOp: afgestemd ? op : null, bron: null, verwerktOp: verwerkt ? op : null }))
          : [],
      relaties: [],
      bronnen: [],
      voortgang: [],
      goedgekeurd: type !== "issue" && type !== "raakvlak" && ["goedgekeurd", "verwerkt"].includes(status) ? { door: ol, op, onderDelegatie: false } : status === "vastgesteld" ? { door: ol, op, onderDelegatie: false } : null,
      verwerkt: type !== "issue" && type !== "raakvlak" && status === "verwerkt" ? { door: ol, op } : null,
      afwijsToelichting: null,
      vervangenDoor: null,
      historie: [{ op: new Date().toISOString(), door: ol, actie: "overgenomen uit het portaal", info: STATUS_LABEL[status] ?? status }],
    };
    p.registraties.push(r);
    const n = /^([A-Z]+)-(\d+)$/.exec(nummer);
    if (n) p.tellers[n[1]] = Math.max(p.tellers[n[1]] ?? 0, Number(n[2]));
    aantal++;
  }
  if (aantal) p.logboek.push({ op: new Date().toISOString(), door: ol, actie: "registraties overgenomen uit het portaal", info: `${aantal} overgenomen${meldingen.length ? `; ${meldingen.join(" ")}` : ""}` });
  return { aantal, meldingen };
}

// ---------- Samenvatting ----------

const twee = (n: number) => String(n).padStart(2, "0");
/** Lokale kalenderdag als YYYY-MM-DD. */
export const datumVan = (d: Date) => `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;

/**
 * Alle registraties (op nummer) met hun exemplaarkoppelingen als portaal-object-id's (code → portaalobject met die
 * code). Typekoppelingen, te herkoppelen koppelingen en objecten die niet in de structuur staan vallen weg.
 * Gooit bij een onbruikbaar project; de bewaarder schrijft dan geen samenvatting.
 */
export function maakSamenvatting(p: m.Project, s: Pick<Projectstructuur, "objecten">, { nu = new Date() }: { nu?: Date } = {}): LogboekSamenvatting {
  const idVanCode = new Map((s.objecten ?? []).filter(Boolean).map((o) => [tekst(o.code), tekst(o.id)]));
  const registraties = [...p.registraties]
    .sort((a, b) => (a.nummer < b.nummer ? -1 : a.nummer > b.nummer ? 1 : 0))
    .filter((r) => m.TYPEN.includes(r.type))
    .map((r) => {
      const objectIds: string[] = [];
      for (const k of r.koppelingen) {
        if (k.soort !== "exemplaar" || k.teHerkoppelen) continue;
        const id = idVanCode.get(k.object);
        if (id && !objectIds.includes(id)) objectIds.push(id);
      }
      return { nummer: tekst(r.nummer), type: r.type, titel: tekst(r.titel), status: tekst(r.status), datum: datumVan(new Date(r.op)), objectIds };
    });
  return { app: "logboek", bijgewerkt: nu.toISOString(), registraties };
}

// ---------- Laden ----------

export type Opstart = {
  project: m.Project;
  /** De appstaat bestaat maar is niet te lezen: niets schrijven. */
  alleenLezen: boolean;
  fout: string | null;
  /** Wat bij het overnemen of bijwerken niet (helemaal) lukte, en hoeveel er is overgenomen. */
  meldingen: string[];
  /** Heeft de samenvatting in het portaal registraties? Dan nooit een lege samenvatting eroverheen. */
  portaalHeeftRegistraties: boolean;
  /**
   * De samenvatting kon bij de start niet gelezen worden (ontbreekt, of lezen mislukte: de client maakt daar geen
   * verschil tussen). Er kan dan een echte samenvatting staan: niet leeg overschrijven en bij 0 registraties de start
   * niets laten schrijven, zodat de overname bij een volgende start nog kan.
   */
  samenvattingOnbekend: boolean;
};

const foutTekst = (e: unknown) => (e as Error)?.message || String(e);

/**
 * Laden in portaalmodus: de appstaat (het projectbestand) of, zonder appstaat, een nieuw project uit de structuur met
 * registraties uit de samenvatting. Een appstaat van de oude browserversie (die bewaarde de samenvatting als appstaat)
 * telt als "nog geen project". Daarna team, fasen en objecten bijwerken. Is de appstaat er wel maar niet te lezen,
 * dan alleen lezen: het project uit de structuur, zonder overname.
 */
export async function laadUitPortaal(portaal: Portaal): Promise<Opstart> {
  const s = portaal.structuur;
  const meldingen: string[] = [];
  const portaalSam = alsSamenvatting(typeof portaal.laadSamenvatting === "function" ? await portaal.laadSamenvatting() : null);
  let project: m.Project | null = null;
  let bron: Bron = portaalSam;
  try {
    const staat = await portaal.laadAppStaat();
    if (staat != null && staat !== "") {
      let oud: ReturnType<typeof alsSamenvatting> = null;
      try {
        oud = alsSamenvatting(JSON.parse(staat));
      } catch {
        /* geen JSON: leesProject geeft de fout */
      }
      if (oud) bron = portaalSam ?? oud;
      else project = m.leesProject(staat);
    }
  } catch (e) {
    const p = projectUitStructuur(s);
    try {
      synchroniseerObjecten(p, portaal.otlCsv());
    } catch {
      /* alleen lezen: objecten zijn bijzaak */
    }
    return { project: p, alleenLezen: true, fout: foutTekst(e), meldingen, portaalHeeftRegistraties: !!portaalSam?.registraties.length, samenvattingOnbekend: !portaalSam };
  }
  const p = project ?? projectUitStructuur(s);
  koppelPortaal(p, s);
  try {
    synchroniseerObjecten(p, portaal.otlCsv());
  } catch (e) {
    meldingen.push(foutTekst(e));
  }
  // Eenmalig: alleen in een project zonder registraties (nieuw, of een eerdere overname leverde niets op).
  if (bron && !p.registraties.length) {
    const uit = registratiesUitSamenvatting(p, bron, s);
    if (uit.aantal) meldingen.unshift(`${uit.aantal} registratie${uit.aantal === 1 ? "" : "s"} overgenomen uit het portaal.`);
    meldingen.push(...uit.meldingen);
  }
  return { project: p, alleenLezen: false, fout: null, meldingen, portaalHeeftRegistraties: !!portaalSam?.registraties.length, samenvattingOnbekend: !portaalSam };
}

// ---------- Objectfilter ----------

export type PortaalFilter = { naam: string; code: string | null; codes: Set<string> };

/** Filter op het gekozen object en alles eronder (objectcodes in het project); null zonder objectId. */
export function filterVoor(portaal: Pick<Portaal, "objectId" | "structuur" | "objectIdsBinnenFilter">): PortaalFilter | null {
  if (portaal.objectId == null) return null;
  const objecten = (portaal.structuur.objecten ?? []).filter(Boolean);
  const o = objecten.find((x) => x.id === portaal.objectId);
  const ids = portaal.objectIdsBinnenFilter() ?? new Set<string>();
  return {
    naam: o ? tekst(o.naam || o.code) : "onbekend object",
    code: o ? tekst(o.code) : null,
    codes: new Set(objecten.filter((x) => ids.has(x.id)).map((x) => tekst(x.code))),
  };
}

/** Raakt de registratie (exemplaar of via type) een object binnen het filter? */
export const registratieBinnenFilter = (p: m.Project, r: m.Registratie, codes: Set<string>) => [...m.geraakteObjecten(p, r)].some((c) => codes.has(c));
export const objectenBinnenFilter = (objecten: string[], codes: Set<string>) => objecten.some((c) => codes.has(c));

// ---------- Bewaren ----------

export type BewaarStatus = { tekst: string; fout: boolean };
export type Bewaarder = {
  /** Na een wijziging: bewaren met debounce (1 s). */
  plan(): void;
  /** Direct bewaren (vóór terug naar het portaal). True als de appstaat in het portaal staat. */
  nu(): Promise<boolean>;
  /**
   * Eén keer bewaren na de start (Ruling 14). Was de samenvatting bij de start niet te lezen en heeft het project
   * geen registraties, dan wordt niets geschreven (geen appstaat, geen samenvatting); dan schrijft pas een wijziging.
   */
  naStart(): Promise<boolean>;
  status(): BewaarStatus;
  /** Een wijziging die nog niet in het portaal staat? */
  openstaand(): boolean;
};

/**
 * Bewaart appstaat (het projectbestand) en samenvatting in het portaal, één opslag tegelijk, altijd de actuele stand.
 * - Lukt de samenvatting niet, dan toch de appstaat, met een melding.
 * - Nooit een lege samenvatting over een niet-lege (of niet gelezen) heen; de samenvatting blijft dan staan, de
 *   appstaat wordt wel bewaard.
 */
export function maakBewaarder(o: {
  portaal: Pick<Portaal, "bewaarAppStaat" | "bewaarSamenvatting" | "structuur">;
  project: () => m.Project | null;
  portaalHeeftRegistraties: boolean;
  samenvattingOnbekend?: boolean;
  wacht?: number;
  nu?: () => Date;
  opStatus?: (s: BewaarStatus) => void;
}): Bewaarder {
  // Samenvatting onbekend: er kan een echte staan, dus pas leeg schrijven nadat deze app zelf iets schreef.
  let nietLeeg = o.portaalHeeftRegistraties || !!o.samenvattingOnbekend;
  let status: BewaarStatus = { tekst: "", fout: false };
  let openstaand = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rij: Promise<boolean> = Promise.resolve(true);
  const zet = (s: BewaarStatus) => {
    status = s;
    o.opStatus?.(s);
  };

  async function bewaar(): Promise<boolean> {
    const p = o.project();
    if (!p) return true;
    openstaand = false;
    let sam: LogboekSamenvatting | null = null;
    try {
      sam = maakSamenvatting(p, o.portaal.structuur, { nu: o.nu?.() });
    } catch (e) {
      console.error(e);
    }
    zet({ tekst: "Opslaan in het portaal…", fout: false });
    try {
      await o.portaal.bewaarAppStaat(m.schrijfProject(p));
      if (sam && !(sam.registraties.length === 0 && nietLeeg)) {
        await o.portaal.bewaarSamenvatting(sam);
        nietLeeg = sam.registraties.length > 0;
      }
    } catch (e) {
      console.error(e);
      openstaand = true;
      zet({ tekst: "Opslaan in het portaal is mislukt; de volgende wijziging probeert het opnieuw.", fout: true });
      return false;
    }
    if (!sam) zet({ tekst: "Opgeslagen in het portaal, maar de samenvatting kon niet worden gemaakt en is niet bijgewerkt.", fout: true });
    else if (sam.registraties.length === 0 && nietLeeg) zet({ tekst: "Opgeslagen in het portaal; de samenvatting is niet bijgewerkt omdat er (nog) geen registraties zijn.", fout: false });
    else zet({ tekst: "Opgeslagen in het portaal", fout: false });
    return true;
  }
  const inRij = () => (rij = rij.then(bewaar, bewaar));

  return {
    plan() {
      openstaand = true;
      clearTimeout(timer);
      timer = setTimeout(() => void inRij(), o.wacht ?? 1000);
    },
    nu() {
      clearTimeout(timer);
      return inRij();
    },
    naStart() {
      if (o.samenvattingOnbekend && !o.project()?.registraties.length) return Promise.resolve(true);
      clearTimeout(timer);
      return inRij();
    },
    status: () => status,
    openstaand: () => openstaand,
  };
}
