// Koppeling met het Projectportaal: het logboekproject bij een portaalproject, objecten uit de projectstructuur
// (via de OTL-csv van de portaalclient) en registraties eenmalig uit de logboek-samenvatting van het portaal.
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { fasen, gebruikers, nummerteller, objecten, projecten, projectleden, raakvlakKanten, registraties, registratieKoppelingen } from "@/db/schema";
import type { Projectstructuur } from "@/portaal/portaalClient";
import { SOORTEN } from "@/lib/soorten";
import { logHistorie } from "./historie";
import { parseObjectCsv, vergelijkImport, voerImportUit } from "./import";
import { effectieveEigenaarUit, laadObjecten } from "./objecten";
import { typeVoorPortaal, type LogboekSamenvatting } from "./portaalSamenvatting";
import { Fout, PREFIX, type Actor, type Rol } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STANDAARD_FASEN = ["SO", "VO", "DO", "UO"];
const tekst = (v: unknown) => (v == null ? "" : String(v));

/**
 * Id van het logboekproject bij een portaalproject. Het portaal maakt UUID's (crypto.randomUUID) en dan is het
 * hetzelfde id; een ander id (bijv. uit een oud scopebestand) geeft steeds dezelfde afgeleide UUID, want de
 * kolom projecten.id is een uuid.
 */
