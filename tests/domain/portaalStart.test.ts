import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { maakTestDb } from "@/db/test-db";
import type { Db } from "@/db/client";
import { registraties } from "@/db/schema";
import type { Portaal } from "@/portaal/portaalClient";
import { isPortaalModus, zetPortaalFilter, zetPortaalModus } from "@/lib/portaalFilter";
import { leesBron, startInPortaal } from "../../browser/portaal";
import { maakStructuur, portaalVoor } from "./portaalHulp";

let db: Db;
let s: ReturnType<typeof maakStructuur>;

beforeEach(async () => {
  db = await maakTestDb();
  s = maakStructuur();
  zetPortaalFilter(null);
  zetPortaalModus(false);
});

const samPad = () => `projecten/${s.projectId}/samenvattingen/logboek`;
const staatPad = () => `projecten/${s.projectId}/appstaat/logboek-0`;
const bron = () => ({
  app: "logboek",
  bijgewerkt: "2026-12-01T10:00:00.000Z",
  registraties: [
    { nummer: "IS-0001", type: "issue", titel: "Sparing", status: "open", datum: "2026-11-03", objectIds: [s.o.GVPK.id] },
    { nummer: "WZ-0001", type: "wijziging", titel: "Pompen", status: "concept", datum: "2026-10-15", objectIds: [s.o.GV.id, s.o.GVPI.id] },
    { nummer: "RV-0001", type: "raakvlak", titel: "Kelders", status: "concept", datum: "2026-12-07", objectIds: [s.o.GVPK.id, s.o.GDPK.id] },
  ],
});

describe("leesBron", () => {
  it("leest eerst portaal.laadSamenvatting() (als methode aangeroepen), dan de appstaat", async () => {
    const sam = bron();
    const portaal = {
      eigen: sam,
      laadSamenvatting(this: { eigen: unknown }) {
        return Promise.resolve(this.eigen);
      },
      laadAppStaat: () => Promise.resolve(JSON.stringify({ app: "logboek", registraties: [] })),
    } as unknown as Portaal;
    expect(await leesBron(portaal)).toBe(sam);
    const zonder = { laadSamenvatting: async () => null, laadAppStaat: async () => JSON.stringify(sam) } as unknown as Portaal;
    expect(await leesBron(zonder)).toEqual(sam);
  });
});

describe("startInPortaal", () => {
  it("geseede samenvatting zonder appstaat: registraties worden overgenomen, opgeslagen samenvatting gelijk", async () => {
    const { portaal, docs } = await portaalVoor(s, null, { [samPad()]: bron() });
    const start = await startInPortaal(portaal, db);
    const rijen = await db.select().from(registraties).where(eq(registraties.projectId, start.projectId));
    expect(rijen.map((r) => r.nummer).sort()).toEqual(["IS-0001", "RV-0001", "WZ-0001"]);
    const opgeslagen = docs.get(samPad()) as ReturnType<typeof bron>;
    const norm = (rs: ReturnType<typeof bron>["registraties"]) =>
      rs.map((r) => ({ ...r, objectIds: [...r.objectIds].sort() })).sort((a, b) => a.nummer.localeCompare(b.nummer));
    expect(norm(opgeslagen.registraties)).toEqual(norm(bron().registraties));
    expect(isPortaalModus()).toBe(true);
  });

  it("geen samenvatting in het portaal en een lege database: de start schrijft niets", async () => {
    const { portaal, docs } = await portaalVoor(s);
    const voor = JSON.stringify([...docs]);
    const start = await startInPortaal(portaal, db, { wacht: 5 });
    expect(JSON.stringify([...docs])).toBe(voor);
    // Verversen zonder echte wijziging schrijft ook niets.
    start.bewaarder.plan();
    await new Promise((r) => setTimeout(r, 30));
    await start.bewaarder.nu();
    expect(JSON.stringify([...docs])).toBe(voor);
    expect(docs.has(staatPad())).toBe(false);
  });

  it("een geseede samenvatting die niet over te nemen is wordt nooit leeg overschreven", async () => {
    const kapot = { ...bron(), registraties: bron().registraties.map((r) => ({ ...r, type: "onbekend" })) };
    const { portaal, docs } = await portaalVoor(s, null, { [samPad()]: kapot });
    await startInPortaal(portaal, db);
    expect(docs.get(samPad())).toEqual(kapot);
  });
});
