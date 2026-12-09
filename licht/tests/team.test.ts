// Team en bevoegdheden: de rol ontwerpmanager in het model en het team uit Projectorganisatie (portaalstructuur
// schema 2, team[].bevoegdheid en team[].actief).
import { describe, it, expect } from "vitest";
import type { Projectstructuur } from "@/portaal/portaalClient";
import * as m from "../src/model";
import * as P from "../src/portaal";
import { basis } from "./hulp";

describe("rol ontwerpmanager", () => {
  const metManager = () => {
    const b = basis();
    const om = m.voegToeAanTeam(b.p, b.ol, { naam: "Eva", rol: "ontwerpmanager" });
    return { ...b, om };
  };

  it("label Ontwerpmanager; kan ook buiten het portaal gekozen worden", () => {
    expect(m.ROL_LABEL).toEqual({ teamlid: "Teamlid", ontwerpcoordinator: "Ontwerpcoördinator", ontwerpleider: "Ontwerpleider", ontwerpmanager: "Ontwerpmanager" });
    const { p, om } = metManager();
    expect(m.rolVan(p, om)).toBe("ontwerpmanager");
  });

  it("heeft de rechten van een ontwerpleider: beoordelen, goedkeuren, team, delegeren, fase starten", () => {
    const { p, om, oc, tl } = metManager();
    expect(m.isOntwerpleider(p, om)).toBe(true);
    expect(m.magBeoordelen(p, om)).toBe(true);
    const mel = m.meld(p, tl, { titel: "Sparing", omschrijving: "Sparing ontbreekt", objecten: [] });
    m.zetOm(p, om, mel.id, [{ type: "wijziging" }]);
    const r = p.registraties.at(-1)!;
    expect(m.magGoedkeuren(p, om, { ...r, door: tl })).toEqual({ ok: true });
    const nieuw = m.voegToeAanTeam(p, om, { naam: "Kees", rol: "teamlid" });
    m.wijzigRol(p, om, nieuw, "ontwerpcoordinator");
    m.delegeer(p, om, oc, true);
    expect(p.delegaties).toContain(oc);
    m.startFase(p, om, "DO", []);
    expect(p.actieveFase).toBe("DO");
  });

  it("telt mee als leiding: de laatste ontwerpleider mag teamlid worden als er een ontwerpmanager is", () => {
    const { p, ol, om } = metManager();
    m.wijzigRol(p, om, ol, "teamlid");
    expect(m.rolVan(p, ol)).toBe("teamlid");
    expect(() => m.wijzigRol(p, om, om, "teamlid")).toThrow("minstens één ontwerpleider of ontwerpmanager");
  });
});

// ---------- Team uit het portaal ----------

const s2 = (team: Record<string, unknown>[]): Projectstructuur =>
  ({
    format: "projectstructuur", schemaVersion: 2, projectId: "p-1",
    project: { nummer: "000996", naam: "Gemalen" }, fasen: ["VO", "DO"], objecten: [], wbs: [],
    team,
  }) as unknown as Projectstructuur;

const TEAM = [
  { id: "t1", naam: "Anna de Vries", rol: "Opdrachtgever", bevoegdheid: "" },
  { id: "t2", naam: "Mark Jansen", rol: "Constructeur", bevoegdheid: "ontwerpleider" },
  { id: "t3", naam: "Eva Smit", rol: "Manager", bevoegdheid: "ontwerpmanager" },
  { id: "t4", naam: "Lisa Bos", rol: "Ontwerpleider", bevoegdheid: "ontwerpcoordinator" },
  { id: "t5", naam: "Kees Mol", rol: "Tekenaar", bevoegdheid: "teamlid", actief: false },
];

