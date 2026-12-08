// Opstarten en bewaren binnen het Projectportaal (alleen de browserversie). Zonder portaalcontext wordt dit niet
// gebruikt en werkt de demo zoals altijd.
import type { Db } from "@/db/client";
import type { Portaal } from "@/portaal/portaalClient";
import { leesSyncMerk, logboekObjectIdsVoorFilter, startPortaalProject, syncMerk, vervangRegistratiesUitPortaal, zetSyncMerk } from "@/domain/portaalSync";
import { maakSamenvatting, type LogboekSamenvatting } from "@/domain/portaalSamenvatting";
import { isAlleenLezen, zetAlleenLezen, zetPortaalFilter, zetPortaalModus } from "@/lib/portaalFilter";

/** Het pad van deze pagina in het portaalartifact is apps/logboek/index.html. */
export const PORTAAL_OPTIES = { app: "logboek", basis: "../../index.html" } as const;

export type Bewaarder = {
  /** Bewaren na een wijziging, met 1 s debounce. */
  plan(): void;
  /** Direct bewaren (vóór terug naar het portaal). Geeft true als de samenvatting is bijgewerkt of niet hoefde. */
  nu(): Promise<boolean>;
  /**
   * Eén keer bewaren na de start (Ruling 14), behalve als het project 0 registraties heeft: dan wordt er niets
   * geschreven (nooit leeg over een samenvatting heen) en schrijft pas een echte registratiewijziging.
   */
  naStart(): Promise<boolean>;
  status(): string;
  abonneer(l: () => void): () => void;
};

/** Ruwe vorm van een logboek-samenvatting? (Inhoud wordt bij het overnemen per regel gecontroleerd.) */
function alsSamenvatting(x: unknown): LogboekSamenvatting | null {
  if (!x || typeof x !== "object") return null;
  const s = x as Partial<LogboekSamenvatting>;
  return s.app === "logboek" && Array.isArray(s.registraties) ? (s as LogboekSamenvatting) : null;
}

/**
 * De logboek-samenvatting uit het portaal, de bron voor het eenmalig vullen van een lege database: eerst
 * portaal.laadSamenvatting(), dan (terugval, oudere gegevens) de appstaat, die dezelfde samenvatting als JSON bevat.
 * Een appstaat die niet te lezen is geeft een fout: dan start het logboek niet en wordt er niets overschreven.
 */
export async function leesBron(portaal: Portaal): Promise<LogboekSamenvatting | null> {
  if (typeof portaal.laadSamenvatting === "function") {
    const s = alsSamenvatting(await portaal.laadSamenvatting());
    if (s) return s;
  }
  const tekst = await portaal.laadAppStaat();
  if (tekst == null || tekst === "") return null;
  let data: unknown;
  try {
    data = JSON.parse(tekst);
  } catch {
    throw new Error("De gegevens van het logboek in het portaal zijn beschadigd.");
  }
  const s = alsSamenvatting(data);
  if (!s) throw new Error("De gegevens van het logboek in het portaal hebben een onbekend formaat.");
  return s;
}

/**
 * Bewaart de samenvatting (en dezelfde tekst als appstaat) in het portaal. Lukt het maken van de samenvatting niet,
 * dan wordt niets geschreven: nooit lege gegevens over een goede samenvatting heen. Ongewijzigde registraties
 * worden niet opnieuw geschreven.
 */
export function maakBewaarder(
  portaal: Portaal,
  db: Db,
  projectId: string,
  { wacht = 1000, naGeschreven }: { wacht?: number; naGeschreven?: (sam: LogboekSamenvatting) => Promise<void> } = {},
): Bewaarder {
  let laatste: string | null = null;
  let status = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rij: Promise<boolean> = Promise.resolve(true);
  const luisteraars = new Set<() => void>();
  const zet = (s: string) => {
    status = s;
    luisteraars.forEach((l) => l());
  };

  async function bewaar(start = false): Promise<boolean> {
    // Alleen lezen (Ruling 23): het portaal heeft andere gegevens; niets schrijven.
    if (isAlleenLezen()) return true;
    let sam: LogboekSamenvatting;
    try {
      sam = await maakSamenvatting(db, projectId, portaal.structuur);
    } catch (e) {
      console.error(e);
      zet("Samenvatting voor het portaal kon niet worden gemaakt en is niet bijgewerkt.");
      return false;
    }
    const sleutel = JSON.stringify(sam.registraties);
    if (sleutel === laatste) return true;
    // Nooit een lege samenvatting zonder dat er eerst registraties waren (start, of start mislukt bij het maken).
    if (sam.registraties.length === 0 && (start || laatste === null)) {
      laatste = sleutel;
      return true;
    }
    try {
      await portaal.bewaarSamenvatting(sam);
      await portaal.bewaarAppStaat(JSON.stringify(sam));
    } catch (e) {
      console.error(e);
      zet("Opslaan in het portaal is mislukt; de volgende wijziging probeert het opnieuw.");
      return false;
    }
    laatste = sleutel;
    try {
      await naGeschreven?.(sam);
    } catch (e) {
      console.error(e);
    }
    zet("Opgeslagen in het portaal");
    return true;
  }
  const inRij = (start = false) => (rij = rij.then(() => bewaar(start), () => bewaar(start)));

  return {
    plan() {
      clearTimeout(timer);
      timer = setTimeout(() => void inRij(), wacht);
    },
    nu() {
      clearTimeout(timer);
      return inRij();
    },
    naStart() {
      clearTimeout(timer);
      return inRij(true);
    },
    status: () => status,
    abonneer(l) {
      luisteraars.add(l);
      return () => void luisteraars.delete(l);
    },
  };
}

