/** Tabellen met filteren en sorteren vanuit de kolomkop, zoals in de volledige app. */
import { filterEnSorteer, uniekeWaarden, LEEG, type TabelRij } from "@/lib/tabelfilter";
import { S, h, $, TABELLEN, herteken, type Kol } from "./kern";

export function tabel(
  id: string,
  kols: Kol[],
  rijen: (TabelRij & { klasse?: string })[],
  opties: { open?: string | null; act: string; leeg: string },
) {
  TABELLEN[id] = { kols, rijen };
  const filters = S.filters[id] ?? {};
  const sort = S.sortering[id];
  const zicht = filterEnSorteer(rijen, filters, sort) as (TabelRij & { klasse?: string })[];
  const actief = Object.entries(filters).filter(([, f]) => f.tekst?.trim() || f.waarden?.length).length;
  const kop = kols
    .map((k) => {
      const f = filters[k.sleutel];
      const aan = !!(f?.tekst?.trim() || f?.waarden?.length);
      const pijl = sort?.sleutel === k.sleutel ? (sort.richting === "op" ? " ↑" : " ↓") : "";
      return `<th${k.breed ? ' class="breed"' : ""}><button type="button" class="th-btn${aan ? " aan" : ""}" data-act="filter" data-tabel="${h(id)}" data-kol="${h(k.sleutel)}">${h(k.kop)}${pijl}<span class="fi" aria-hidden="true">${aan ? "▼" : "▾"}</span></button></th>`;
    })
    .join("");
  const body = zicht.length
    ? zicht
        .map(
          (r) =>
            `<tr class="click${r.id === opties.open ? " cur" : ""}${r.klasse ? ` ${r.klasse}` : ""}" data-act="${h(opties.act)}" data-id="${h(r.id)}">${kols
              .map((k) => `<td class="${k.mono ? "mono nowrap" : ""}${k.breed ? " breed" : ""}">${h(r.waarden[k.sleutel] ?? "")}</td>`)
              .join("")}</tr>`,
        )
        .join("")
    : `<tr><td colspan="${kols.length}" class="leeg">${h(rijen.length ? "Geen rijen binnen dit filter." : opties.leeg)}</td></tr>`;
  return `<div class="card table-wrap"><table class="list" data-tabel="${h(id)}"><thead><tr>${kop}</tr></thead><tbody>${body}</tbody></table></div>
  <div class="tabel-voet"><span>${zicht.length} van ${rijen.length}</span>${actief || sort ? `<button type="button" class="link sm" data-act="filters-wissen" data-tabel="${h(id)}">Filters en sortering wissen</button>` : ""}</div>`;
}

// ---------- Filtermenu ----------

let pop: { tabel: string; kol: string } | null = null;

export function sluitFilter() {
  pop = null;
  $("#pop")?.remove();
}

export function openFilter(knop: HTMLElement) {
  const tabelId = knop.dataset.tabel!;
  const kol = knop.dataset.kol!;
  if (pop && pop.tabel === tabelId && pop.kol === kol) return sluitFilter();
  sluitFilter();
  pop = { tabel: tabelId, kol };
  const el = document.createElement("div");
  el.id = "pop";
  el.className = "pop card";
  document.body.append(el);
  tekenFilter();
  const r = knop.getBoundingClientRect();
  const breedte = 260;
  el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - breedte - 8))}px`;
  el.style.top = `${Math.min(r.bottom + 4, window.innerHeight - 120)}px`;
  el.querySelector<HTMLInputElement>("input[data-pop-tekst]")?.focus();
}

function tekenFilter() {
  const el = $("#pop");
  if (!el || !pop) return;
  const t = TABELLEN[pop.tabel];
  if (!t) return sluitFilter();
  const f = S.filters[pop.tabel]?.[pop.kol] ?? {};
  // Waarden binnen de overige filters, zodat de lijst bruikbaar blijft.
  const overige = Object.fromEntries(Object.entries(S.filters[pop.tabel] ?? {}).filter(([k]) => k !== pop!.kol));
  const waarden = uniekeWaarden(filterEnSorteer(t.rijen, overige), pop.kol);
  const gekozen = new Set(f.waarden ?? []);
  el.innerHTML = `<div class="pop-sort"><button type="button" class="btn sm" data-act="pop-sort" data-richting="op">Sorteer A → Z</button><button type="button" class="btn sm" data-act="pop-sort" data-richting="af">Z → A</button></div>
    <input type="search" placeholder="Bevat tekst…" value="${h(f.tekst ?? "")}" data-pop-tekst>
    <div class="pop-lijst">${waarden
      .map((w) => `<label><input type="checkbox" data-pop-waarde="${h(w)}"${gekozen.has(w) ? " checked" : ""}> ${w === LEEG ? "<i>(leeg)</i>" : h(w)}</label>`)
      .join("")}</div>
    <div class="pop-voet"><button type="button" class="link sm" data-act="pop-wis">Filter wissen</button><button type="button" class="btn sm" data-act="pop-sluit">Sluiten</button></div>`;
}

function zetFilter(wijzig: (f: { tekst?: string; waarden?: string[] }) => void) {
  if (!pop) return;
  const alle = (S.filters[pop.tabel] ??= {});
  const f = (alle[pop.kol] ??= {});
  wijzig(f);
  if (!f.tekst?.trim() && !f.waarden?.length) delete alle[pop.kol];
  herteken();
}

export function filterActie(act: string, el: HTMLElement) {
  if (!pop) return false;
  if (act === "pop-sort") {
    S.sortering[pop.tabel] = { sleutel: pop.kol, richting: el.dataset.richting as "op" | "af" };
    sluitFilter();
    herteken();
  } else if (act === "pop-wis") {
    zetFilter((f) => {
      f.tekst = "";
      f.waarden = [];
    });
    tekenFilter();
  } else if (act === "pop-sluit") sluitFilter();
  else return false;
  return true;
}

export function filterInvoer(el: HTMLElement) {
  if (!pop) return;
  if (el.matches("[data-pop-tekst]")) zetFilter((f) => (f.tekst = (el as HTMLInputElement).value));
  else if (el.matches("[data-pop-waarde]")) {
    const gekozen = [...document.querySelectorAll<HTMLInputElement>("#pop [data-pop-waarde]")].filter((i) => i.checked).map((i) => i.dataset.popWaarde!);
    zetFilter((f) => (f.waarden = gekozen));
  }
}

export function wisFilters(tabelId: string) {
  delete S.filters[tabelId];
  delete S.sortering[tabelId];
  herteken();
}

/** De rijen zoals ze nu gefilterd en gesorteerd op het scherm staan (voor de Excel-export). */
export function zichtbareRijen(tabelId: string) {
  const t = TABELLEN[tabelId];
  return t ? { kols: t.kols, rijen: filterEnSorteer(t.rijen, S.filters[tabelId] ?? {}, S.sortering[tabelId]) } : null;
}
