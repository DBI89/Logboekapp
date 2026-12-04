import Papa from "papaparse";

/** Pure CSV-parsers voor de objectstructuur en de documentenlijst (gedeeld door de volledige en de lichte app). */

export type ImportRegel = {
  code: string;
  naam: string;
  niveau: 0 | 1 | 2 | 3;
  objecttype: string;
  toepassing: string | null;
  locatie: string | null;
  ouderCode: string | null;
  extern: boolean;
  eigenaarOrganisatie: string | null;
};

export const KOLOMMEN = [
  "code",
  "naam",
  "niveau",
  "objecttype",
  "toepassing",
  "locatie",
  "ouder_code",
  "extern",
  "eigenaar_organisatie",
] as const;

const leegNaarNull = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

export function parseObjectCsv(tekst: string): { regels: ImportRegel[]; fouten: string[] } {
  const res = Papa.parse<Record<string, string>>(tekst.replace(/^﻿/, "").trim(), {
    header: true,
    delimiter: ";",
    skipEmptyLines: true,
  });
  const kop = res.meta.fields ?? [];
  if (KOLOMMEN.some((k, i) => kop[i] !== k))
    return { regels: [], fouten: [`Kopregel moet zijn: ${KOLOMMEN.join(";")}`] };

  const fouten: string[] = [];
  const regels: (ImportRegel & { regel: number })[] = [];
  const gezien = new Set<string>();
  res.data.forEach((r, i) => {
    const regel = i + 2;
    const code = (r.code ?? "").trim();
    const niveau = Number(r.niveau);
    if (!code || !(r.naam ?? "").trim()) return void fouten.push(`Regel ${regel}: code en naam zijn verplicht`);
    if (gezien.has(code)) return void fouten.push(`Regel ${regel}: dubbele code "${code}"`);
    gezien.add(code);
    if (!Number.isInteger(niveau) || niveau < 0) return void fouten.push(`Regel ${regel}: ongeldig niveau`);
    if (niveau > 3) return void fouten.push(`Regel ${regel}: niveau ${niveau} wordt niet ondersteund (alleen 0–3)`);
    regels.push({
      regel,
      code,
      naam: r.naam.trim(),
      niveau: niveau as ImportRegel["niveau"],
      objecttype: (r.objecttype ?? "").trim(),
      toepassing: leegNaarNull(r.toepassing),
      locatie: leegNaarNull(r.locatie),
      ouderCode: leegNaarNull(r.ouder_code),
      extern: (r.extern ?? "").trim().toLowerCase() === "ja",
      eigenaarOrganisatie: leegNaarNull(r.eigenaar_organisatie),
    });
  });

  const perCode = new Map(regels.map((r) => [r.code, r]));
  for (const r of regels) {
    if (r.niveau === 0) {
      if (r.ouderCode) fouten.push(`Regel ${r.regel}: niveau 0 heeft geen bovenliggend object`);
      continue;
    }
    if (!r.ouderCode) {
      fouten.push(`Regel ${r.regel}: ouder_code ontbreekt`);
      continue;
    }
    const ouder = perCode.get(r.ouderCode);
    if (!ouder) fouten.push(`Regel ${r.regel}: onbekende ouder_code "${r.ouderCode}"`);
    else if (ouder.niveau !== r.niveau - 1)
      fouten.push(`Regel ${r.regel}: niveau ${r.niveau} kan niet direct onder niveau ${ouder.niveau}`);
  }
  return { regels: regels.map(({ regel: _r, ...rest }) => rest), fouten };
}

export type DocumentRegel = { nummer: string; titel: string; discipline: string; revisie: string; status: string; fase: string; objecten: string[] };

export const DOCUMENT_KOLOMMEN = ["nummer", "titel", "discipline", "revisie", "status", "fase", "objecten"] as const;

export function parseDocumentCsv(tekst: string): { regels: DocumentRegel[]; fouten: string[] } {
  const res = Papa.parse<Record<string, string>>(tekst.replace(/^﻿/, "").trim(), { header: true, delimiter: ";", skipEmptyLines: true });
  const kop = res.meta.fields ?? [];
  if (DOCUMENT_KOLOMMEN.some((k, i) => kop[i] !== k)) return { regels: [], fouten: [`Kopregel moet zijn: ${DOCUMENT_KOLOMMEN.join(";")}`] };
  const regels: DocumentRegel[] = [];
  const fouten: string[] = [];
  const gezien = new Set<string>();
  res.data.forEach((r, i) => {
    const regel = i + 2;
    const nummer = (r.nummer ?? "").trim();
    if (!nummer || !(r.titel ?? "").trim()) return void fouten.push(`Regel ${regel}: nummer en titel zijn verplicht`);
    if (gezien.has(nummer)) return void fouten.push(`Regel ${regel}: dubbel documentnummer "${nummer}"`);
    gezien.add(nummer);
    regels.push({
      nummer,
      titel: r.titel.trim(),
      discipline: (r.discipline ?? "").trim(),
      revisie: (r.revisie ?? "").trim() || "0",
      status: (r.status ?? "").trim() || "concept",
      fase: (r.fase ?? "").trim().toUpperCase(),
      objecten: (r.objecten ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    });
  });
  return { regels, fouten };
}

