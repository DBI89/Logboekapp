import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { maakTestDb } from "@/db/test-db";
import type { Db } from "@/db/client";
import { fasen, gebruikers, objectImports, projecten, projectleden, raakvlakKanten, registraties, registratieKoppelingen } from "@/db/schema";
import { laadObjecten } from "@/domain/objecten";
import { maakRegistratie } from "@/domain/registraties";
import {
  hydrateerRegistraties,
  logboekObjectIdsVoorFilter,
  logboekProjectId,
  startPortaalProject,
  synchroniseerObjecten,
  zorgVoorPortaalProject,
} from "@/domain/portaalSync";
import { maakSamenvatting, type LogboekSamenvatting } from "@/domain/portaalSamenvatting";
import { maakStructuur, portaalVoor } from "./portaalHulp";

let db: Db;
let s: ReturnType<typeof maakStructuur>;

beforeEach(async () => {
  db = await maakTestDb();
  s = maakStructuur();
});

const perCode = async (projectId: string) => new Map((await laadObjecten(db, projectId)).map((o) => [o.code, o]));

function samenvattingMet3(): LogboekSamenvatting {
  return {
    app: "logboek",
    bijgewerkt: "2026-12-01T10:00:00.000Z",
    registraties: [
      { nummer: "IS-0003", type: "issue", titel: "Kabeltracé <b>onduidelijk</b>", status: "in_behandeling", datum: "2026-11-03", objectIds: [s.o.GVPK.id] },
      { nummer: "WZ-0001", type: "wijziging", titel: "Dompelpompen i.p.v. vijzel", status: "goedgekeurd", datum: "2026-10-15", objectIds: [s.o.GV.id, s.o.GVPI.id] },
      { nummer: "RV-0001", type: "raakvlak", titel: "Pompkelders afstemmen", status: "concept", datum: "2026-12-07", objectIds: [s.o.GVPK.id, s.o.GDPK.id] },
    ],
  };
}

describe("logboekProjectId", () => {
  it("houdt een UUID uit het portaal, maakt van een ander id steeds dezelfde UUID", () => {
    expect(logboekProjectId(s.projectId)).toBe(s.projectId);
    const a = logboekProjectId("p-000996");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(logboekProjectId("p-000996")).toBe(a);
    expect(logboekProjectId("p-000997")).not.toBe(a);
  });
});

describe("zorgVoorPortaalProject", () => {
  it("maakt het project met id, naam, nummer en fasen uit de structuur, en het team met rollen", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    expect(projectId).toBe(s.projectId);
    const [p] = await db.select().from(projecten).where(eq(projecten.id, projectId));
    expect(p).toMatchObject({ naam: "Van Boekel - Gemalen", nummer: "000996" });
    const fs = (await db.select().from(fasen).where(eq(fasen.projectId, projectId))).sort((a, b) => a.volgorde - b.volgorde);
    expect(fs.map((f) => f.code)).toEqual(["VO", "DO", "UO"]);
    expect(p.actieveFaseId).toBe(fs[0].id);
    const leden = await db
      .select({ naam: gebruikers.naam, email: gebruikers.email, rol: projectleden.rol, id: gebruikers.id })
      .from(projectleden)
      .innerJoin(gebruikers, eq(gebruikers.id, projectleden.gebruikerId))
      .where(eq(projectleden.projectId, projectId));
    expect(Object.fromEntries(leden.map((l) => [l.naam, l.rol]))).toEqual({
      "Anna de Vries": "teamlid",
      "Mark Jansen": "ontwerpleider",
      "Lotte Bos": "teamlid",
    });
    expect(actor.gebruikerId).toBe(leden.find((l) => l.naam === "Mark Jansen")!.id);

    // Tweede keer: zelfde project, naam bijgewerkt, ontbrekende fase erbij, geen dubbele leden.
    const s2 = { ...s, project: { ...s.project, naam: "Gemalen (nieuw)" }, fasen: ["VO", "DO", "UO", "Realisatie"] };
    await zorgVoorPortaalProject(db, s2);
    const [p2] = await db.select().from(projecten).where(eq(projecten.id, projectId));
    expect(p2.naam).toBe("Gemalen (nieuw)");
    expect(p2.actieveFaseId).toBe(fs[0].id);
    expect((await db.select().from(fasen).where(eq(fasen.projectId, projectId))).length).toBe(4);
    expect((await db.select().from(projectleden).where(eq(projectleden.projectId, projectId))).length).toBe(3);
  });

  it("zonder ontwerpleider in het team: een ontwerpleider voor het portaal; zonder fasen: SO t/m UO", async () => {
    const s2 = { ...s, team: [], fasen: [] };
    const { projectId, actor } = await zorgVoorPortaalProject(db, s2);
    const [lid] = await db.select().from(projectleden).where(eq(projectleden.gebruikerId, actor.gebruikerId));
    expect(lid.rol).toBe("ontwerpleider");
    const fs = (await db.select().from(fasen).where(eq(fasen.projectId, projectId))).sort((a, b) => a.volgorde - b.volgorde);
    expect(fs.map((f) => f.code)).toEqual(["SO", "VO", "DO", "UO"]);
  });
});

