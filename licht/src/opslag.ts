/**
 * Bestand openen en opslaan zoals de Ontwerpregie-, Planning- en Kostenvoortgang-app:
 * in Edge/Chrome (los geopend) direct naar het bestand terugschrijven; binnen een link via een download.
 */
type Handle = FileSystemFileHandle & { requestPermission?: (o: { mode: string }) => Promise<string> };
type Downloads = { save: (r: { filename: string; data: Blob }) => Promise<unknown> };
type W = Window & {
  showOpenFilePicker?: (o: unknown) => Promise<Handle[]>;
  showSaveFilePicker?: (o: unknown) => Promise<Handle>;
  claude?: { use?: (n: string) => Promise<unknown> };
};
const w = window as W;

export const TYPES = [{ description: "Ontwerp logboek", accept: { "application/json": [".logboek.json", ".json"] } }];

const inFrame = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};
export const kanDirectSchrijven = () => typeof w.showOpenFilePicker === "function" && !inFrame();

let downloads: Promise<Downloads | null> | null = null;
function haalDownloads() {
  downloads ??= w.claude?.use ? (w.claude.use("downloads").catch(() => null) as Promise<Downloads | null>) : Promise.resolve(null);
  return downloads;
}

/** Biedt een bestand aan als download (via de artifact-viewer als die er is). */
export async function bewaarAlsDownload(naam: string, data: Blob): Promise<"opgeslagen" | "geannuleerd"> {
  const d = await haalDownloads();
  if (d) {
    try {
      await d.save({ filename: naam, data });
      return "opgeslagen";
    } catch (e) {
      if ((e as { code?: string }).code === "declined") return "geannuleerd";
      throw new Error(`Downloaden kan hier niet (${(e as { code?: string }).code ?? (e as Error).message}).`);
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = naam.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2010-\u2015]/g, "-").replace(/[^\x20-\x7e]/g, "");
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return "opgeslagen";
}

export async function kiesBestand(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const i = document.createElement("input");
    i.type = "file";
    i.accept = accept;
    i.onchange = () => resolve(i.files?.[0] ?? null);
    i.addEventListener("cancel", () => resolve(null));
    i.click();
  });
}

export async function openProjectbestand(): Promise<{ tekst: string; naam: string; handle: Handle | null } | null> {
  if (kanDirectSchrijven()) {
    const [h] = await w.showOpenFilePicker!({ types: TYPES });
    await h.requestPermission?.({ mode: "readwrite" });
    return { tekst: await (await h.getFile()).text(), naam: h.name, handle: h };
  }
  const f = await kiesBestand(".json,application/json");
  return f ? { tekst: await f.text(), naam: f.name, handle: null } : null;
}

export async function kiesOpslaglocatie(voorstel: string): Promise<Handle> {
  return w.showSaveFilePicker!({ suggestedName: voorstel, types: TYPES });
}

export async function schrijfNaar(handle: Handle, tekst: string) {
  const s = await handle.createWritable();
  await s.write(tekst);
  await s.close();
}

export function lees<T>(sleutel: string): T | null {
  try {
    const v = localStorage.getItem(sleutel);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
export function schrijf(sleutel: string, waarde: unknown) {
  try {
    localStorage.setItem(sleutel, JSON.stringify(waarde));
  } catch {
    /* browseropslag niet beschikbaar */
  }
}
export function wis(sleutel: string) {
  try {
    localStorage.removeItem(sleutel);
  } catch {
    /* niets */
  }
}