export type PortaalStart = {
  projectId: string;
  projectNaam: string;
  filterNaam: string | null;
  bewaarder: Bewaarder;
  /** Gestart in alleen-lezen omdat het portaal andere (nieuwere) gegevens heeft dan deze browser (Ruling 23). */
  alleenLezen: boolean;
  /** "Gegevens uit het portaal overnemen": registraties vervangen door die uit het portaal, merk bijwerken, alleen-lezen eraf. */
  neemOver(): Promise<void>;
};

/**
 * Start in portaalmodus: bron lezen, dan in één transactie project, objecten en registraties (startPortaalProject),
 * het filter op het gekozen object, en één keer bewaren (Ruling 14). Gooit bij een mislukte start; dan is er
 * niets naar het portaal geschreven.
 *
 * Ruling 23: de browserdatabase is de bron, maar alleen als ze bij het portaal hoort. Het syncmerk (hash van de
 * laatste samenvatting die naar het portaal geschreven of eruit overgenomen is) beslist:
 * - geen of een lege samenvatting in het portaal: zoals altijd (bij 0 registraties schrijft de start niets);
 * - de lokale database was leeg (dus net gevuld uit het portaal) of het merk is gelijk aan het portaal: gewoon;
 * - merk ontbreekt of wijkt af, maar de lokale data geeft dezelfde samenvatting als het portaal: merk opslaan, gewoon;
 * - anders: niets schrijven, alleen-lezen met de keuze de portaalgegevens over te nemen.
 */
export async function startInPortaal(portaal: Portaal, db: Db, opties: { wacht?: number } = {}): Promise<PortaalStart> {
  const s = portaal.structuur;
  const bron = await leesBron(portaal);
  const { projectId, lokaalVoor } = await startPortaalProject(db, s, portaal.otlCsv(), bron);

  const portaalMerk = bron && bron.registraties.length ? await syncMerk(bron) : null;
  let alleenLezen = false;
  if (portaalMerk) {
    if (lokaalVoor === 0) await zetSyncMerk(db, projectId, portaalMerk); // net overgenomen uit het portaal
    else if ((await leesSyncMerk(db, projectId)) !== portaalMerk) {
      // Merk ontbreekt of is oud. Is het portaal precies de eigen lokale data (deelschrijven, tab gesloten,
      // oudere versie zonder merk), dan is er niets te beschermen: merk opslaan en gewoon starten.
      if ((await syncMerk(await maakSamenvatting(db, projectId, s))) === portaalMerk) await zetSyncMerk(db, projectId, portaalMerk);
      else alleenLezen = true;
    }
  }
  zetAlleenLezen(alleenLezen);

  let filterNaam: string | null = null;
  if (portaal.objectId != null) {
    const object = (s.objecten ?? []).find((o) => o && o.id === portaal.objectId);
    filterNaam = object ? String(object.naam || object.code || "") : "onbekend object";
    const objectIds = (await logboekObjectIdsVoorFilter(db, projectId, s, portaal.objectIdsBinnenFilter() ?? new Set())) ?? new Set<string>();
    zetPortaalFilter({ projectId, naam: filterNaam, objectIds });
  }

  zetPortaalModus(true);
  const bewaarder = maakBewaarder(portaal, db, projectId, {
    ...opties,
    naGeschreven: async (sam) => zetSyncMerk(db, projectId, await syncMerk(sam)),
  });
  await bewaarder.naStart();
  const start: PortaalStart = {
    projectId,
    projectNaam: String(s.project?.naam ?? ""),
    filterNaam,
    bewaarder,
    alleenLezen,
    async neemOver() {
      const actueel = await leesBron(portaal);
      await vervangRegistratiesUitPortaal(db, s, actueel);
      await zetSyncMerk(db, projectId, await syncMerk(actueel));
      start.alleenLezen = false;
      zetAlleenLezen(false);
    },
  };
  return start;
}
