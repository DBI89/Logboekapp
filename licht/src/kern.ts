/**
 * Kern van de lichte app: toestand, ongedaan maken, opslaan, meldingen en dialogen.
 * Elke handeling draait via doe() op een kopie van het project; alleen bij succes wordt de kopie bewaard.
 */
import * as m from "./model";
import type { Filters, Sortering, TabelRij } from "@/lib/tabelfilter";
import { schrijf, lees, schrijfNaar } from "./opslag";
import type { PortaalFilter } from "./portaal";

type Handle = FileSystemFileHandle;

export const S = {
  p: null as m.Project | null,
  ik: "",
  undo: [] as string[],
  redo: [] as string[],
  handle: null as Handle | null,
  bestandsnaam: "",
  gewijzigd: false,
  opgeslagenOp: null as Date | null,
  tab: "project",
  open: {} as Record<string, string | null>,
  filters: {} as Record<string, Filters>,
  sortering: {} as Record<string, Sortering | undefined>,
  correctie: false,
  object: null as string | null,
  onderliggend: true,
  objectFase: "" as string,
  dicht: new Set<string>(),
  document: null as string | null,
  inboxAlle: false,
  /** In het Projectportaal: geen browserkopie, geen projectbestand; opslaan via het portaal. Gaat aan vóór laadProject. */
  portaalModus: false,
  /** Alleen lezen (de appstaat in het portaal is niet te lezen): geen wijzigingen, niets opslaan. */
  alleenLezen: false,
  /** Filter op het object waarmee de app vanuit het portaal is geopend (met alles eronder); null = geen filter. */
  portaalFilter: null as PortaalFilter | null,
};

export const BACKUP = "ontwerp-logboek:backup";
export const ikSleutel = (p: m.Project) => `ontwerp-logboek:ik:${p.meta.nummer || p.meta.naam}`;

// ---------- Hulpjes voor HTML ----------

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const h = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
export const datum = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("nl-NL") : "");
export const datumTijd = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("nl-NL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);

/** Bestandsnaam zonder tekens waar browsers bij downloaden over struikelen (zoals een gedachtestreepje). */
export const veiligeNaam = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();

export function bestandsnaamVoor(p: m.Project) {
  const basis = veiligeNaam([p.meta.nummer, p.meta.naam].filter(Boolean).join(" ")) || "project";
  return `${basis}.logboek.json`;
}

// ---------- Melding onderin ----------

let toastTimer = 0;
export function toast(tekst: string, fout = false) {
  const t = $("#toast")!;
  t.textContent = tekst;
  t.classList.toggle("fout", fout);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), fout ? 6000 : 2800);
}

export function foutTekst(e: unknown): string {
  const z = e as { name?: string; issues?: { path: (string | number)[]; message: string }[] };
  if (z?.name === "ZodError" && z.issues) return `Ongeldige invoer: ${z.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join(", ")}`;
  return (e as Error)?.message || String(e);
}

// ---------- Wijzigen, ongedaan maken, bewaren ----------

let teken: () => void = () => {};
export const zetTekenaar = (f: () => void) => (teken = f);
export const herteken = () => teken();

/** Voert een handeling uit op een kopie; bij een fout blijft alles zoals het was. */
export function doe<T>(fn: (p: m.Project) => T, gelukt?: string | ((r: T) => string)): T | undefined {
  if (!S.p) return undefined;
  if (S.alleenLezen) {
    toast(ALLEEN_LEZEN, true);
    return undefined;
  }
  const kopie = structuredClone(S.p);
  let uit: T;
  try {
    uit = fn(kopie);
  } catch (e) {
    toast(foutTekst(e), true);
    return undefined;
  }
  S.undo.push(m.schrijfProject(S.p));
  if (S.undo.length > 60) S.undo.shift();
  S.redo = [];
  S.p = kopie;
  naWijziging();
  if (gelukt) toast(typeof gelukt === "function" ? gelukt(uit) : gelukt);
  return uit;
}

export const ALLEEN_LEZEN = "Alleen lezen: wijzigen is uitgeschakeld.";