export function logboekProjectId(portaalProjectId: string): string {
  if (UUID.test(portaalProjectId)) return portaalProjectId.toLowerCase();
  // 128 bits uit vier FNV-1a-varianten; vorm van een UUID versie 8 (eigen indeling).
  const hex = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
    .map((start) => {
      let h = start >>> 0;
      for (const c of `logboek:${portaalProjectId}`) {
        h ^= c.codePointAt(0)!;
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h.toString(16).padStart(8, "0");
    })
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const rolUitPortaal = (rol: unknown): Rol =>
  /ontwerpleider/i.test(tekst(rol)) ? "ontwerpleider" : /co[oö]rdinator/i.test(tekst(rol)) ? "ontwerpcoordinator" : "teamlid";

/** Zoekt of maakt een gebruiker op e-mail (kleine letters). */
async function gebruikerVoor(db: Db, naam: string, email: string): Promise<string> {
  const [bestaand] = await db.select({ id: gebruikers.id }).from(gebruikers).where(eq(gebruikers.email, email));
  if (bestaand) return bestaand.id;
  const [nieuw] = await db.insert(gebruikers).values({ naam, email }).returning({ id: gebruikers.id });
  return nieuw.id;
}

/**
 * Het logboekproject bij het portaalproject bestaat (naam en nummer bijgewerkt, ontbrekende fasen erbij) of wordt
 * gemaakt (fasen uit de structuur, eerste fase actief). Teamleden worden projectlid (rol uit hun portaalrol); zonder
 * ontwerpleider in het team krijgt het project een ontwerpleider "Ontwerpleider (portaal)". Geeft de ontwerpleider
 * als actor voor de synchronisatie.
 */
export async function zorgVoorPortaalProject(db: Db, structuur: Projectstructuur): Promise<{ projectId: string; actor: Actor }> {
  const projectId = logboekProjectId(tekst(structuur.projectId));
  const naam = tekst(structuur.project?.naam).trim() || "Project uit het portaal";
  const nummer = tekst(structuur.project?.nummer).trim();
  const faseCodes = [...new Set((structuur.fasen ?? []).map((f) => tekst(f).trim()).filter(Boolean))];
  const codes = faseCodes.length ? faseCodes : STANDAARD_FASEN;

  const [bestaand] = await db.select().from(projecten).where(eq(projecten.id, projectId));
  if (bestaand) await db.update(projecten).set({ naam, nummer }).where(eq(projecten.id, projectId));
  else await db.insert(projecten).values({ id: projectId, naam, nummer });

  const huidige = await db.select().from(fasen).where(eq(fasen.projectId, projectId));
  let volgorde = Math.max(0, ...huidige.map((f) => f.volgorde));
  const ontbrekend = codes.filter((c) => !huidige.some((f) => f.code === c));
  const nieuw = ontbrekend.length
    ? await db.insert(fasen).values(ontbrekend.map((code) => ({ projectId, code, volgorde: ++volgorde }))).returning()
    : [];
  if (!bestaand?.actieveFaseId) {
    const eerste = [...huidige, ...nieuw].sort((a, b) => a.volgorde - b.volgorde)[0];
    await db.update(projecten).set({ actieveFaseId: eerste.id }).where(eq(projecten.id, projectId));
  }

  const leden = await db.select().from(projectleden).where(eq(projectleden.projectId, projectId));
  const isLid = new Set(leden.map((l) => l.gebruikerId));
  for (const t of structuur.team ?? []) {
    if (!t || typeof t !== "object") continue;
    const tNaam = tekst(t.naam).trim() || "Teamlid";
    const email = tekst(t.email).trim().toLowerCase() || `${tekst(t.id) || tNaam}@portaal.invalid`.toLowerCase();
    const gebruikerId = await gebruikerVoor(db, tNaam, email);
    if (isLid.has(gebruikerId)) continue;
    const rol = rolUitPortaal(t.rol);
    await db.insert(projectleden).values({ projectId, gebruikerId, rol });
    isLid.add(gebruikerId);
    leden.push({ projectId, gebruikerId, rol });
  }
  let ol = leden.find((l) => l.rol === "ontwerpleider");
  if (!ol) {
    const gebruikerId = await gebruikerVoor(db, "Ontwerpleider (portaal)", `ontwerpleider@${projectId}.portaal.invalid`);
    if (isLid.has(gebruikerId)) await db.update(projectleden).set({ rol: "ontwerpleider" }).where(and(eq(projectleden.projectId, projectId), eq(projectleden.gebruikerId, gebruikerId)));
    else await db.insert(projectleden).values({ projectId, gebruikerId, rol: "ontwerpleider" });
    ol = { projectId, gebruikerId, rol: "ontwerpleider" };
  }
  return { projectId, actor: { projectId, gebruikerId: ol.gebruikerId } };
}

/**
 * Objecten uit het portaal (de OTL-csv van portaal.otlCsv()) → parseObjectCsv → voerImportUit, gekoppeld op code:
 * een bestaand object houdt zijn id. Zonder verschil geen nieuwe import. Een csv met fouten wijzigt niets.
 */
export async function synchroniseerObjecten(db: Db, actor: Actor, projectId: string, otlCsv: string): Promise<void> {
  const { regels, fouten } = parseObjectCsv(otlCsv);
  if (fouten.length) throw new Fout(`Objecten uit het portaal zijn niet over te nemen: ${fouten.join("; ")}`);
  const diff = await vergelijkImport(db, projectId, regels);
  const huidig = new Map((await laadObjecten(db, projectId)).map((o) => [o.code, o]));
  const overigGewijzigd = regels.some((r) => {
    const o = huidig.get(r.code);
    return o && (o.extern !== r.extern || (o.eigenaarOrganisatie ?? null) !== r.eigenaarOrganisatie);
  });
  if (!diff.nieuw.length && !diff.gewijzigd.length && !diff.verdwenen.length && !overigGewijzigd) return;
  const [p] = await db.select({ f: projecten.actieveFaseId }).from(projecten).where(eq(projecten.id, projectId));
  if (!p?.f) throw new Fout("Project heeft geen actieve fase");
  await voerImportUit(db, actor, p.f, "Projectportaal", regels);
}

type Bron = Pick<LogboekSamenvatting, "registraties"> | null | undefined;

/**
 * Registraties uit de logboek-samenvatting van het portaal, alleen als het project nog geen registraties heeft.
 * Nummer, type, titel, status en datum worden overgenomen; objectIds → portaalobject → code → logboek-object
 * (exemplaarkoppeling; bij een raakvlak ook een kant per object). Onbekende types, objecten en dubbele nummers
 * vallen weg; een status die niet bij het type hoort wordt de beginstatus. Geeft het aantal gemaakte registraties.
 */
export async function hydrateerRegistraties(
  db: Db,
  actor: Actor,
  projectId: string,
  samenvatting: Bron,
  structuur: Pick<Projectstructuur, "objecten">,
): Promise<number> {
  const lijst = Array.isArray(samenvatting?.registraties) ? samenvatting.registraties : [];
  if (!lijst.length) return 0;
  const [{ aantal }] = await db.select({ aantal: count() }).from(registraties).where(eq(registraties.projectId, projectId));
  if (aantal > 0) return 0;

  const [p] = await db.select({ f: projecten.actieveFaseId }).from(projecten).where(eq(projecten.id, projectId));
  if (!p?.f) throw new Fout("Project heeft geen actieve fase");
  const alle = await laadObjecten(db, projectId);
  const perId = new Map(alle.map((o) => [o.id, o]));
  const logboekIdVanCode = new Map(alle.map((o) => [o.code, o.id]));
  const codeVanPortaalId = new Map((structuur.objecten ?? []).filter(Boolean).map((o) => [String(o.id), String(o.code)]));

  const gezien = new Set<string>();
  const hoogste = new Map<string, number>();
  let gemaakt = 0;
  for (const bron of lijst) {
    if (!bron || typeof bron !== "object") continue;
    const type = typeVoorPortaal(tekst(bron.type));
    const nummer = tekst(bron.nummer).trim();
    if (!type || !nummer || gezien.has(nummer)) continue;
    gezien.add(nummer);
    const statussen = SOORTEN.find((x) => x.type === type)!.statussen;
    const status = statussen.includes(tekst(bron.status)) ? tekst(bron.status) : statussen[0];
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tekst(bron.datum));
    const aangemaaktOp = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : new Date();
    const objectIds = [
      ...new Set(
        (Array.isArray(bron.objectIds) ? bron.objectIds : [])
          .map((id) => logboekIdVanCode.get(codeVanPortaalId.get(tekst(id)) ?? ""))
          .filter((id): id is string => !!id),
      ),
    ];
    const [r] = await db
      .insert(registraties)
      .values({
        projectId,
        type,
        nummer,
        titel: tekst(bron.titel).trim() || nummer,
        faseId: p.f,
        status,
        aangemaaktDoor: actor.gebruikerId,
        aangemaaktOp,
      })
      .returning({ id: registraties.id });
    if (objectIds.length)
      await db.insert(registratieKoppelingen).values(objectIds.map((objectId) => ({ registratieId: r.id, soort: "exemplaar" as const, objectId })));
    if (type === "raakvlak" && objectIds.length)
      await db
        .insert(raakvlakKanten)
        .values(objectIds.map((objectId) => ({ registratieId: r.id, objectId, verantwoordelijkeId: effectieveEigenaarUit(perId, objectId) })));
    await logHistorie(db, {
      projectId,
      gebruikerId: actor.gebruikerId,
      entiteit: "registratie",
      entiteitId: r.id,
      actie: "overgenomen uit het portaal",
      nieuw: { nummer, titel: tekst(bron.titel), status },
    });
    const n = new RegExp(`^${PREFIX[type]}-(\\d+)$`).exec(nummer);
    if (n) hoogste.set(type, Math.max(hoogste.get(type) ?? 0, Number(n[1])));
    gemaakt++;
  }
  // De nummering loopt door na de overgenomen nummers.
  for (const [soort, laatste] of hoogste)
    await db
      .insert(nummerteller)
      .values({ projectId, soort, laatste })
      .onConflictDoUpdate({ target: [nummerteller.projectId, nummerteller.soort], set: { laatste: sql`greatest(${nummerteller.laatste}, ${laatste})` } });
  return gemaakt;
}

/**
 * Start in portaalmodus, in één transactie: project, objecten, registraties. Mislukt een stap, dan blijft er niets
 * half achter in de database (en de aanroeper schrijft niets naar het portaal).
 */
export async function startPortaalProject(
  db: Db,
  structuur: Projectstructuur,
  otlCsv: string,
  samenvatting: Bron,
): Promise<{ projectId: string; actor: Actor; gehydrateerd: number }> {
  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const { projectId, actor } = await zorgVoorPortaalProject(tx, structuur);
    await synchroniseerObjecten(tx, actor, projectId, otlCsv);
    const gehydrateerd = await hydrateerRegistraties(tx, actor, projectId, samenvatting, structuur);
    return { projectId, actor, gehydrateerd };
  });
}

/** Portaal-objectIds binnen het filter → ids van de (actieve) logboek-objecten met dezelfde code; null zonder filter. */
export async function logboekObjectIdsVoorFilter(
  db: Db,
  projectId: string,
  structuur: Pick<Projectstructuur, "objecten">,
  portaalIds: Set<string> | null,
): Promise<Set<string> | null> {
  if (!portaalIds) return null;
  const codes = (structuur.objecten ?? []).filter((o) => o && portaalIds.has(String(o.id))).map((o) => String(o.code));
  if (!codes.length) return new Set();
  const rijen = await db
    .select({ id: objecten.id, actief: objecten.actief })
    .from(objecten)
    .where(and(eq(objecten.projectId, projectId), inArray(objecten.code, codes)));
  return new Set(rijen.filter((r) => r.actief).map((r) => r.id));
}
