import { SO_CSV, DO_CSV } from "@/seed/data/csv";
import { parseObjectCsv } from "@/domain/csv";
import { nieuwProject, voegToeAanTeam, importeerObjecten, type Project } from "../src/model";

/** Voert een wijziging uit op een kopie; bij een fout blijft het origineel ongewijzigd (zoals in de app). */
export function doe<T>(p: Project, fn: (k: Project) => T): T {
  const kopie = structuredClone(p);
  const r = fn(kopie);
  Object.assign(p, kopie);
  return r;
}

export function basis(structuur: "so" | "do" = "do") {
  const p = nieuwProject({ naam: "Viaduct Noord", nummer: "P-1" }, "Sanne");
  const ol = p.team[0].id;
  const oc = voegToeAanTeam(p, ol, { naam: "Joris", rol: "ontwerpcoordinator" });
  const tl = voegToeAanTeam(p, ol, { naam: "Fatma", rol: "teamlid" });
  const tl2 = voegToeAanTeam(p, ol, { naam: "Pieter", rol: "teamlid" });
  p.actieveFase = "VO";
  importeerObjecten(p, ol, structuur === "so" ? "SO" : "DO", "test", parseObjectCsv(structuur === "so" ? SO_CSV : DO_CSV).regels);
  return { p, ol, oc, tl, tl2 };
}
