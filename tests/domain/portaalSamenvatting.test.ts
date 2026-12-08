import { describe, it, expect, beforeEach } from "vitest";
import { maakTestDb } from "@/db/test-db";
import type { Db } from "@/db/client";
import { registraties } from "@/db/schema";
import { maakRegistratie } from "@/domain/registraties";
import { maakRaakvlak } from "@/domain/raakvlakken";
import { startPortaalProject } from "@/domain/portaalSync";
import { datumVan, maakSamenvatting, typeVoorPortaal } from "@/domain/portaalSamenvatting";
import { objectIdVanCode } from "@/domain/objecten";
import { SOORTEN } from "@/lib/soorten";
import { maakStructuur, portaalVoor } from "./portaalHulp";

let db: Db;
let s: ReturnType<typeof maakStructuur>;
let projectId: string;
let actor: { projectId: string; gebruikerId: string };

beforeEach(async () => {
  db = await maakTestDb();
  s = maakStructuur();
  const { portaal } = await portaalVoor(s);
  ({ projectId, actor } = await startPortaalProject(db, s, portaal.otlCsv(), null));
});

const id = (code: string) => objectIdVanCode(db, projectId, code);

describe("maakSamenvatting (formaat logboek uit docs/samenvattingen.md van het portaal)", () => {
  it("lege samenvatting voor een project zonder registraties", async () => {
    const sam = await maakSamenvatting(db, projectId, s, { nu: new Date("2026-12-08T09:30:00Z") });
    expect(sam).toEqual({ app: "logboek", bijgewerkt: "2026-12-08T09:30:00.000Z", registraties: [] });
  });

  it("registraties met nummer, type, titel, status, datum (YYYY-MM-DD) en portaal-objectIds, op nummer gesorteerd", async () => {
    await maakRegistratie(db, actor, {
      type: "ontwerpkeuze",
      titel: "Keuze <i>dompelpompen</i>",
      omschrijving: "",
      koppelingen: [{ soort: "exemplaar", objectId: await id("GV.PI") }, { soort: "exemplaar", objectId: await id("GV") }],
    });
    await maakRegistratie(db, actor, {
      type: "afwijking",
      titel: "Typekoppeling",
      omschrijving: "",
      koppelingen: [{ soort: "type", objecttype: "Pompkelder", toepassing: null, bereikObjectId: null }],
    });
    await maakRaakvlak(db, actor, { titel: "Kelders", omschrijving: "", objectIds: [await id("GV.PK"), await id("GD.PK")], details: {} });
    const sam = await maakSamenvatting(db, projectId, s);
    expect(Object.keys(sam).sort()).toEqual(["app", "bijgewerkt", "registraties"]);
    expect(new Date(sam.bijgewerkt).toISOString()).toBe(sam.bijgewerkt);
    expect(sam.registraties.map((r) => r.nummer)).toEqual(["AF-0001", "OK-0001", "RV-0001"]);
    const ok = sam.registraties[1];
    expect(Object.keys(ok).sort()).toEqual(["datum", "nummer", "objectIds", "status", "titel", "type"]);
    expect(ok).toMatchObject({ type: "ontwerpkeuze", titel: "Keuze <i>dompelpompen</i>", status: "concept" });
    expect(ok.datum).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ok.objectIds).toEqual([s.o.GVPI.id, s.o.GV.id]);
    // Alleen exemplaarkoppelingen (registratieKoppelingen.objectId) tellen; een typekoppeling geeft geen objectId.
    expect(sam.registraties[0].objectIds).toEqual([]);
    expect(sam.registraties[2].objectIds.sort()).toEqual([s.o.GVPK.id, s.o.GDPK.id].sort());
  });

  it("een object dat niet (meer) in de structuur staat valt weg uit objectIds", async () => {
    await maakRegistratie(db, actor, { type: "issue", titel: "X", omschrijving: "", koppelingen: [{ soort: "exemplaar", objectId: await id("GD") }] });
    const zonderGD = { ...s, objecten: s.objecten.filter((o) => o.code !== "GD" && o.code !== "GD.PK") };
    const sam = await maakSamenvatting(db, projectId, zonderGD);
    expect(sam.registraties[0].objectIds).toEqual([]);
  });

  it("alleen registraties van dit project", async () => {
    const ander = maakStructuur();
    const { portaal } = await portaalVoor(ander);
    const a = await startPortaalProject(db, ander, portaal.otlCsv(), null);
    await maakRegistratie(db, a.actor, { type: "issue", titel: "Ander project", omschrijving: "", koppelingen: [] });
    expect((await maakSamenvatting(db, projectId, s)).registraties).toEqual([]);
    expect((await db.select().from(registraties)).length).toBe(1);
  });
});

describe("typeVoorPortaal en datumVan", () => {
  it("elke soort van het logboek heeft een portaaltype (1-op-1)", () => {
    expect(SOORTEN.map((x) => typeVoorPortaal(x.type))).toEqual(["issue", "afwijking", "wijziging", "ontwerpkeuze", "raakvlak"]);
    expect(typeVoorPortaal("melding")).toBeNull();
  });

  it("datum is de lokale kalenderdag", () => {
    expect(datumVan(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(datumVan(new Date(2026, 11, 8, 0, 1))).toBe("2026-12-08");
  });
});