describe("synchroniseerObjecten", () => {
  it("sync van 5 objecten geeft 5 logboek-objecten met de juiste ouder; tweede sync met hernoemd object: zelfde id, nieuwe naam", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    const { portaal } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    const eerst = await perCode(projectId);
    expect([...eerst.keys()].sort()).toEqual(["GD", "GD.PK", "GV", "GV.PI", "GV.PK"]);
    const ouderCode = (code: string) => {
      const o = eerst.get(code)!;
      return o.ouderId ? [...eerst.values()].find((x) => x.id === o.ouderId)!.code : null;
    };
    expect(Object.fromEntries([...eerst.keys()].map((c) => [c, ouderCode(c)]))).toEqual({
      GV: null,
      "GV.PK": "GV",
      "GV.PI": "GV",
      GD: null,
      "GD.PK": "GD",
    });
    expect(eerst.get("GV.PK")!.naam).toBe("Pompkelder Voorofsepolder");

    s.o.GVPK.naam = "Pompkelder VOP";
    const { portaal: p2 } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, p2.otlCsv());
    const daarna = await perCode(projectId);
    expect(daarna.size).toBe(5);
    expect(daarna.get("GV.PK")!.id).toBe(eerst.get("GV.PK")!.id);
    expect(daarna.get("GV.PK")!.naam).toBe("Pompkelder VOP");
    expect(daarna.get("GV")!.id).toBe(eerst.get("GV")!.id);
  });

  it("zonder wijzigingen geen nieuwe import; een verdwenen object wordt inactief", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    const { portaal } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    expect((await db.select().from(objectImports).where(eq(objectImports.projectId, projectId))).length).toBe(1);

    s.objecten = s.objecten.filter((o) => o.code !== "GV.PI");
    const { portaal: p2 } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, p2.otlCsv());
    expect([...(await perCode(projectId)).keys()].sort()).toEqual(["GD", "GD.PK", "GV", "GV.PK"]);
  });

  it("een structuur die het logboek niet kan lezen geeft een duidelijke fout en wijzigt niets", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    await expect(synchroniseerObjecten(db, actor, projectId, "code;naam\nX;Y\n")).rejects.toThrow(/Objecten uit het portaal/);
    expect((await laadObjecten(db, projectId)).length).toBe(0);
  });
});

