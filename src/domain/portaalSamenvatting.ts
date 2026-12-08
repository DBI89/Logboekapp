// Samenvatting voor het Projectportaal, formaat "logboek" (docs/samenvattingen.md van het portaal):
// { app, bijgewerkt, registraties: [{ nummer, type, titel, status, datum, objectIds }] }. Waarden zijn tekst.
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { objecten, registraties, registratieKoppelingen } from "@/db/schema";
import type { Projectstructuur } from "@/portaal/portaalClient";
import type { RegistratieType } from "./types";

export type PortaalType = "issue" | "afwijking" | "wijziging" | "ontwerpkeuze" | "raakvlak";

export type LogboekRegistratie = {
  nummer: string;
  type: PortaalType;
  titel: string;
  status: string;
  /** YYYY-MM-DD: de (lokale) dag waarop de registratie is aangemaakt. */
  datum: string;
  /** Ids van portaalobjecten (via de objectcode); objecten die niet in de structuur staan vallen weg. */
  objectIds: string[];
};

export type LogboekSamenvatting = { app: "logboek"; bijgewerkt: string; registraties: LogboekRegistratie[] };

/** De soorten van het logboek (src/lib/soorten.ts) zijn precies de portaaltypes; al het andere heeft geen type. */
const TYPEN: Record<RegistratieType, PortaalType> = {
  issue: "issue",
  afwijking: "afwijking",
  wijziging: "wijziging",
  ontwerpkeuze: "ontwerpkeuze",
  raakvlak: "raakvlak",
};
export const typeVoorPortaal = (type: string): PortaalType | null =>
  Object.prototype.hasOwnProperty.call(TYPEN, type) ? TYPEN[type as RegistratieType] : null;

const twee = (n: number) => String(n).padStart(2, "0");
/** Lokale kalenderdag als YYYY-MM-DD. */
export const datumVan = (d: Date) => `${d.getFullYear()}-${twee(d.getMonth() + 1)}-${twee(d.getDate())}`;

/**
 * Alle registraties van het project (op nummer), met de exemplaarkoppelingen als portaal-objectIds:
 * registratieKoppelingen.objectId → logboek-object → code → portaalobject met die code.
 * Gooit bij een databasefout; de aanroeper schrijft dan geen samenvatting.
 */
export async function maakSamenvatting(
  db: Db,
  projectId: string,
  structuur: Pick<Projectstructuur, "objecten">,
  { nu = new Date() }: { nu?: Date } = {},
): Promise<LogboekSamenvatting> {
  const rijen = await db.select().from(registraties).where(eq(registraties.projectId, projectId)).orderBy(asc(registraties.nummer));
  const ids = rijen.map((r) => r.id);
  const koppelingen = ids.length
    ? await db
        .select({ registratieId: registratieKoppelingen.registratieId, objectId: registratieKoppelingen.objectId, id: registratieKoppelingen.id })
        .from(registratieKoppelingen)
        .where(inArray(registratieKoppelingen.registratieId, ids))
    : [];
  const codeVanObject = new Map(
    (await db.select({ id: objecten.id, code: objecten.code }).from(objecten).where(eq(objecten.projectId, projectId))).map((o) => [o.id, o.code]),
  );
  const portaalIdVanCode = new Map((structuur.objecten ?? []).filter(Boolean).map((o) => [String(o.code), String(o.id)]));
  const perRegistratie = new Map<string, string[]>();
  for (const k of koppelingen) {
    if (!k.objectId) continue;
    const code = codeVanObject.get(k.objectId);
    const portaalId = code == null ? undefined : portaalIdVanCode.get(code);
    if (!portaalId) continue;
    const lijst = perRegistratie.get(k.registratieId) ?? [];
    if (!lijst.includes(portaalId)) lijst.push(portaalId);
    perRegistratie.set(k.registratieId, lijst);
  }
  const uit: LogboekRegistratie[] = [];
  for (const r of rijen) {
    const type = typeVoorPortaal(r.type);
    if (!type) continue;
    uit.push({
      nummer: String(r.nummer),
      type,
      titel: String(r.titel),
      status: String(r.status),
      datum: datumVan(new Date(r.aangemaaktOp)),
      objectIds: perRegistratie.get(r.id) ?? [],
    });
  }
  return { app: "logboek", bijgewerkt: nu.toISOString(), registraties: uit };
}