describe("team uit het portaal (bevoegdheden)", () => {
  it("rol uit de bevoegdheid, niet uit de vrije rol; '' telt als teamlid zonder bevoegdheid", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    expect(p.team).toEqual([
      { id: "t1", naam: "Anna de Vries", rol: "teamlid", bevoegdheid: "" },
      { id: "t2", naam: "Mark Jansen", rol: "ontwerpleider", bevoegdheid: "ontwerpleider" },
      { id: "t3", naam: "Eva Smit", rol: "ontwerpmanager", bevoegdheid: "ontwerpmanager" },
      { id: "t4", naam: "Lisa Bos", rol: "ontwerpcoordinator", bevoegdheid: "ontwerpcoordinator" },
      { id: "t5", naam: "Kees Mol", rol: "teamlid", bevoegdheid: "teamlid", actief: false },
    ]);
  });

  it("bij elke start bijgewerkt op portaal-id: naam en rol", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    P.koppelPortaal(p, s2([{ ...TEAM[1], naam: "Mark J. Jansen", bevoegdheid: "teamlid" }, { ...TEAM[2], bevoegdheid: "ontwerpleider" }]));
    expect(m.persoon(p, "t2")).toMatchObject({ naam: "Mark J. Jansen", rol: "teamlid", bevoegdheid: "teamlid" });
    expect(m.persoon(p, "t3")).toMatchObject({ rol: "ontwerpleider" });
  });

  it("zonder bevoegdheid (oude structuur): terugval op de vrije rol", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    P.koppelPortaal(p, s2([{ id: "t2", naam: "Mark Jansen", rol: "Constructeur" }, { id: "t4", naam: "Lisa Bos", rol: "Ontwerpleider" }, { id: "t6", naam: "Piet", rol: "BIM-coördinator" }]));
    expect(m.persoon(p, "t2")).toEqual({ id: "t2", naam: "Mark Jansen", rol: "teamlid" });
    expect(m.persoon(p, "t4")).toEqual({ id: "t4", naam: "Lisa Bos", rol: "ontwerpleider" });
    expect(m.persoon(p, "t6")).toEqual({ id: "t6", naam: "Piet", rol: "ontwerpcoordinator" });
  });

  it("nieuwe leden komen erbij; verdwenen en niet-actieve leden worden inactief, niet verwijderd", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    P.koppelPortaal(p, s2([TEAM[1], TEAM[2], { ...TEAM[3], actief: false }, { id: "t6", naam: "Nieuw Lid", bevoegdheid: "teamlid" }]));
    expect(p.team.map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4", "t5", "t6"]);
    expect(m.persoon(p, "t1")!.actief).toBe(false);
    expect(m.persoon(p, "t4")!.actief).toBe(false);
    expect(m.persoon(p, "t6")).toEqual({ id: "t6", naam: "Nieuw Lid", rol: "teamlid", bevoegdheid: "teamlid" });
    // Terug in het portaal en weer actief: weer actief.
    P.koppelPortaal(p, s2(TEAM.map((t) => ({ ...t, actief: true }))));
    expect(m.persoon(p, "t1")!.actief).toBeUndefined();
    expect(m.persoon(p, "t5")!.actief).toBeUndefined();
  });

  it("lokale leden die niet in het portaal staan worden inactief", () => {
    const p = m.nieuwProject({ naam: "x", nummer: "1" }, "Lokaal");
    const lokaal = p.team[0].id;
    P.koppelPortaal(p, s2(TEAM));
    expect(m.persoon(p, lokaal)).toMatchObject({ naam: "Lokaal", actief: false });
  });

  it("delegaties blijven lokaal; een delegatie vervalt als de coördinator geen coördinator meer is", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    m.delegeer(p, "t2", "t4", true);
    P.koppelPortaal(p, s2(TEAM));
    expect(p.delegaties).toEqual(["t4"]);
    P.koppelPortaal(p, s2(TEAM.map((t) => (t.id === "t4" ? { ...t, bevoegdheid: "teamlid" } : t))));
    expect(p.delegaties).toEqual([]);
  });

  it("kiesbaar voor 'Ik ben': actief en met een bevoegdheid", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    expect(m.kiesbaar(p).map((t) => t.id)).toEqual(["t2", "t3", "t4"]);
    expect(m.magKiezen(p, "t1")).toBe(false);
    expect(m.magKiezen(p, "t5")).toBe(false);
    expect(m.magKiezen(p, "weg")).toBe(false);
    expect(m.magKiezen(p, "t3")).toBe(true);
    // Lokaal team (zonder portaal): iedereen kiesbaar.
    const { p: lokaal } = basis();
    expect(m.kiesbaar(lokaal)).toHaveLength(lokaal.team.length);
  });

  it("bevoegdheidslabel: naam van de bevoegdheid, '' is geen bevoegdheid", () => {
    const p = P.projectUitStructuur(s2(TEAM));
    expect(m.bevoegdheidLabel(m.persoon(p, "t3")!)).toBe("Ontwerpmanager");
    expect(m.bevoegdheidLabel(m.persoon(p, "t4")!)).toBe("Ontwerpcoördinator");
    expect(m.bevoegdheidLabel(m.persoon(p, "t1")!)).toBe("Geen bevoegdheid");
  });
});

describe("plaatshouder-ontwerpleider", () => {
  const ph = (p: m.Project) => m.persoon(p, "portaal-ontwerpleider");

  it("niet als het portaalteam een ontwerpleider of een ontwerpmanager heeft", () => {
    expect(ph(P.projectUitStructuur(s2(TEAM)))).toBeUndefined();
    expect(ph(P.projectUitStructuur(s2([TEAM[0], TEAM[2]])))).toBeUndefined();
    expect(ph(P.projectUitStructuur(s2([TEAM[0], TEAM[1]])))).toBeUndefined();
  });

  it("wel zonder ontwerpleider en ontwerpmanager (ook als die alleen inactief zijn); weer weg zodra er een is", () => {
    const p = P.projectUitStructuur(s2([TEAM[0], TEAM[3], { ...TEAM[2], actief: false }]));
    expect(ph(p)).toEqual({ id: "portaal-ontwerpleider", naam: "Ontwerpleider (portaal)", rol: "ontwerpleider" });
    expect(P.ontwerpleider(p)).toBe("portaal-ontwerpleider");
    P.koppelPortaal(p, s2(TEAM));
    expect(ph(p)!.actief).toBe(false);
    expect(["t2", "t3"]).toContain(P.ontwerpleider(p)); // een actieve ontwerpleider of ontwerpmanager
    expect(m.kiesbaar(p).map((t) => t.id)).not.toContain("portaal-ontwerpleider");
  });
});