describe("hydrateerRegistraties", () => {
  it("hydrate uit een samenvatting met 3 registraties geeft 3 registraties; tweede keer niets extra", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    const { portaal } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    expect(await hydrateerRegistraties(db, actor, projectId, samenvattingMet3(), s)).toBe(3);
    const rijen = await db.select().from(registraties).where(eq(registraties.projectId, projectId));
    expect(rijen.map((r) => [r.nummer, r.type, r.status, r.titel]).sort()).toEqual([
      ["IS-0003", "issue", "in_behandeling", "Kabeltracé <b>onduidelijk</b>"],
      ["RV-0001", "raakvlak", "concept", "Pompkelders afstemmen"],
      ["WZ-0001", "wijziging", "goedgekeurd", "Dompelpompen i.p.v. vijzel"],
    ]);
    const codes = await perCode(projectId);
    const rv = rijen.find((r) => r.nummer === "RV-0001")!;
    const kanten = await db.select().from(raakvlakKanten).where(eq(raakvlakKanten.registratieId, rv.id));
    expect(kanten.map((k) => k.objectId).sort()).toEqual([codes.get("GV.PK")!.id, codes.get("GD.PK")!.id].sort());

    expect(await hydrateerRegistraties(db, actor, projectId, samenvattingMet3(), s)).toBe(0);
    expect((await db.select().from(registraties).where(eq(registraties.projectId, projectId))).length).toBe(3);

    // De nummering loopt door na de overgenomen nummers.
    const nieuw = await maakRegistratie(db, actor, { type: "issue", titel: "Nieuw", omschrijving: "", koppelingen: [] });
    expect(nieuw.nummer).toBe("IS-0004");
  });

  it("samenvatting na hydrate bevat dezelfde 3 registraties met dezelfde objectIds", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    const { portaal } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    const bron = samenvattingMet3();
    await hydrateerRegistraties(db, actor, projectId, bron, s);
    const sam = await maakSamenvatting(db, projectId, s, { nu: new Date("2026-12-08T09:00:00Z") });
    expect(sam.app).toBe("logboek");
    expect(sam.bijgewerkt).toBe("2026-12-08T09:00:00.000Z");
    const sorteer = (rs: LogboekSamenvatting["registraties"]) =>
      [...rs].map((r) => ({ ...r, objectIds: [...r.objectIds].sort() })).sort((a, b) => a.nummer.localeCompare(b.nummer));
    expect(sorteer(sam.registraties)).toEqual(sorteer(bron.registraties));
  });

  it("niets te doen zonder samenvatting of als het project al registraties heeft; onbekende objecten en types vallen weg", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    const { portaal } = await portaalVoor(s);
    await synchroniseerObjecten(db, actor, projectId, portaal.otlCsv());
    expect(await hydrateerRegistraties(db, actor, projectId, null, s)).toBe(0);
    const bron = samenvattingMet3();
    bron.registraties[0].objectIds.push("weg-id");
    (bron.registraties as unknown[]).push({ nummer: "XX-1", type: "melding", titel: "?", status: "nieuw", datum: "2026-01-01", objectIds: [] });
    expect(await hydrateerRegistraties(db, actor, projectId, bron, s)).toBe(3);
    const [is] = await db.select().from(registraties).where(eq(registraties.nummer, "IS-0003"));
    expect((await db.select().from(registratieKoppelingen).where(eq(registratieKoppelingen.registratieId, is.id))).length).toBe(1);
    expect(await hydrateerRegistraties(db, actor, projectId, samenvattingMet3(), s)).toBe(0);
  });
});

describe("startPortaalProject", () => {
  it("project, objecten en registraties in één keer; daarna alleen bijwerken", async () => {
    const { portaal } = await portaalVoor(s);
    const r = await startPortaalProject(db, s, portaal.otlCsv(), samenvattingMet3());
    expect(r).toMatchObject({ projectId: s.projectId, gehydrateerd: 3 });
    expect((await laadObjecten(db, s.projectId)).length).toBe(5);
    const r2 = await startPortaalProject(db, s, portaal.otlCsv(), samenvattingMet3());
    expect(r2.gehydrateerd).toBe(0);
  });

  it("mislukt de start (structuur niet te synchroniseren), dan blijft er niets half achter", async () => {
    s.objecten[1].niveau = 5;
    const { portaal } = await portaalVoor(s);
    await expect(startPortaalProject(db, s, portaal.otlCsv(), samenvattingMet3())).rejects.toThrow(/niveau 5/);
    expect(await db.select().from(projecten)).toEqual([]);
    expect(await db.select().from(registraties)).toEqual([]);
  });
});

describe("logboekObjectIdsVoorFilter", () => {
  it("portaal-objectIds binnen het filter worden logboek-objecten via de code", async () => {
    const { portaal } = await portaalVoor(s, s.o.GV.id);
    const { projectId } = await startPortaalProject(db, s, portaal.otlCsv(), null);
    const ids = await logboekObjectIdsVoorFilter(db, projectId, s, portaal.objectIdsBinnenFilter());
    const codes = await perCode(projectId);
    expect([...ids!].sort()).toEqual(["GV", "GV.PI", "GV.PK"].map((c) => codes.get(c)!.id).sort());
    expect(await logboekObjectIdsVoorFilter(db, projectId, s, null)).toBeNull();
  });
});