export function ongedaan(terug: boolean) {
  if (!S.p) return;
  if (S.alleenLezen) return toast(ALLEEN_LEZEN, true);
  const van = terug ? S.undo : S.redo;
  const naar = terug ? S.redo : S.undo;
  const vorige = van.pop();
  if (!vorige) return;
  naar.push(m.schrijfProject(S.p));
  S.p = m.leesProject(vorige);
  naWijziging();
  toast(terug ? "Ongedaan gemaakt" : "Opnieuw uitgevoerd");
}

let schrijfTimer = 0;
let portaalOpslag: () => void = () => {};
/** In het portaal: wat er na elke wijziging moet gebeuren (bewaren met debounce). */
export const zetPortaalOpslag = (f: () => void) => (portaalOpslag = f);

function naWijziging() {
  S.gewijzigd = true;
  if (S.portaalModus) {
    portaalOpslag();
    herteken();
    return;
  }
  bewaarBackup();
  if (S.handle) {
    clearTimeout(schrijfTimer);
    schrijfTimer = window.setTimeout(() => void schrijfBestand(), 500);
  }
  herteken();
}

export function bewaarBackup() {
  if (S.portaalModus) return; // in het portaal nooit een browserkopie
  if (S.p) schrijf(BACKUP, { tekst: m.schrijfProject(S.p), bestandsnaam: S.bestandsnaam, op: new Date().toISOString() });
}

export async function schrijfBestand() {
  if (!S.p || !S.handle || S.portaalModus) return;
  try {
    await schrijfNaar(S.handle, m.schrijfProject(S.p));
    S.gewijzigd = false;
    S.opgeslagenOp = new Date();
  } catch (e) {
    toast(`Opslaan in het bestand mislukt: ${foutTekst(e)}`, true);
  }
  herteken();
}

export function laadProject(p: m.Project, bestandsnaam: string, handle: Handle | null, gewijzigd: boolean) {
  S.p = p;
  S.bestandsnaam = bestandsnaam;
  S.handle = handle;
  S.gewijzigd = gewijzigd;
  S.opgeslagenOp = null;
  S.undo = [];
  S.redo = [];
  S.open = {};
  S.filters = {};
  S.sortering = {};
  S.object = null;
  S.document = null;
  S.correctie = false;
  S.tab = "project";
  const ik = lees<string>(ikSleutel(p));
  S.ik = ik && m.magKiezen(p, ik) ? ik : "";
  bewaarBackup();
}

// ---------- Tabellen met filters in de kolomkop ----------

export type Kol = { sleutel: string; kop: string; mono?: boolean; breed?: boolean };
export const TABELLEN: Record<string, { kols: Kol[]; rijen: TabelRij[] }> = {};

// ---------- Dialoog ----------

let lopend: ((fd: FormData | null) => void) | null = null;

/**
 * Toont een formulier in de dialoog. `controle` kan een fouttekst teruggeven; dan blijft de dialoog open.
 * Geeft de ingevulde velden terug, of null bij annuleren.
 */
export function vraag(
  titel: string,
  inhoud: string,
  opties: { ok?: string; annuleer?: string | false; breed?: boolean; gevaar?: boolean; controle?: (fd: FormData) => string | null | void } = {},
): Promise<FormData | null> {
  const d = $<HTMLDialogElement>("#dialog")!;
  lopend?.(null);
  d.classList.toggle("breed", !!opties.breed);
  d.innerHTML = `<form method="dialog" novalidate>
    <div class="d-head">${h(titel)}</div>
    <div class="d-body">${inhoud}<p class="d-fout" hidden></p></div>
    <div class="d-foot">${opties.annuleer === false ? "" : `<button type="button" class="btn" value="annuleer" data-dlg="annuleer">${h(opties.annuleer ?? "Annuleren")}</button>`}<button class="btn ${opties.gevaar ? "danger" : "primary"}" value="ok">${h(opties.ok ?? "Opslaan")}</button></div>
  </form>`;
  const form = d.querySelector("form")!;
  return new Promise((resolve) => {
    const klaar = (fd: FormData | null) => {
      lopend = null;
      if (d.open) d.close();
      resolve(fd);
    };
    lopend = klaar;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const fout = opties.controle?.(fd);
      if (fout) {
        const p = form.querySelector<HTMLElement>(".d-fout")!;
        p.textContent = fout;
        p.hidden = false;
        return;
      }
      klaar(fd);
    });
    form.querySelector('[data-dlg="annuleer"]')?.addEventListener("click", () => klaar(null));
    d.onclose = () => lopend === klaar && klaar(null);
    d.showModal();
    form.querySelector<HTMLElement>("[autofocus], input:not([type=hidden]), select, textarea")?.focus();
  });
}

