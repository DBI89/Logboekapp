// Handgeschreven typen bij de gevendorde portaalClient.js (DBI89/Projectportaal, src/client/portaalClient.js).
// Alleen wat het Ontwerp logboek gebruikt; velden die het portaal ook kent maar hier niet nodig zijn, zijn optioneel.

export type PortaalObject = {
  id: string;
  code: string;
  naam: string;
  niveau: number;
  objecttype?: string;
  toepassing?: string | null;
  locatie?: string | null;
  ouderId?: string | null;
  extern?: boolean;
  eigenaarOrganisatie?: string | null;
  uri?: string | null;
};

export type PortaalTeamlid = {
  id: string;
  naam: string;
  organisatie?: string;
  rol?: string;
  email?: string;
  /** Schema 2 (Projectorganisatie): '' is geen bevoegdheid. Ontbreekt in schema 1. */
  bevoegdheid?: "" | "ontwerpmanager" | "ontwerpleider" | "ontwerpcoordinator" | "teamlid";
  /** Schema 2: standaard true. */
  actief?: boolean;
};

export type Projectstructuur = {
  format: "projectstructuur";
  schemaVersion: number;
  projectId: string;
  project: { nummer: string; naam: string; opdrachtgever?: string; start?: string | null; eind?: string | null };
  fasen: string[];
  objecten: PortaalObject[];
  wbs: { id: string; niveau: number; code: string; naam: string; ouder: string | null; objectIds: string[] }[];
  team: PortaalTeamlid[];
  bijgewerkt?: string;
};

export type Portaal = {
  projectId: string;
  objectId: string | null;
  structuur: Projectstructuur;
  laadAppStaat(): Promise<string | null>;
  bewaarAppStaat(tekst: string): Promise<void>;
  bewaarSamenvatting(samenvatting: unknown): Promise<void>;
  /** De eigen samenvatting van deze app in het portaal, of null (ontbreekt of niet te lezen). */
  laadSamenvatting(): Promise<unknown>;
  objectIdsBinnenFilter(): Set<string> | null;
  wbsCodesBinnenFilter(): Set<string> | null;
  terugNaarPortaal(): void;
  /** De objecten van de structuur als OTL-csv (formaat Ontwerp logboek). */
  otlCsv(): string;
};

export function verbindPortaal(opties?: { app?: string; basis?: string }): Promise<Portaal | null>;
export function zetContext(ctx: { projectId: string; objectId?: string | null }): void;
export function contextHash(ctx: { projectId: string; objectId?: string | null }): string;
/** Context in sessionStorage of hash: vanuit het portaal geopend (ook als verbindPortaal null geeft). */
export function heeftPortaalContext(): boolean;
/** Melding over de pagina: "Projectportaal niet bereikbaar" met "← Portaal" en "Opnieuw proberen". */
export function toonPortaalOnbereikbaar(opties?: { basis?: string; opnieuw?: () => void }): HTMLElement;
export function naarScope(s: Projectstructuur): unknown;
