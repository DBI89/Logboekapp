// Hulp voor de portaaltests: een projectstructuur met vijf objecten en een echt Portaal-object uit de gevendorde client,
// met een geheugenadapter (window.__portaalTestAdapter) en de context in een nagebootste sessionStorage.
import { randomUUID } from "node:crypto";
import { verbindPortaal, type Portaal, type Projectstructuur, type PortaalObject } from "@/portaal/portaalClient";

const obj = (code: string, naam: string, niveau: number, ouderId: string | null, objecttype = "Gemaal"): PortaalObject => ({
  id: randomUUID(),
  code,
  naam,
  niveau,
  objecttype,
  toepassing: null,
  locatie: null,
  ouderId,
  extern: false,
  eigenaarOrganisatie: null,
  uri: null,
});

/** Twee gemalen met elk onderdelen: GV (GV.PK, GV.PI) en GD (GD.PK). */
export function maakStructuur(): Projectstructuur & { o: Record<string, PortaalObject> } {
  const GV = obj("GV", "Gemaal Voorofsepolder", 0, null);
  const GVPK = obj("GV.PK", "Pompkelder Voorofsepolder", 1, GV.id, "Pompkelder");
  const GVPI = obj("GV.PI", "Pompinstallatie Voorofsepolder", 1, GV.id, "Pompinstallatie");
  const GD = obj("GD", "Gemaal Doespolder", 0, null);
  const GDPK = obj("GD.PK", "Pompkelder Doespolder", 1, GD.id, "Pompkelder");
  return {
    format: "projectstructuur",
    schemaVersion: 1,
    projectId: randomUUID(),
    project: { nummer: "000996", naam: "Van Boekel - Gemalen", opdrachtgever: "Waterschap", start: null, eind: null },
    fasen: ["VO", "DO", "UO"],
    objecten: [GV, GVPK, GVPI, GD, GDPK],
    wbs: [],
    team: [
      { id: "t1", naam: "Anna de Vries", organisatie: "Van Boekel", rol: "Projectleider", email: "anna@voorbeeld.nl" },
      { id: "t2", naam: "Mark Jansen", organisatie: "Nobleo", rol: "Ontwerpleider", email: "M.Jansen@voorbeeld.nl" },
      { id: "t3", naam: "Lotte Bos", organisatie: "Nobleo", rol: "Ontwerper" },
    ],
    bijgewerkt: "2026-12-08T00:00:00Z",
    o: { GV, GVPK, GVPI, GD, GDPK },
  };
}

/** Portaal-object uit de echte client, met de structuur in een geheugenadapter. */
export async function portaalVoor(
  structuur: Projectstructuur,
  objectId: string | null = null,
  extra: Record<string, unknown> = {},
): Promise<{ portaal: Portaal; docs: Map<string, unknown> }> {
  const { o: _o, ...s } = structuur as Projectstructuur & { o?: unknown };
  const docs = new Map<string, unknown>([[`projecten/${s.projectId}`, JSON.parse(JSON.stringify(s))], ...Object.entries(extra)]);
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = {
    __portaalTestAdapter: {
      lees: async (p: string) => (docs.has(p) ? JSON.parse(JSON.stringify(docs.get(p))) : null),
      schrijf: async (p: string, d: unknown) => void docs.set(p, JSON.parse(JSON.stringify(d))),
      verwijder: async (p: string) => void docs.delete(p),
      lijst: async (c: string) =>
        [...docs.keys()]
          .filter((k) => k.startsWith(c + "/") && k.split("/").length === c.split("/").length + 1)
          .map((k) => ({ id: k.split("/").pop()!, data: docs.get(k) })),
    },
  };
  const ctx = JSON.stringify({ projectId: s.projectId, objectId });
  g.sessionStorage = { getItem: () => ctx, setItem: () => {} };
  try {
    const portaal = await verbindPortaal({ app: "logboek", basis: "../../index.html" });
    if (!portaal) throw new Error("geen portaal");
    return { portaal, docs };
  } finally {
    delete g.window;
    delete g.sessionStorage;
  }
}