export const bevestig = (titel: string, tekst: string, ok = "Doorgaan", gevaar = false) =>
  vraag(titel, `<p>${tekst}</p>`, { ok, gevaar }).then((fd) => fd !== null);

/** Losse dialoog met eigen knoppen (bijvoorbeeld het importscherm). */
export function toonDialoog(html: string, breed = true) {
  const d = $<HTMLDialogElement>("#dialog")!;
  lopend?.(null);
  d.classList.toggle("breed", breed);
  d.innerHTML = html;
  d.onclose = null;
  if (!d.open) d.showModal();
}
export const sluitDialoog = () => {
  const d = $<HTMLDialogElement>("#dialog")!;
  if (d.open) d.close();
};

// ---------- Objectkiezer (chips + zoekveld) ----------

export function kiezer(naam: string, gekozen: string[], label = "Objecten") {
  return `<div class="kiezer" data-naam="${h(naam)}"><span class="lbl">${h(label)}</span>
    <div class="chips">${gekozen.map((c) => chip(c)).join("")}</div>
    <div class="row-inline"><input list="dl-objecten" placeholder="Typ code of naam" data-kiezer-invoer><button type="button" class="btn sm" data-act="kiezer-plus">Toevoegen</button></div>
    <input type="hidden" name="${h(naam)}" value="${h(gekozen.join(","))}"></div>`;
}
export const chip = (code: string) => {
  const o = S.p && m.object(S.p, code);
  return `<span class="chip" data-code="${h(code)}" title="${h(o?.naam ?? "")}"><span class="mono">${h(code)}</span> ${h(o?.naam ?? "")} <button type="button" class="x" data-act="kiezer-weg" aria-label="Verwijderen">×</button></span>`;
};
/** Onder het portaalfilter: het filterobject als voorstel voor een nieuwe registratie of melding. */
export const filterVoorstel = () => {
  const c = S.portaalFilter?.code;
  return c && S.p && m.object(S.p, c)?.actief ? [c] : [];
};
export const codes = (fd: FormData, naam = "objecten") =>
  String(fd.get(naam) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Zoekt bij getypte tekst het bedoelde object: exacte code, of één object waarvan code+naam de tekst bevat. */
export function vindObject(tekst: string): string | null {
  if (!S.p) return null;
  const t = tekst.trim().toLowerCase();
  if (!t) return null;
  const actief = m.actieveObjecten(S.p).filter((o) => o.niveau <= 3);
  const exact = actief.find((o) => o.code.toLowerCase() === t || `${o.code} — ${o.naam}`.toLowerCase() === t);
  if (exact) return exact.code;
  const treffers = actief.filter((o) => `${o.code} ${o.naam} ${o.locatie ?? ""}`.toLowerCase().includes(t));
  return treffers.length === 1 ? treffers[0].code : null;
}

export function kiezerToevoegen(knop: HTMLElement) {
  const k = knop.closest<HTMLElement>(".kiezer")!;
  const invoer = k.querySelector<HTMLInputElement>("[data-kiezer-invoer]")!;
  const code = vindObject(invoer.value);
  if (!code) {
    toast(invoer.value.trim() ? "Geen (uniek) object gevonden; typ de code of kies uit de lijst" : "Typ eerst een code of naam", true);
    return;
  }
  const verborgen = k.querySelector<HTMLInputElement>('input[type="hidden"]')!;
  const lijst = verborgen.value ? verborgen.value.split(",") : [];
  if (!lijst.includes(code)) {
    lijst.push(code);
    verborgen.value = lijst.join(",");
    k.querySelector(".chips")!.insertAdjacentHTML("beforeend", chip(code));
  }
  invoer.value = "";
  invoer.focus();
}
export function kiezerWeg(knop: HTMLElement) {
  const k = knop.closest<HTMLElement>(".kiezer")!;
  const c = knop.closest<HTMLElement>(".chip")!;
  const verborgen = k.querySelector<HTMLInputElement>('input[type="hidden"]')!;
  verborgen.value = verborgen.value
    .split(",")
    .filter((x) => x && x !== c.dataset.code)
    .join(",");
  c.remove();
}
