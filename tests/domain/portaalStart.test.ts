import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { maakTestDb } from "@/db/test-db";
import type { Db } from "@/db/client";
import { registraties } from "@/db/schema";
import type { Portaal } from "@/portaal/portaalClient";
import { isAlleenLezen, isPortaalModus, zetAlleenLezen, zetPortaalFilter, zetPortaalModus } from "@/lib/portaalFilter";
import { actie } from "@/lib/acties";
import { hydrateerRegistraties, leesSyncMerk, syncMerk, zorgVoorPortaalProject } from "@/domain/portaalSync";
import { maakSamenvatting } from "@/domain/portaalSamenvatting";
import { leesBron, startInPortaal } from "../../browser/portaal";
import { maakStructuur, portaalVoor } from "./portaalHulp";

let db: Db;
let s: ReturnType<typeof maakStructuur>;

beforeEach(async () => {
  db = await maakTestDb();
  s = maakStructuur();
  zetPortaalFilter(null);
  zetPortaalModus(false);
  zetAlleenLezen(false);
});

const samPad = () => `projecten/${s.projectId}/samenvattingen/logboek`;
const staatPad = () => `projecten/${s.projectId}/appstaat/logboek`; // wijzer (Ruling 24)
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

// Eindreview item 2 (Ruling 23): een lokaal syncmerk per project voorkomt dat oude browsergegevens nieuwere
// portaalgegevens overschrijven.
describe("syncmerk: oude browsergegevens en nieuwere portaalgegevens", () => {
  const nieuwer = () => ({
    app: "logboek",
    bijgewerkt: "2026-12-08T09:00:00.000Z",
    registraties: [
      { nummer: "IS-0001", type: "issue", titel: "Sparing (opnieuw ingelezen)", status: "opgelost", datum: "2026-11-03", objectIds: [s.o.GVPK.id] },
      { nummer: "IS-0007", type: "issue", titel: "Nieuw in het portaal", status: "open", datum: "2026-12-01", objectIds: [s.o.GD.id] },
    ],
  });
  const nummers = async (projectId: string) =>
    (await db.select().from(registraties).where(eq(registraties.projectId, projectId))).map((r) => r.nummer).sort();

  it("ongewijzigd portaal (gelijk aan het merk): gewoon starten, niet alleen-lezen", async () => {
    const eerste = await portaalVoor(s, null, { [samPad()]: bron() });
    await startInPortaal(eerste.portaal, db);
    const tweede = await portaalVoor(s, null, { [samPad()]: eerste.docs.get(samPad()) });
    const start = await startInPortaal(tweede.portaal, db);
    expect(start.alleenLezen).toBe(false);
    expect(isAlleenLezen()).toBe(false);
  });

  it("nieuwere portaalgegevens: niets schrijven, alleen-lezen; overnemen vervangt de registraties en heft alleen-lezen op", async () => {
    const eerste = await portaalVoor(s, null, { [samPad()]: bron() });
    const s1 = await startInPortaal(eerste.portaal, db);
    expect(await nummers(s1.projectId)).toEqual(["IS-0001", "RV-0001", "WZ-0001"]);

    // Het portaal is intussen teruggezet (bijv. seed opnieuw ingelezen) of elders bijgewerkt.
    const tweede = await portaalVoor(s, null, { [samPad()]: nieuwer() });
    const voor = JSON.stringify([...tweede.docs]);
    const start = await startInPortaal(tweede.portaal, db, { wacht: 5 });
    expect(start.alleenLezen).toBe(true);
    expect(isAlleenLezen()).toBe(true);
    expect(JSON.stringify([...tweede.docs])).toBe(voor);
    start.bewaarder.plan();
    await new Promise((r) => setTimeout(r, 30));
    expect(await start.bewaarder.nu()).toBe(true);
    expect(JSON.stringify([...tweede.docs])).toBe(voor);
    // Wijzigen is uitgeschakeld.
    const res = await actie(async () => "gewijzigd");
    expect(res.ok).toBe(false);
    expect(await nummers(start.projectId)).toEqual(["IS-0001", "RV-0001", "WZ-0001"]);

    // "Gegevens uit het portaal overnemen"
    await start.neemOver();
    expect(isAlleenLezen()).toBe(false);
    expect(await nummers(start.projectId)).toEqual(["IS-0001", "IS-0007"]);
    const [is1] = await db.select().from(registraties).where(eq(registraties.nummer, "IS-0001"));
    expect(is1.status).toBe("opgelost");
    expect((await actie(async () => "ok")).ok).toBe(true);

    // Daarna is het merk bijgewerkt: een volgende start met hetzelfde portaal is gewoon.
    const derde = await portaalVoor(s, null, { [samPad()]: nieuwer() });
    expect((await startInPortaal(derde.portaal, db)).alleenLezen).toBe(false);
  });

  it("lokale registraties zonder merk (oudere versie) en een andere portaalsamenvatting: alleen-lezen", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    await hydrateerRegistraties(db, actor, projectId, bron() as Parameters<typeof hydrateerRegistraties>[3], s);
    const { portaal, docs } = await portaalVoor(s, null, { [samPad()]: nieuwer() });
    const voor = JSON.stringify([...docs]);
    const start = await startInPortaal(portaal, db);
    expect(start.alleenLezen).toBe(true);
    expect(JSON.stringify([...docs])).toBe(voor);
  });

  it("na een geslaagde opslag volgt het merk: een eigen wijziging maakt de volgende start niet alleen-lezen", async () => {
    const eerste = await portaalVoor(s, null, { [samPad()]: bron() });
    const s1 = await startInPortaal(eerste.portaal, db, { wacht: 5 });
    await db.update(registraties).set({ titel: "Lokaal gewijzigd" }).where(eq(registraties.nummer, "IS-0001"));
    expect(await s1.bewaarder.nu()).toBe(true);
    const opgeslagen = eerste.docs.get(samPad()) as ReturnType<typeof bron>;
    expect(opgeslagen.registraties.find((r) => r.nummer === "IS-0001")?.titel).toBe("Lokaal gewijzigd");
    const tweede = await portaalVoor(s, null, { [samPad()]: opgeslagen });
    expect((await startInPortaal(tweede.portaal, db)).alleenLezen).toBe(false);
  });

  it("deelschrijven: portaalsamenvatting is de eigen lokale data maar het merk is oud: gewoon starten en merk opslaan", async () => {
    const eerste = await portaalVoor(s, null, { [samPad()]: bron() });
    const s1 = await startInPortaal(eerste.portaal, db);
    // Lokale wijziging; samenvatting is naar het portaal geschreven, maar het merk is niet bijgewerkt.
    await db.update(registraties).set({ titel: "Lokaal gewijzigd" }).where(eq(registraties.nummer, "IS-0001"));
    const sam = await maakSamenvatting(db, s1.projectId, s);
    const oudMerk = await leesSyncMerk(db, s1.projectId);
    expect(oudMerk).not.toBe(await syncMerk(sam));
    const tweede = await portaalVoor(s, null, { [samPad()]: sam });
    const start = await startInPortaal(tweede.portaal, db);
    expect(start.alleenLezen).toBe(false);
    expect(isAlleenLezen()).toBe(false);
    expect(await leesSyncMerk(db, start.projectId)).toBe(await syncMerk(sam));
    const [is1] = await db.select().from(registraties).where(eq(registraties.nummer, "IS-0001"));
    expect(is1.titel).toBe("Lokaal gewijzigd");
  });

  it("lokale registraties zonder merk maar gelijk aan het portaal: gewoon starten en merk opslaan", async () => {
    const { projectId, actor } = await zorgVoorPortaalProject(db, s);
    await hydrateerRegistraties(db, actor, projectId, bron() as Parameters<typeof hydrateerRegistraties>[3], s);
    const sam = await maakSamenvatting(db, projectId, s);
    const { portaal } = await portaalVoor(s, null, { [samPad()]: sam });
    const start = await startInPortaal(portaal, db);
    expect(start.alleenLezen).toBe(false);
    expect(await leesSyncMerk(db, projectId)).toBe(await syncMerk(sam));
  });
});
