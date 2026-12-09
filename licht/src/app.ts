/** Lichte HTML-versie van het Ontwerp logboek: schil, bestanden, project, inbox, objecten, documenten en import. */
import * as XLSX from "xlsx";
import * as m from "./model";
import { maakVoorbeeld } from "./voorbeeld";
import { parseObjectCsv, parseDocumentCsv, type ImportRegel, type DocumentRegel } from "@/domain/csv";
import { SO_CSV, DO_CSV } from "@/seed/data/csv";
import { DOCUMENTEN_CSV } from "@/seed/data/documenten";
import { STATUS_LABEL, TYPE_LABEL, TYPE_MEERVOUD, BRON_LABEL } from "@/domain/labels";
import {
  S, h, $, datum, datumTijd, doe, toast, vraag, bevestig, kiezer, codes, ongedaan, laadProject, schrijfBestand, bewaarBackup,
  zetTekenaar, herteken, toonDialoog, sluitDialoog, kiezerToevoegen, kiezerWeg, bestandsnaamVoor, foutTekst, ikSleutel, BACKUP,
  zetPortaalOpslag, filterVoorstel,
} from "./kern";
import { tabel, openFilter, sluitFilter, filterActie, filterInvoer, wisFilters, zichtbareRijen } from "./tabel";
import * as R from "./registraties";
import { bewaarAlsDownload, kanDirectSchrijven, openProjectbestand, kiesOpslaglocatie, kiesBestand, lees, schrijf } from "./opslag";
import LOGO from "./logo.txt";
import { verbindPortaal, heeftPortaalContext, toonPortaalOnbereikbaar, type Portaal } from "@/portaal/portaalClient";
import { PORTAAL_OPTIES, laadUitPortaal, filterVoor, maakBewaarder, objectenBinnenFilter, type Bewaarder } from "./portaal";

const TABS: { id: string; label: string }[] = [
  { id: "project", label: "Project" },
  { id: "inbox", label: "Inbox" },
  ...(["issue", "afwijking", "wijziging", "ontwerpkeuze", "raakvlak"] as m.RegistratieType[]).map((t) => ({ id: t, label: t === "raakvlak" ? "Raakvlakken" : TYPE_MEERVOUD[t] })),
  { id: "objecten", label: "Objecten" },
  { id: "documenten", label: "Documenten" },
];

// ---------- Schil ----------

function tekenSchil() {
  document.getElementById("app")!.innerHTML = `<header class="top">
    <div class="brand"><img src="${LOGO}" alt="Nobleo bouw &amp; infra"><div><b>Ontwerp<span>logboek</span> · <span id="project-name" style="color:#fff"></span></b><small id="file-state"></small></div></div>
    <nav class="tabs" role="tablist" id="tabs"></nav>
    <div class="actions">
      <button class="btn" data-act="portaal-terug" title="Terug naar het Projectportaal" hidden>← Portaal</button>
      <label class="ik" title="Als wie werk je? (om de rollen te testen)"><span>Ik ben</span><select id="ik" data-change="ik"></select></label>
      <button class="btn" data-act="undo" title="Ongedaan maken (Ctrl+Z)">↶</button><button class="btn" data-act="redo" title="Opnieuw (Ctrl+Y)">↷</button>
      <button class="btn" data-act="nieuw">Nieuw</button><button class="btn" data-act="openen">Openen</button><button class="btn" data-act="opslaan">Opslaan</button>
      <button class="btn primary" data-act="importeren">Importeren</button>
    </div></header>
    <div id="banner" hidden></div>
    <div id="portaalfilter"></div>
    <main><div class="wrap" id="view"></div></main>
    <datalist id="dl-objecten"></datalist>
    <dialog id="dialog"></dialog>`;
}

let vorigeDatalist = "";
function teken() {
  const p = S.p;
  $("#project-name")!.textContent = p ? p.meta.naam : "Geen project";
  $("#file-state")!.textContent = S.portaalModus
    ? portaalStatus()
    : !p
    ? "Geen bestand geopend"
    : S.handle
      ? S.gewijzigd
        ? `${S.bestandsnaam} · opslaan…`
        : `${S.bestandsnaam} · opgeslagen${S.opgeslagenOp ? ` om ${S.opgeslagenOp.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}` : ""}`
      : S.gewijzigd
        ? `${S.bestandsnaam} · niet opgeslagen wijzigingen (kopie in deze browser)`
        : S.bestandsnaam;
  const nieuw = p ? p.meldingen.filter((x) => x.status === "nieuw").length : 0;
  $("#tabs")!.innerHTML = p
    ? TABS.map((t) => `<button class="tab${S.tab === t.id ? " on" : ""}" role="tab" data-act="tab" data-tab="${t.id}">${h(t.label)}${t.id === "inbox" && nieuw ? ` <span class="count new">${nieuw}</span>` : ""}</button>`).join("")
    : "";
  const ik = $<HTMLSelectElement>("#ik")!;
  ik.closest("label")!.hidden = !p;
  if (p) ik.innerHTML = `${S.ik ? "" : '<option value="">Kies…</option>'}${ikOpties(p, S.ik)}`;
  for (const [act, uit] of [["undo", !S.undo.length || S.alleenLezen], ["redo", !S.redo.length || S.alleenLezen], ["opslaan", !p], ["importeren", !p || S.alleenLezen]] as const)
    ($(`.top [data-act="${act}"]`) as HTMLButtonElement).disabled = uit;
  // In het portaal: geen eigen bestanden (projectbestand, nieuw, openen), wel terug naar het portaal.
  for (const act of ["nieuw", "openen", "opslaan"]) ($(`.top [data-act="${act}"]`) as HTMLElement).hidden = S.portaalModus;
  ($('.top [data-act="portaal-terug"]') as HTMLElement).hidden = !PT.portaal;
  tekenPortaalBalken();
  if (p) {
    const dl = m.actieveObjecten(p).filter((o) => o.niveau <= 3).map((o) => `<option value="${h(o.code)}">${h(o.naam)}</option>`).join("");
    if (dl !== vorigeDatalist) $("#dl-objecten")!.innerHTML = vorigeDatalist = dl;
  }
  const view = $("#view")!;
  if (!p) view.innerHTML = S.portaalModus ? `<div class="empty-state card"><b>Projectportaal</b>${PT.onbereikbaar ? "Het Projectportaal is niet bereikbaar; er is niets geladen." : "Het logboek wordt uit het Projectportaal geladen…"}</div>` : leegScherm();
  else if (!S.ik) view.innerHTML = `<div class="empty-state card"><b>Wie ben je?</b>Kies rechtsboven als wie je werkt.</div>`;
  else {
    const scherm: Record<string, () => string> = { project: projectScherm, inbox: inboxScherm, objecten: objectenScherm, documenten: documentenScherm };
    view.innerHTML = scherm[S.tab]?.() ?? R.overzicht(S.tab as m.RegistratieType);
  }
}

function leegScherm() {
  const b = lees<{ tekst: string; bestandsnaam: string; op: string }>(BACKUP);
  let backup = "";
  if (b) {
    try {
      const p = m.leesProject(b.tekst);
      backup = `<div class="card herstel"><div><b>Laatst gewerkt aan: ${h(p.meta.naam)}</b><small>Kopie in deze browser van ${h(datumTijd(b.op))}${b.bestandsnaam ? ` · ${h(b.bestandsnaam)}` : ""}</small></div><button class="btn primary" data-act="herstel">Verder werken</button></div>`;
    } catch {
      /* kapotte kopie negeren */
    }
  }
  return `<div class="welkom">
    <div class="page-head hero"><div><h1>Ontwerp logboek</h1><div class="sub">Issues, afwijkingen, wijzigingen, ontwerpkeuzes en raakvlakafspraken, gekoppeld aan de objectstructuur (OTL). Lichte versie om de functies te testen.</div></div></div>
    ${backup}
    <div class="grid-cards">
      <button class="card keuze" data-act="nieuw"><b>Nieuw project</b><span>Begin met een leeg logboek en importeer daarna de objectstructuur.</span></button>
      <button class="card keuze" data-act="openen"><b>Project openen</b><span>Open een <span class="mono">.logboek.json</span>-bestand van de projectschijf of SharePoint.</span></button>
      <button class="card keuze" data-act="voorbeeld"><b>Voorbeeldproject</b><span>Viaduct Noord (fictief) met team, objecten, registraties en documenten.</span></button>
    </div>
    <p class="hint">Alles staat in één projectbestand. ${kanDirectSchrijven() ? "In Edge en Chrome schrijft de app wijzigingen direct terug naar dat bestand." : "Opslaan levert een download op; open dit bestand los in Edge of Chrome om direct naar het bestand terug te schrijven."} Tussentijds bewaart de browser een kopie.</p>
  </div>`;
}

// ---------- Project ----------

function projectScherm() {
  const p = S.p!;
  const ol = m.isOntwerpleider(p, S.ik);
  // In het portaal komen team en bevoegdheden uit Projectorganisatie: hier alleen delegeren.
  const beheer = ol && !S.portaalModus;
  const w = m.mijnWerk(p, S.ik);
  const sig = m.signalen(p);
  const regLink = (r: m.Registratie) => `<button class="link" data-act="ga-naar" data-id="${h(r.id)}"><span class="mono">${h(r.nummer)}</span> ${h(r.titel)}</button>`;
  const groep = (titel: string, items: string[]) => (items.length ? `<div class="werk-groep"><div class="label">${h(titel)} <span class="count">${items.length}</span></div><ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul></div>` : "");
  const werk = [
    groep("Goedkeuren", w.goedkeuren.map(regLink)),
    groep("Eindoordeel raakvlak", w.eindoordeel.map(regLink)),
    groep(
      "Jouw akkoord op raakvlakken",
      w.akkoord.map(
        (a) =>
          `${regLink(a.registratie)} <small class="muted">kant ${h(a.registratie.kanten[a.index].object)}</small> <button class="btn sm good" data-act="${a.stap === "afstemmen" ? "kant-afgestemd" : "kant-verwerkt"}" data-id="${h(a.registratie.id)}" data-index="${a.index}">${a.stap === "afstemmen" ? "Afgestemd" : "Verwerkt"}</button>`,
      ),
    ),
    groep("Goedgekeurd, nog verwerken", w.nietVerwerkt.map(regLink)),
    groep("Jij bent eigenaar", w.eigenaar.map((r) => `${regLink(r)} <span class="pill st-${h(r.status)}">${h(STATUS_LABEL[r.status])}</span>`)),
    groep("Meldingen beoordelen", w.meldingen.map((x) => `<button class="link" data-act="open-melding" data-id="${h(x.id)}"><span class="mono">${h(x.nummer)}</span> ${h(x.titel)}</button>`)),
  ].join("");
  const fasen = p.fasen
    .map((f) => {
      const i = p.fasen.indexOf(f);
      const cur = p.fasen.indexOf(p.actieveFase);
      return `<span class="phase${i < cur ? " done" : i === cur ? " cur" : ""}">${h(f)}</span>`;
    })
    .join("");
  const volgende = p.fasen[p.fasen.indexOf(p.actieveFase) + 1];
  return `<div class="page-head"><div><h1>${h(p.meta.naam)}</h1><div class="sub">${h([p.meta.nummer, p.meta.opdrachtgever].filter(Boolean).join(" · "))} · actieve fase <b>${h(p.actieveFase)}</b> · jij bent ${h(m.ROL_LABEL[m.rolVan(p, S.ik)!])}</div></div></div>
  <div class="pj-cols">
    <div class="stack">
      ${sig.length ? `<div class="card pad"><div class="label">Signalen</div><ul class="signalen">${sig.map((s) => `<li><button class="link" data-act="tab" data-tab="${h(s.tab)}">${h(s.tekst)}</button></li>`).join("")}</ul></div>` : ""}
      <div class="card pad"><div class="label">Mijn werk</div>${werk || '<p class="muted">Niets dat op jou wacht.</p>'}</div>
      <div class="card pad"><div class="label">Tellingen</div><div class="stats">${(["issue", "afwijking", "wijziging", "ontwerpkeuze", "raakvlak"] as m.RegistratieType[])
        .map((t) => `<button class="stat" data-act="tab" data-tab="${t}"><b>${p.registraties.filter((r) => r.type === t && r.fase === p.actieveFase).length}</b><span>${h(TYPE_MEERVOUD[t])}</span></button>`)
        .join("")}</div><p class="hint">Aantal registraties in fase ${h(p.actieveFase)}.</p></div>
    </div>
    <div class="stack">
      <div class="card pad"><div class="label">Projectgegevens</div>
        <form data-form="project" class="pj-form">
          <label>Projectnaam<input name="naam" value="${h(p.meta.naam)}"${ol && !S.portaalModus ? "" : " disabled"}></label>
          <label>Projectnummer<input name="nummer" value="${h(p.meta.nummer)}"${ol && !S.portaalModus ? "" : " disabled"}></label>
          ${S.portaalModus ? '<p class="hint">Projectnaam en -nummer worden beheerd in het Projectportaal.</p>' : ""}
          <label>Opdrachtgever<input name="opdrachtgever" value="${h(p.meta.opdrachtgever ?? "")}"${ol ? "" : " disabled"}></label>
          <label>Signaal inbox na (werkdagen)<input type="number" min="1" name="drempel" value="${p.inboxDrempel}"${ol ? "" : " disabled"}></label>
          ${ol ? '<div><button class="btn sm primary">Opslaan</button></div>' : ""}
        </form></div>
      <div class="card pad"><div class="label">Fasen</div><div class="phases">${fasen}</div>
        ${ol && volgende ? `<button class="btn sm" data-act="start-fase" data-fase="${h(volgende)}">Fase ${h(volgende)} starten</button>` : ""}
        <p class="hint">Registraties blijven in hun fase. Bij de start van een nieuwe fase beslis je per open issue: meenemen of laten vervallen.</p></div>
      <div class="card pad"><div class="label">Team en rollen</div>
        <table class="list compact"><thead><tr><th>Naam</th><th>Rol</th><th>Delegatie</th></tr></thead><tbody>${p.team
          .filter((t) => t.actief !== false || p.delegaties.includes(t.id))
          .map(
            (t) => `<tr><td>${h(t.naam)}</td><td>${
              beheer
                ? `<select data-change="rol" data-id="${h(t.id)}">${Object.entries(m.ROL_LABEL).map(([k, l]) => `<option value="${k}"${t.rol === k ? " selected" : ""}>${l}</option>`).join("")}</select>`
                : h(m.bevoegdheidLabel(t))
            }</td><td>${
              t.rol === "ontwerpcoordinator"
                ? ol
                  ? `<label class="check-rij"><input type="checkbox" data-change="delegatie" data-id="${h(t.id)}"${p.delegaties.includes(t.id) ? " checked" : ""}> mag goedkeuren</label>`
                  : p.delegaties.includes(t.id) ? "mag goedkeuren" : "–"
                : ""
            }</td></tr>`,
          )
          .join("")}</tbody></table>
        ${beheer ? `<form data-form="teamlid" class="row-inline team-add"><input name="naam" placeholder="Naam nieuw teamlid"><select name="rol">${Object.entries(m.ROL_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select><button class="btn sm">Toevoegen</button></form>` : ""}
        ${S.portaalModus ? '<p class="hint">Team en bevoegdheden worden beheerd in Projectorganisatie (Projectportaal). Delegeren kan hier.</p>' : ""}
        <p class="hint">De ontwerpleider of ontwerpmanager keurt goed; een ontwerpcoördinator alleen met delegatie. Niemand keurt zijn eigen registratie goed.</p></div>
      <details class="card pad"><summary class="label">Projectlogboek (${p.logboek.length})</summary><ul class="tijdlijn">${[...p.logboek]
        .reverse()
        .slice(0, 30)
        .map((g) => `<li><small>${h(datumTijd(g.op))} · ${h(m.naamVan(p, g.door))}</small>${h(g.actie)}${g.info ? `: ${h(g.info)}` : ""}</li>`)
        .join("")}</ul></details>
    </div>
  </div>`;
}

async function startFase(fase: string) {
  const p = S.p!;
  const open = m.openIssuesActieveFase(p);
  const fd = await vraag(
    `Fase ${fase} starten`,
    `<p>De actieve fase wordt <b>${h(fase)}</b>. Registraties van ${h(p.actieveFase)} blijven in ${h(p.actieveFase)}.</p>${
      open.length
        ? `<div class="lbl">Open issues van ${h(p.actieveFase)}</div>${open
            .map(
              (i) =>
                `<div class="fase-besluit"><div><span class="mono">${h(i.nummer)}</span> ${h(i.titel)}</div><select name="a.${h(i.id)}"><option value="meenemen">Meenemen naar ${h(fase)}</option><option value="vervallen">Laten vervallen</option></select><input name="r.${h(i.id)}" placeholder="Reden (bij vervallen)"></div>`,
            )
            .join("")}`
        : "<p>Er zijn geen open issues.</p>"
    }`,
    {
      ok: `Fase ${fase} starten`,
      breed: true,
      controle: (f) => open.find((i) => f.get(`a.${i.id}`) === "vervallen" && !String(f.get(`r.${i.id}`)).trim()) && "Vul een reden in bij elk issue dat vervalt",
    },
  );
  if (!fd) return;
  doe(
    (q) => m.startFase(q, S.ik, fase, open.map((i) => ({ registratie: i.id, actie: fd.get(`a.${i.id}`) as "meenemen" | "vervallen", reden: String(fd.get(`r.${i.id}`) ?? "") }))),
    `Fase ${fase} gestart`,
  );
}

// ---------- Inbox ----------

function inboxScherm() {
  const p = S.p!;
  const beoordelaar = m.magBeoordelen(p, S.ik);
  const f = S.portaalFilter;
  const lijst = p.meldingen.filter((x) => (S.inboxAlle || x.status === "nieuw") && (!f || objectenBinnenFilter(x.objecten, f.codes)));
  const rijen = [...lijst]
    .sort((a, b) => b.op.localeCompare(a.op))
    .map((x) => {
      const dagen = m.werkdagenTussen(new Date(x.op), new Date());
      return {
        id: x.id,
        klasse: x.status === "nieuw" && dagen > p.inboxDrempel ? "laat" : x.status !== "nieuw" ? "off" : "",
        waarden: {
          nummer: x.nummer,
          titel: x.titel,
          objecten: x.objecten.join(", "),
          door: m.naamVan(p, x.door),
          op: datum(x.op),
          bron: BRON_LABEL[x.bron],
          status: STATUS_LABEL[x.status],
          wacht: x.status === "nieuw" ? `${dagen} werkdag${dagen === 1 ? "" : "en"}` : "",
        },
        sorteer: { op: x.op, wacht: String(dagen).padStart(4, "0") },
      };
    });
  const open = S.open.inbox && p.meldingen.find((x) => x.id === S.open.inbox);
  return `<div class="page-head"><div><h1>Inbox</h1><div class="sub">Iedereen meldt hier wat opvalt. De ontwerpleider, ontwerpmanager of coördinator zet een melding om naar een registratie, voegt hem samen of laat hem vervallen.</div></div>
    <div class="seg"><button class="${S.inboxAlle ? "" : "on"}" data-act="inbox-alle" data-alle="">Nieuw</button><button class="${S.inboxAlle ? "on" : ""}" data-act="inbox-alle" data-alle="1">Alle meldingen</button></div></div>
    <form class="card snel" data-form="snel"><input name="t" placeholder="Snel melden: wat zie je? Gebruik #code of #woord voor het object, bijv. 'Sparing ontbreekt #VN-SP-1'" autocomplete="off"><button class="btn primary">Melden</button><button type="button" class="btn" data-act="nieuwe-melding">Uitgebreid…</button></form>
    ${tabel(
      "inbox",
      [
        { sleutel: "nummer", kop: "Nr.", mono: true },
        { sleutel: "titel", kop: "Titel", breed: true },
        { sleutel: "objecten", kop: "Objecten", mono: true },
        { sleutel: "door", kop: "Gemeld door" },
        { sleutel: "op", kop: "Datum" },
        { sleutel: "bron", kop: "Bron" },
        { sleutel: "status", kop: "Status" },
        { sleutel: "wacht", kop: "Wacht" },
      ],
      rijen,
      { open: open ? open.id : null, act: "open-melding", leeg: S.inboxAlle ? "Nog geen meldingen." : "Geen nieuwe meldingen. Goed bezig!" },
    )}
    ${open ? `<section class="card paneel" id="paneel">${meldingPaneel(open, beoordelaar)}</section>` : ""}`;
}

function meldingPaneel(x: m.Melding, beoordelaar: boolean) {
  const p = S.p!;
  const v = x.status === "nieuw" && beoordelaar ? m.voorstel(p, x.id) : null;
  const regs = p.registraties.filter((r) => r.bronnen.includes(x.id));
  return `<div class="pn-head"><div><div class="label">Melding · fase ${h(x.fase)}</div><h2><span class="mono">${h(x.nummer)}</span> ${h(x.titel)}</h2>
    <div class="pn-meta"><span class="pill st-${h(x.status)}">${h(STATUS_LABEL[x.status])}</span><span>Gemeld door ${h(m.naamVan(p, x.door))} op ${h(datumTijd(x.op))}</span><span>Bron: ${h(BRON_LABEL[x.bron])}${x.bronRef ? ` — ${h(x.bronRef)}` : ""}</span></div></div>
    <button class="btn sm" data-act="sluit-paneel" data-type="inbox">Sluiten</button></div>
    <p class="omschrijving">${h(x.omschrijving)}</p>
    <p>Objecten: ${x.objecten.length ? x.objecten.map((c) => `<span class="chip"><span class="mono">${h(c)}</span> ${h(m.object(p, c)?.naam ?? "")}</span>`).join(" ") : '<span class="muted">geen</span>'}</p>
    ${x.reden ? `<p>Reden vervallen: ${h(x.reden)}</p>` : ""}
    ${regs.length ? `<p>Omgezet naar: ${regs.map((r) => `<button class="link" data-act="ga-naar" data-id="${h(r.id)}">${h(r.nummer)}</button>`).join(", ")}</p>` : ""}
    ${
      v
        ? `<div class="melding voorstel"><b>Voorstel (op trefwoorden):</b> ${h(TYPE_LABEL[v.type])}${v.objecten.length ? ` · objecten ${h(v.objecten.join(", "))}` : ""}${v.dubbel.length ? ` · lijkt op ${h(v.dubbel.join(", "))}` : ""}</div>
      <div class="row-inline"><button class="btn primary" data-act="omzetten" data-id="${h(x.id)}">Omzetten…</button><button class="btn" data-act="samenvoegen" data-id="${h(x.id)}">Samenvoegen met registratie…</button><button class="btn danger" data-act="melding-vervallen" data-id="${h(x.id)}">Laten vervallen…</button></div>`
        : x.status === "nieuw"
          ? '<p class="hint">De ontwerpleider, ontwerpmanager of coördinator beoordeelt deze melding.</p>'
          : ""
    }`;
}

async function snelMelden(tekst: string) {
  const p = S.p!;
  const s = m.parseSnelinvoer(p, tekst);
  if (!s.titel) return toast("Typ eerst wat je wilt melden", true);
  let objecten = s.object ? [s.object] : [];
  if (s.kandidaten.length) {
    const fd = await vraag(
      "Welk object bedoel je?",
      `<p>Meerdere objecten passen bij je #-woorden.</p>${s.kandidaten
        .map((c) => `<label class="check-rij"><input type="checkbox" name="o" value="${h(c)}"> <span class="mono">${h(c)}</span> ${h(m.object(p, c)?.naam ?? "")}</label>`)
        .join("")}`,
      { ok: "Melden" },
    );
    if (!fd) return;
    objecten = fd.getAll("o").map(String);
  } else if (/#/.test(tekst) && !s.object) toast("Geen object gevonden bij je #-woord; de melding wordt zonder object vastgelegd.");
  // Onder het portaalfilter krijgt een melding zonder object het filterobject, zodat hij in de lijst blijft.
  if (!objecten.length && !/#/.test(tekst)) objecten = filterVoorstel();
  const uit = doe((q) => m.meld(q, S.ik, { titel: s.titel, omschrijving: s.titel, objecten }), (x) => `${x.nummer} gemeld`);
  if (uit) $<HTMLInputElement>('[data-form="snel"] input')!.value = "";
}

async function uitgebreidMelden() {
  const fd = await vraag(
    "Nieuwe melding",
    `<label>Titel<input name="titel" autofocus></label><label>Omschrijving<textarea name="omschrijving" rows="4"></textarea></label>${kiezer("objecten", filterVoorstel())}
     <div class="grid2"><label>Bron<select name="bron">${Object.entries(BRON_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label><label>Verwijzing (mail, overleg, document)<input name="ref"></label></div>`,
    { ok: "Melden", breed: true, controle: (f) => (!String(f.get("titel")).trim() ? "Titel is verplicht" : !String(f.get("omschrijving")).trim() ? "Omschrijving is verplicht" : null) },
  );
  if (!fd) return;
  const uit = doe(
    (q) => m.meld(q, S.ik, { titel: String(fd.get("titel")), omschrijving: String(fd.get("omschrijving")), objecten: codes(fd), bron: fd.get("bron") as m.BronSoort, bronRef: String(fd.get("ref") ?? "") }),
    (x) => `${x.nummer} gemeld; de melding staat in de inbox`,
  );
  if (uit) {
    S.tab = "inbox";
    S.open.inbox = uit.id;
    herteken();
  }
}

async function omzetten(id: string) {
  const p = S.p!;
  const x = p.meldingen.find((y) => y.id === id)!;
  const v = m.voorstel(p, id);
  const fd = await vraag(
    `${x.nummer} omzetten`,
    `<p>Kies een of meer registraties. Elke registratie krijgt de melding als bron.</p>${m.TYPEN.map(
      (t) => `<div class="omzet"><label class="check-rij"><input type="checkbox" name="t" value="${t}"${t === v.type ? " checked" : ""}> ${h(TYPE_LABEL[t])}</label><input name="titel.${t}" value="${h(x.titel)}" aria-label="Titel ${h(TYPE_LABEL[t])}"></div>`,
    ).join("")}${kiezer("objecten", v.objecten, "Objecten (raakvlak: minstens twee op hetzelfde niveau)")}`,
    { ok: "Omzetten", breed: true, controle: (f) => (f.getAll("t").length ? null : "Kies minstens één type") },
  );
  if (!fd) return;
  const objecten = codes(fd);
  const uit = doe(
    (q) => m.zetOm(q, S.ik, id, fd.getAll("t").map((t) => ({ type: t as m.RegistratieType, titel: String(fd.get(`titel.${t}`) ?? ""), objecten }))),
    (r) => `Omgezet naar ${r.map((y) => y.nummer).join(", ")}`,
  );
  if (uit?.length === 1) R.gaNaar(uit[0].id);
}

async function samenvoegen(id: string) {
  const p = S.p!;
  const regs = p.registraties.filter((r) => !["vervallen", "vervangen"].includes(r.status)).sort((a, b) => a.nummer.localeCompare(b.nummer));
  if (!regs.length) return toast("Er zijn nog geen registraties om mee samen te voegen", true);
  const v = m.voorstel(p, id);
  const fd = await vraag(
    "Samenvoegen",
    `<p>De melding wordt als extra bron toegevoegd aan een bestaande registratie.</p><label>Registratie<select name="r" autofocus>${regs
      .map((r) => `<option value="${h(r.id)}"${v.dubbel[0] === r.nummer ? " selected" : ""}>${h(r.nummer)} — ${h(r.titel)}</option>`)
      .join("")}</select></label>`,
    { ok: "Samenvoegen" },
  );
  if (!fd) return;
  doe((q) => m.voegSamen(q, S.ik, id, String(fd.get("r"))), "Samengevoegd");
}

async function meldingVervallen(id: string) {
  const fd = await vraag("Melding laten vervallen", `<label>Reden<textarea name="r" rows="3" autofocus></textarea></label>`, {
    ok: "Laten vervallen",
    gevaar: true,
    controle: (f) => (String(f.get("r")).trim() ? null : "Reden is verplicht"),
  });
  if (!fd) return;
  doe((q) => m.laatVervallen(q, S.ik, id, String(fd.get("r"))), "Melding vervallen");
}

// ---------- Objecten ----------

function objectenScherm() {
  const p = S.p!;
  const actief = m.actieveObjecten(p);
  if (!actief.length)
    return `<div class="page-head"><div><h1>Objecten</h1></div></div><div class="empty-state card"><b>Nog geen objectstructuur</b>${
      S.portaalModus ? "De objecten komen uit het Projectportaal; daar staan voor dit project nog geen objecten." : 'Importeer de OTL-export (csv) via <button class="link" data-act="importeren">Importeren</button>.'
    }</div>`;
  const tel = m.telling(p);
  const kinderen = new Map<string | null, m.Obj[]>();
  for (const o of actief) {
    const ouder = o.ouder && m.object(p, o.ouder)?.actief ? o.ouder : null;
    kinderen.set(ouder, [...(kinderen.get(ouder) ?? []), o]);
  }
  for (const l of kinderen.values()) l.sort((a, b) => a.code.localeCompare(b.code, "nl", { numeric: true }));
  const boom = (ouder: string | null): string =>
    `<ul>${(kinderen.get(ouder) ?? [])
      .map((o) => {
        const sub = kinderen.has(o.code);
        const dicht = S.dicht.has(o.code);
        const eig = m.effectieveEigenaar(p, o.code);
        return `<li><div class="knoop${S.object === o.code ? " on" : ""}">${sub ? `<button class="pijl" data-act="boom" data-code="${h(o.code)}" aria-label="${dicht ? "Uitklappen" : "Inklappen"}">${dicht ? "▸" : "▾"}</button>` : '<span class="pijl"></span>'}<button class="knoop-tekst" data-act="kies-object" data-code="${h(o.code)}"><span class="mono">${h(o.code)}</span> ${h(o.naam)}${o.extern ? ' <span class="tag">extern</span>' : ""}</button>${eig ? `<small class="muted">${h(m.naamVan(p, eig))}</small>` : ""}${tel.get(o.code) ? `<span class="count">${tel.get(o.code)}</span>` : ""}</div>${sub && !dicht ? boom(o.code) : ""}</li>`;
      })
      .join("")}</ul>`;
  const her = m.teHerkoppelen(p);
  const beoordelaar = m.magBeoordelen(p, S.ik);
  return `<div class="page-head"><div><h1>Objecten</h1><div class="sub">Objectstructuur (OTL) met het aantal registraties per object, inclusief alles eronder.</div></div></div>
    ${
      her.length
        ? `<div class="card pad warnrand"><div class="label">Te herkoppelen na de laatste import (${her.length})</div><table class="list compact"><thead><tr><th>Registratie</th><th>Was gekoppeld aan</th><th>Nieuw object</th><th></th></tr></thead><tbody>${her
            .map(
              (x) =>
                `<tr><td><button class="link" data-act="ga-naar" data-id="${h(x.registratie)}">${h(x.nummer)}</button></td><td><span class="mono">${h(x.code)}</span> ${h(x.naam)}</td><td>${
                  beoordelaar
                    ? `<input list="dl-objecten" value="${h(x.voorstellen[0] ?? "")}" data-herkoppel="${h(x.registratie)}:${x.index}" placeholder="Code">${x.voorstellen.length > 1 ? `<br><small class="muted">Voorstellen: ${h(x.voorstellen.join(", "))}</small>` : ""}`
                    : h(x.voorstellen.join(", ") || "–")
                }</td><td>${beoordelaar ? `<button class="btn sm" data-act="herkoppel" data-sleutel="${h(x.registratie)}:${x.index}">Herkoppelen</button>` : ""}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : ""
    }
    <div class="obj-cols"><div class="card pad boom">${boom(null)}</div><div>${S.object && m.object(p, S.object)?.actief ? objectDetail(S.object) : '<div class="empty-state card">Kies een object in de boom.</div>'}</div></div>`;
}

function objectDetail(code: string) {
  const p = S.p!;
  const o = m.object(p, code)!;
  const eigen = o.eigenaar;
  const effectief = m.effectieveEigenaar(p, code);
  const regs = m.registratiesVoorObject(p, code, { onderliggend: S.onderliggend, fase: S.objectFase || null });
  const ol = m.isOntwerpleider(p, S.ik);
  return `<div class="card pad"><div class="label">Niveau ${o.niveau} · ${h(o.objecttype)}${o.toepassing ? ` · ${h(o.toepassing)}` : ""}</div>
    <h2><span class="mono">${h(o.code)}</span> ${h(o.naam)}</h2>
    <p class="muted">${[o.locatie, o.extern ? `extern — ${o.eigenaarOrganisatie ?? ""}` : ""].filter(Boolean).map(h).join(" · ")}</p>
    <div class="row-inline"><span>Verantwoordelijke:</span>${
      ol
        ? `<select data-change="obj-eigenaar" data-code="${h(code)}"><option value="">${effectief && !eigen ? `(erft: ${h(m.naamVan(p, effectief))})` : "–"}</option>${p.team.filter((t) => t.actief !== false || t.id === eigen).map((t) => `<option value="${h(t.id)}"${t.id === eigen ? " selected" : ""}>${h(t.naam)}</option>`).join("")}</select>`
        : `<b>${h(effectief ? m.naamVan(p, effectief) : "–")}</b>${effectief && !eigen ? " <small class='muted'>(van bovenliggend object)</small>" : ""}`
    }</div></div>
    <div class="card pad"><div class="row-inline spread"><div class="label">Registraties (${regs.length})</div>
      <div class="row-inline"><label class="check-rij"><input type="checkbox" data-change="onderliggend"${S.onderliggend ? " checked" : ""}> inclusief onderliggende objecten</label>
      <select data-change="obj-fase"><option value="">Alle fasen</option>${p.fasen.map((f) => `<option${S.objectFase === f ? " selected" : ""}>${h(f)}</option>`).join("")}</select></div></div>
      ${
        regs.length
          ? `<table class="list compact"><thead><tr><th>Nr.</th><th>Type</th><th>Titel</th><th>Status</th><th>Fase</th></tr></thead><tbody>${regs
              .map(
                (r) =>
                  `<tr class="click${["vervallen", "vervangen"].includes(r.status) ? " off" : ""}" data-act="ga-naar" data-id="${h(r.id)}"><td class="mono nowrap">${h(r.nummer)}</td><td>${h(TYPE_LABEL[r.type])}${r.viaType ? ' <small class="muted">(type)</small>' : ""}</td><td>${h(r.titel)}</td><td>${h(STATUS_LABEL[r.status])}</td><td>${h(r.fase)}</td></tr>`,
              )
              .join("")}</tbody></table>`
          : '<p class="muted">Geen registraties.</p>'
      }</div>`;
}

// ---------- Documenten ----------

function documentenScherm() {
  const p = S.p!;
  const rijen = p.documenten
    .slice()
    .sort((a, b) => a.nummer.localeCompare(b.nummer))
    .map((d) => ({ id: d.nummer, waarden: { nummer: d.nummer, titel: d.titel, discipline: d.discipline, revisie: d.revisie, status: d.status, fase: d.fase, objecten: d.objecten.join(", ") } }));
  const open = S.document && p.documenten.some((d) => d.nummer === S.document) ? S.document : null;
  return `<div class="page-head"><div><h1>Documenten</h1><div class="sub">Rapporten en nota's uit de documentenlijst. Per document staan de registraties van zijn objecten en fase klaar als tabellen voor de bijlage.</div></div></div>
    ${tabel(
      "documenten",
      [
        { sleutel: "nummer", kop: "Nummer", mono: true },
        { sleutel: "titel", kop: "Titel", breed: true },
        { sleutel: "discipline", kop: "Discipline" },
        { sleutel: "revisie", kop: "Revisie" },
        { sleutel: "status", kop: "Status" },
        { sleutel: "fase", kop: "Fase" },
        { sleutel: "objecten", kop: "Objecten", mono: true },
      ],
      rijen,
      { open, act: "open-document", leeg: "Nog geen documenten. Importeer de documentenlijst via Importeren." },
    )}
    ${open ? `<section class="card paneel" id="paneel">${documentPaneel(open)}</section>` : ""}`;
}

function documentPaneel(nummer: string) {
  const p = S.p!;
  const d = p.documenten.find((x) => x.nummer === nummer)!;
  const inhoud = m.rapportInhoud(p, nummer);
  const kol = m.rapportKolommen(p);
  const verschil = m.verschilMetVorige(p, nummer);
  const revs = p.snapshots.filter((s) => s.document === nummer);
  const ol = m.isOntwerpleider(p, S.ik);
  const tabellen = m.RAPPORT_VOLGORDE.map((t) => {
    const regs = inhoud.perType[t];
    if (!regs.length) return "";
    return `<h3>${h(TYPE_MEERVOUD[t])} (${regs.length})</h3><div class="table-wrap"><table class="list compact rapport"><thead><tr>${kol[t].map((k) => `<th>${h(k.kop)}</th>`).join("")}<th></th></tr></thead><tbody>${regs
      .map((r) => `<tr>${kol[t].map((k, i) => `<td${i === 0 ? ' class="mono nowrap"' : ""}>${h(k.waarde(r))}</td>`).join("")}<td><button class="btn sm" data-act="uitsluiten" data-id="${h(r.id)}">Uitsluiten</button></td></tr>`)
      .join("")}</tbody></table></div>`;
  }).join("");
  return `<div class="pn-head"><div><div class="label">Document · fase ${h(d.fase)} · revisie ${h(d.revisie)}</div><h2><span class="mono">${h(d.nummer)}</span> ${h(d.titel)}</h2></div>
    <div class="row-inline"><button class="btn primary" data-act="excel-document">Bijlage naar Excel</button><button class="btn sm" data-act="sluit-paneel" data-type="documenten">Sluiten</button></div></div>
    <div class="pn-grid"><div class="pn-main">
      ${ol ? `<form data-form="doc-objecten" class="blok">${kiezer("objecten", d.objecten, "Objecten van dit document (registraties eronder tellen mee)")}<div><button class="btn sm">Objecten opslaan</button></div></form>` : `<div class="blok"><div class="label">Objecten</div>${d.objecten.map((c) => `<span class="mono">${h(c)}</span>`).join(", ") || "–"}</div>`}
      <div class="blok"><div class="label">Ten opzichte van ${verschil.vorige ? `revisie ${h(verschil.vorige)}` : "de eerste versie"}</div>
        ${verschil.vorige ? `<p>Nieuw: ${h(verschil.nieuw.join(", ") || "–")}<br>Gewijzigd: ${h(verschil.gewijzigd.join(", ") || "–")}<br>Vervallen: ${h(verschil.vervallen.join(", ") || "–")}</p>` : '<p class="muted">Nog geen revisie vastgelegd.</p>'}</div>
    </div><div class="pn-side">
      <div class="blok"><div class="label">Revisie vastleggen</div><form data-form="revisie" class="row-inline"><input name="rev" placeholder="Bijv. B" size="6"><button class="btn sm">Vastleggen</button></form>
        <p class="hint">Legt vast welke registraties in deze revisie zijn opgenomen, zodat je bij de volgende revisie de verschillen ziet.</p>
        ${revs.length ? `<ul class="tijdlijn">${revs.map((s) => `<li><small>${h(datumTijd(s.op))} · ${h(m.naamVan(p, s.door))}</small>Revisie ${h(s.revisie)}: ${s.inhoud.length} registraties</li>`).join("")}</ul>` : ""}</div>
    </div></div>
    <div class="rapport-tabellen">
      ${tabellen || '<p class="muted">Nog geen registraties voor dit document. Afwijkingen, wijzigingen en ontwerpkeuzes tellen mee na goedkeuring; raakvlakafspraken na afstemming; issues zolang ze open zijn of als ze zijn opgelost.</p>'}
      ${inhoud.vervangen.length ? `<h3>Vervangen ten opzichte van de vorige fase</h3><ul>${inhoud.vervangen.map((v) => `<li>${h(v.oud.nummer)} (${h(v.oud.fase)}) is vervangen door ${h(v.nieuw.nummer)}</li>`).join("")}</ul>` : ""}
      ${inhoud.uitgesloten.length ? `<h3>Uitgesloten</h3><ul>${inhoud.uitgesloten.map((u) => `<li><span class="mono">${h(u.registratie.nummer)}</span> ${h(u.registratie.titel)} — ${h(u.reden)} <button class="link sm" data-act="opnemen" data-id="${h(u.registratie.id)}">Weer opnemen</button></li>`).join("")}</ul>` : ""}
    </div>`;
}

function excelDocument() {
  const p = S.p!;
  const nummer = S.document!;
  const inhoud = m.rapportInhoud(p, nummer);
  const rijen = m.rapportRijen(p, inhoud);
  const wb = XLSX.utils.book_new();
  for (const t of m.RAPPORT_VOLGORDE) {
    if (!rijen[t].length) continue;
    const ws = XLSX.utils.json_to_sheet(rijen[t], { header: m.rapportKolommen(p)[t].map((k) => k.kop) });
    XLSX.utils.book_append_sheet(wb, ws, TYPE_MEERVOUD[t].slice(0, 31));
  }
  if (inhoud.vervangen.length)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(inhoud.vervangen.map((v) => ({ Vervangen: v.oud.nummer, Fase: v.oud.fase, Door: v.nieuw.nummer, Titel: v.nieuw.titel }))), "Vervangen");
  if (!wb.SheetNames.length) return toast("Er staat nog niets in de bijlage", true);
  void bewaarExcel(wb, `${nummer} logboekbijlage.xlsx`);
}

function excelOverzicht(type: string) {
  const z = zichtbareRijen(type);
  if (!z?.rijen.length) return toast("Geen rijen om te exporteren", true);
  const data = z.rijen.map((r) => Object.fromEntries(z.kols.map((k) => [k.kop, r.waarden[k.sleutel] ?? ""])));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data, { header: z.kols.map((k) => k.kop) }), TYPE_MEERVOUD[type as m.RegistratieType].slice(0, 31));
  void bewaarExcel(wb, `${S.p!.meta.nummer} ${TYPE_MEERVOUD[type as m.RegistratieType]}.xlsx`.trim());
}

async function bewaarExcel(wb: XLSX.WorkBook, naam: string) {
  const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  try {
    const r = await bewaarAlsDownload(naam, new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    if (r === "opgeslagen") toast(`${naam} opgeslagen`);
  } catch (e) {
    toast(foutTekst(e), true);
  }
}

// ---------- Importeren ----------

const IMP = {
  soort: "objecten" as "objecten" | "documenten",
  fase: "",
  bestand: "",
  objecten: null as ImportRegel[] | null,
  documenten: null as DocumentRegel[] | null,
  fouten: [] as string[],
};

function openImport() {
  const p = S.p!;
  if (!m.isOntwerpleider(p, S.ik)) return toast("Alleen de ontwerpleider of ontwerpmanager mag importeren", true);
  if (S.alleenLezen) return toast("Alleen lezen: importeren is uitgeschakeld.", true);
  Object.assign(IMP, { fase: p.actieveFase, bestand: "", objecten: null, documenten: null, fouten: [] });
  if (S.portaalModus) IMP.soort = "documenten"; // objecten komen uit het portaal
  tekenImport();
}

function tekenImport() {
  const p = S.p!;
  let voorbeeld = "";
  if (IMP.fouten.length) voorbeeld = `<div class="melding warn"><b>Het bestand bevat fouten:</b><ul>${IMP.fouten.slice(0, 20).map((f) => `<li>${h(f)}</li>`).join("")}</ul></div>`;
  else if (IMP.soort === "objecten" && IMP.objecten) {
    const d = m.vergelijkObjecten(p, IMP.objecten);
    voorbeeld = `<div class="melding"><b>${h(IMP.bestand)}</b>: ${IMP.objecten.length} objecten — ${d.nieuw.length} nieuw, ${d.gewijzigd.length} gewijzigd, ${d.verdwenen.length} verdwenen.</div>
      ${d.gewijzigd.length ? `<details><summary>Gewijzigd (${d.gewijzigd.length})</summary><ul>${d.gewijzigd.map((g) => `<li><span class="mono">${h(g.code)}</span>: ${h(g.velden.join(", "))}</li>`).join("")}</ul></details>` : ""}
      ${d.verdwenen.length ? `<details open><summary>Verdwenen (${d.verdwenen.length})</summary><ul>${d.verdwenen.map((v) => `<li><span class="mono">${h(v.code)}</span> ${h(v.naam)}${v.koppelingen ? ` — <b>${v.koppelingen} koppeling(en) worden te herkoppelen</b>` : ""}</li>`).join("")}</ul></details>` : ""}`;
  } else if (IMP.soort === "documenten" && IMP.documenten) {
    const bestaand = new Set(p.documenten.map((d) => d.nummer));
    const nieuw = IMP.documenten.filter((d) => !bestaand.has(d.nummer)).length;
    voorbeeld = `<div class="melding"><b>${h(IMP.bestand)}</b>: ${IMP.documenten.length} documenten — ${nieuw} nieuw, ${IMP.documenten.length - nieuw} bijgewerkt.</div>`;
  }
  const klaar = !IMP.fouten.length && (IMP.soort === "objecten" ? !!IMP.objecten : !!IMP.documenten);
  toonDialoog(`<div class="d-head">Importeren</div><div class="d-body">
    <div class="seg">${S.portaalModus ? "" : `<button type="button" class="${IMP.soort === "objecten" ? "on" : ""}" data-act="imp-soort" data-soort="objecten">Objectstructuur (OTL)</button>`}<button type="button" class="${IMP.soort === "documenten" ? "on" : ""}" data-act="imp-soort" data-soort="documenten">Documentenlijst</button></div>
    ${
      IMP.soort === "objecten"
        ? `<p>CSV-export van de objectstructuur met de kolommen <span class="mono">code;naam;niveau;objecttype;toepassing;locatie;ouder_code;extern;eigenaar_organisatie</span>. Objecten die verdwijnen worden inactief; hun koppelingen komen bij Objecten onder <i>Te herkoppelen</i>.</p>
           <label>Fase van deze export<select data-change="imp-fase">${p.fasen.map((f) => `<option${f === IMP.fase ? " selected" : ""}>${h(f)}</option>`).join("")}</select></label>`
        : `${S.portaalModus ? '<p class="hint">De objectstructuur komt uit het Projectportaal en wordt bij elke start bijgewerkt.</p>' : ""}<p>CSV-export van de documentenlijst met de kolommen <span class="mono">nummer;titel;discipline;revisie;status;fase;objecten</span> (objecten gescheiden door een komma).</p>`
    }
    <div class="row-inline"><button type="button" class="btn" data-act="imp-bestand">CSV-bestand kiezen…</button>${
      IMP.soort === "objecten"
        ? '<button type="button" class="link sm" data-act="imp-voorbeeld" data-welk="so">Voorbeeld SO</button><button type="button" class="link sm" data-act="imp-voorbeeld" data-welk="do">Voorbeeld DO (verfijnd)</button>'
        : '<button type="button" class="link sm" data-act="imp-voorbeeld" data-welk="doc">Voorbeeld documentenlijst</button>'
    }</div>
    ${voorbeeld}
  </div><div class="d-foot"><button type="button" class="btn" data-act="dlg-sluit">Annuleren</button><button type="button" class="btn primary" data-act="imp-uitvoeren"${klaar ? "" : " disabled"}>Import uitvoeren</button></div>`);
}

function laadImport(tekst: string, bestand: string) {
  IMP.bestand = bestand;
  IMP.objecten = null;
  IMP.documenten = null;
  if (IMP.soort === "objecten") {
    const r = parseObjectCsv(tekst);
    IMP.fouten = r.fouten;
    if (!r.fouten.length) IMP.objecten = r.regels;
  } else {
    const r = parseDocumentCsv(tekst);
    IMP.fouten = r.fouten;
    if (!r.fouten.length) IMP.documenten = r.regels;
  }
  tekenImport();
}

function voerImportUit() {
  if (IMP.soort === "objecten" && IMP.objecten) {
    const regels = IMP.objecten;
    const uit = doe((q) => m.importeerObjecten(q, S.ik, IMP.fase, IMP.bestand, regels), (x) => `Import klaar: ${x.nieuw} nieuw, ${x.gewijzigd} gewijzigd, ${x.verdwenen} verdwenen${x.teHerkoppelen ? `, ${x.teHerkoppelen} te herkoppelen` : ""}`);
    if (uit) {
      sluitDialoog();
      S.tab = "objecten";
      herteken();
    }
  } else if (IMP.documenten) {
    const regels = IMP.documenten;
    if (doe((q) => m.importeerDocumenten(q, S.ik, regels), (x) => `Documentenlijst: ${x.nieuw} nieuw, ${x.bijgewerkt} bijgewerkt`)) {
      sluitDialoog();
      S.tab = "documenten";
      herteken();
    }
  }
}

// ---------- Bestanden ----------

async function nietOpgeslagenOk() {
  if (!S.p || !S.gewijzigd || S.handle) return true;
  return bevestig("Niet opgeslagen", "Er zijn wijzigingen die nog niet in een projectbestand staan. Wil je doorgaan zonder op te slaan?", "Doorgaan zonder opslaan", true);
}

function vraagWieIkBen() {
  const p = S.p!;
  void vraag(
    "Wie ben je?",
    `<p>Kies als wie je in dit project werkt. Je kunt rechtsboven wisselen om de rollen te testen.</p><label>Naam<select name="ik" autofocus>${ikOpties(p, null)}</select></label>`,
    { ok: "Verder", annuleer: false },
  ).then((fd) => {
    if (fd) zetIk(String(fd.get("ik")));
  });
}

/** Keuzes voor "Ik ben" en "Wie ben je?": actieve teamleden met een bevoegdheid, met naam en bevoegdheidslabel. */
const ikOpties = (p: m.Project, gekozen: string | null) =>
  m
    .kiesbaar(p)
    .map((t) => `<option value="${h(t.id)}"${t.id === gekozen ? " selected" : ""}>${h(t.naam)} (${h(m.bevoegdheidLabel(t))})</option>`)
    .join("");

function zetIk(id: string) {
  if (!S.p || !m.magKiezen(S.p, id)) return;
  S.ik = id;
  S.correctie = false;
  schrijf(ikSleutel(S.p), id);
  herteken();
}

function naLaden() {
  herteken();
  if (!S.ik) vraagWieIkBen();
}

async function nieuwProject() {
  if (!(await nietOpgeslagenOk())) return;
  const fd = await vraag(
    "Nieuw project",
    `<label>Projectnaam<input name="naam" autofocus></label><div class="grid2"><label>Projectnummer<input name="nummer"></label><label>Opdrachtgever<input name="og"></label></div><label>Jouw naam (je wordt ontwerpleider)<input name="maker"></label>`,
    { ok: "Aanmaken", controle: (f) => (!String(f.get("naam")).trim() ? "Projectnaam is verplicht" : !String(f.get("maker")).trim() ? "Vul je naam in" : null) },
  );
  if (!fd) return;
  const p = m.nieuwProject({ naam: String(fd.get("naam")).trim(), nummer: String(fd.get("nummer")).trim(), opdrachtgever: String(fd.get("og")).trim() || undefined }, String(fd.get("maker")).trim());
  laadProject(p, bestandsnaamVoor(p), null, true);
  zetIk(p.team[0].id);
  toast("Project aangemaakt. Importeer nu de objectstructuur en sla het projectbestand op.");
}

async function openen() {
  if (!(await nietOpgeslagenOk())) return;
  let r;
  try {
    r = await openProjectbestand();
  } catch (e) {
    if ((e as Error).name !== "AbortError") toast(foutTekst(e), true);
    return;
  }
  if (!r) return;
  try {
    const p = m.leesProject(r.tekst);
    laadProject(p, r.naam, r.handle as FileSystemFileHandle | null, false);
    naLaden();
    toast(`${r.naam} geopend`);
  } catch (e) {
    toast(foutTekst(e), true);
  }
}

async function opslaan() {
  if (!S.p) return;
  if (S.portaalModus) {
    if (S.alleenLezen) return toast("Alleen lezen: opslaan is uitgeschakeld.", true);
    if (PT.bewaarder && (await PT.bewaarder.nu())) toast("Opgeslagen in het portaal");
    return;
  }
  try {
    if (S.handle) return await schrijfBestand().then(() => toast("Opgeslagen"));
    if (kanDirectSchrijven()) {
      S.handle = (await kiesOpslaglocatie(S.bestandsnaam || bestandsnaamVoor(S.p))) as FileSystemFileHandle;
      S.bestandsnaam = S.handle.name;
      await schrijfBestand();
      bewaarBackup();
      return toast(`Opgeslagen als ${S.bestandsnaam}; wijzigingen worden voortaan direct bewaard`);
    }
    const naam = S.bestandsnaam || bestandsnaamVoor(S.p);
    const uit = await bewaarAlsDownload(naam, new Blob([m.schrijfProject(S.p)], { type: "application/json" }));
    if (uit === "opgeslagen") {
      S.gewijzigd = false;
      herteken();
      toast(`${naam} gedownload. Zet het bestand op de projectschijf of SharePoint.`);
    }
  } catch (e) {
    if ((e as Error).name !== "AbortError") toast(foutTekst(e), true);
  }
}

// ---------- Projectportaal ----------

/** Toestand van de portaalmodus (S.portaalModus staat in de kern). */
const PT = {
  portaal: null as Portaal | null,
  bewaarder: null as Bewaarder | null,
  fout: null as string | null,
  onbereikbaar: false,
  /** Bewust teruggegaan zonder opslaan: niet meer waarschuwen bij het verlaten. */
  weg: false,
};

function portaalStatus() {
  if (!S.p) return PT.onbereikbaar ? "Projectportaal niet bereikbaar" : "Projectportaal · laden…";
  if (S.alleenLezen) return "Projectportaal · alleen lezen";
  const st = PT.bewaarder?.status();
  if (!st?.tekst) return "Projectportaal";
  const tijd = S.opgeslagenOp ? ` om ${S.opgeslagenOp.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}` : "";
  return st.tekst === "Opgeslagen in het portaal" ? `${st.tekst}${tijd}` : st.tekst;
}

function tekenPortaalBalken() {
  const banner = $("#banner")!;
  const alleenLezen = S.portaalModus && S.alleenLezen && !!S.p;
  banner.hidden = !alleenLezen;
  banner.innerHTML = alleenLezen
    ? `<b>Alleen lezen.</b><span>Het logboek in het Projectportaal kan niet worden geladen: ${h(PT.fout ?? "onbekende fout")} Wijzigen en opslaan zijn uitgeschakeld; er wordt niets naar het portaal geschreven.</span>`
    : "";
  const f = S.portaalFilter;
  $("#portaalfilter")!.innerHTML =
    f && S.p
      ? `<div class="filterbalk" role="status"><span>Gefilterd op ${h(f.naam)}</span> <button class="btn sm" data-act="portaalfilter-uit" title="Filter opheffen" aria-label="✕">✕</button></div>`
      : "";
}

/**
 * Start binnen het Projectportaal. S.portaalModus staat dan al aan (vóór het laden): geen browserkopie, geen bestand.
 * Zonder bereikbaar portaal de melding uit de client, zonder terugval op de browserkopie.
 */
async function startPortaal() {
  const portaal = await verbindPortaal(PORTAAL_OPTIES).catch(() => null);
  if (!portaal) {
    PT.onbereikbaar = true;
    herteken();
    toonPortaalOnbereikbaar({ basis: PORTAAL_OPTIES.basis });
    return;
  }
  PT.portaal = portaal;
  (window as unknown as { logboek: Record<string, unknown> }).logboek.portaal = portaal;
  let start: Awaited<ReturnType<typeof laadUitPortaal>>;
  try {
    start = await laadUitPortaal(portaal);
  } catch (e) {
    PT.onbereikbaar = true;
    herteken();
    toonPortaalOnbereikbaar({ basis: PORTAAL_OPTIES.basis });
    console.error(e);
    return;
  }
  S.alleenLezen = start.alleenLezen;
  PT.fout = start.fout;
  laadProject(start.project, "", null, false);
  S.portaalFilter = filterVoor(portaal);
  if (S.portaalFilter) S.tab = "issue"; // het filter werkt op de overzichten: daar beginnen
  if (!start.alleenLezen) {
    const bewaarder = maakBewaarder({
      portaal,
      project: () => S.p,
      portaalHeeftRegistraties: start.portaalHeeftRegistraties,
      samenvattingOnbekend: start.samenvattingOnbekend,
      opStatus: (st) => {
        if (st.tekst.startsWith("Opgeslagen in het portaal")) {
          S.opgeslagenOp = new Date();
          S.gewijzigd = bewaarder.openstaand();
        }
        if (st.fout) toast(st.tekst, true);
        // Alleen de opslagstatus bijwerken: een hertekening zou een formulier waarin iemand typt leegmaken.
        $("#file-state")!.textContent = portaalStatus();
      },
    });
    PT.bewaarder = bewaarder;
    zetPortaalOpslag(() => bewaarder.plan());
  }
  naLaden();
  if (start.meldingen.length) toast(start.meldingen.join(" "), start.meldingen.length > 1);
  // Eén keer bewaren na de start (Ruling 14): appstaat en een actuele samenvatting staan dan in het portaal.
  await PT.bewaarder?.naStart();
}

async function terugNaarPortaal(knop: HTMLButtonElement) {
  if (!PT.portaal) return;
  knop.disabled = true;
  try {
    if (PT.bewaarder && !(await PT.bewaarder.nu())) {
      const toch = await bevestig("Niet opgeslagen", "De laatste wijzigingen zijn niet in het Projectportaal opgeslagen. Ga je toch terug, dan gaan ze verloren.", "Toch teruggaan", true);
      if (!toch) return;
    }
    PT.weg = true;
    PT.portaal.terugNaarPortaal();
  } finally {
    knop.disabled = false;
  }
}

/** Handelingen die in het portaal niet kunnen: objecten en het projectbestand komen uit het portaal. */
function nietInPortaal() {
  if (!S.portaalModus) return false;
  toast("In het Projectportaal komen project en objecten uit het portaal; dit kan hier niet.", true);
  return true;
}

/** Team en bevoegdheden worden in het portaal beheerd (Projectorganisatie). */
function teamInPortaal() {
  toast("Het team wordt beheerd in Projectorganisatie (Projectportaal).", true);
  return undefined;
}

// ---------- Gebeurtenissen ----------

const ACTIES: Record<string, (el: HTMLElement, e: Event) => void | Promise<void>> = {
  tab: (el) => {
    S.tab = el.dataset.tab!;
    S.correctie = false;
    herteken();
    $("main")!.scrollTop = 0;
  },
  undo: () => ongedaan(true),
  redo: () => ongedaan(false),
  nieuw: () => void (nietInPortaal() || nieuwProject()),
  openen: () => void (nietInPortaal() || openen()),
  opslaan: () => opslaan(),
  importeren: () => openImport(),
  "portaal-terug": (el) => terugNaarPortaal(el as HTMLButtonElement),
  "portaalfilter-uit": () => {
    S.portaalFilter = null;
    herteken();
  },
  voorbeeld: async () => {
    if (nietInPortaal()) return;
    if (!(await nietOpgeslagenOk())) return;
    const p = maakVoorbeeld();
    laadProject(p, bestandsnaamVoor(p), null, true);
    naLaden();
  },
  herstel: () => {
    if (nietInPortaal()) return;
    const b = lees<{ tekst: string; bestandsnaam: string }>(BACKUP);
    if (!b) return;
    const p = m.leesProject(b.tekst);
    laadProject(p, b.bestandsnaam || bestandsnaamVoor(p), null, true);
    naLaden();
    toast("Verder met de kopie uit deze browser. Sla op om een projectbestand te maken.");
  },
  filter: (el) => openFilter(el),
  "filters-wissen": (el) => wisFilters(el.dataset.tabel!),
  "open-registratie": (el) => {
    const type = S.tab;
    S.open[type] = S.open[type] === el.dataset.id ? null : el.dataset.id!;
    S.correctie = false;
    herteken();
    if (S.open[type]) requestAnimationFrame(() => $("#paneel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  },
  "sluit-paneel": (el) => {
    if (el.dataset.type === "documenten") S.document = null;
    else S.open[el.dataset.type!] = null;
    S.correctie = false;
    herteken();
  },
  "ga-naar": (el) => R.gaNaar(el.dataset.id!),
  "nieuw-direct": (el) => R.nieuwDirect(el.dataset.type as m.RegistratieType),
  "nieuwe-melding": () => uitgebreidMelden(),
  correctie: () => {
    S.correctie = !S.correctie;
    herteken();
  },
  instemming: (el) => R.instemming(el.dataset.id!),
  "kant-afgestemd": (el) => R.kant(el.dataset.id!, Number(el.dataset.index), "afgestemd"),
  "kant-verwerkt": (el) => R.kant(el.dataset.id!, Number(el.dataset.index), "verwerkt"),
  "koppel-object": (el) => R.koppelObject(el.dataset.id!),
  "koppel-type": (el) => R.koppelType(el.dataset.id!),
  "koppeling-weg": (el) => R.koppelingWeg(el.dataset.id!, Number(el.dataset.index)),
  "kiezer-plus": (el) => kiezerToevoegen(el),
  "kiezer-weg": (el) => kiezerWeg(el),
  "excel-overzicht": (el) => excelOverzicht(el.dataset.type!),
  "start-fase": (el) => startFase(el.dataset.fase!),
  "inbox-alle": (el) => {
    S.inboxAlle = !!el.dataset.alle;
    herteken();
  },
  "open-melding": (el) => {
    S.tab = "inbox";
    S.open.inbox = S.open.inbox === el.dataset.id && el.tagName === "TR" ? null : el.dataset.id!;
    if (!S.p!.meldingen.find((x) => x.id === el.dataset.id && x.status === "nieuw")) S.inboxAlle = true;
    herteken();
    requestAnimationFrame(() => $("#paneel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  },
  omzetten: (el) => omzetten(el.dataset.id!),
  samenvoegen: (el) => samenvoegen(el.dataset.id!),
  "melding-vervallen": (el) => meldingVervallen(el.dataset.id!),
  boom: (el) => {
    const c = el.dataset.code!;
    if (S.dicht.has(c)) S.dicht.delete(c);
    else S.dicht.add(c);
    herteken();
  },
  "kies-object": (el) => {
    S.object = el.dataset.code!;
    herteken();
  },
  herkoppel: (el) => {
    const sleutel = el.dataset.sleutel!;
    const [reg, index] = sleutel.split(":");
    const code = ($<HTMLInputElement>(`[data-herkoppel="${sleutel}"]`)?.value ?? "").trim();
    if (!code) return toast("Vul de code van het nieuwe object in", true);
    doe((q) => m.herkoppel(q, S.ik, reg, Number(index), code), `Herkoppeld naar ${code}`);
  },
  "open-document": (el) => {
    S.document = S.document === el.dataset.id ? null : el.dataset.id!;
    herteken();
    if (S.document) requestAnimationFrame(() => $("#paneel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  },
  "excel-document": () => excelDocument(),
  uitsluiten: async (el) => {
    const fd = await vraag("Uitsluiten uit dit document", `<label>Reden<input name="r" autofocus placeholder="Bijv. staat in een andere nota"></label>`, {
      ok: "Uitsluiten",
      controle: (f) => (String(f.get("r")).trim() ? null : "Reden is verplicht"),
    });
    if (fd) doe((q) => m.sluitUit(q, S.ik, S.document!, el.dataset.id!, String(fd.get("r"))), "Uitgesloten");
  },
  opnemen: (el) => doe((q) => m.neemOp(q, S.ik, S.document!, el.dataset.id!), "Weer opgenomen"),
  "imp-soort": (el) => {
    if (el.dataset.soort === "objecten" && nietInPortaal()) return;
    IMP.soort = el.dataset.soort as "objecten" | "documenten";
    Object.assign(IMP, { bestand: "", objecten: null, documenten: null, fouten: [] });
    tekenImport();
  },
  "imp-bestand": async () => {
    const f = await kiesBestand(".csv,text/csv,.txt");
    if (f) laadImport(await f.text(), f.name);
  },
  "imp-voorbeeld": (el) => {
    const w = el.dataset.welk;
    if (w === "so") laadImport(SO_CSV, "Voorbeeld OTL-export SO.csv");
    else if (w === "do") {
      IMP.fase = "DO";
      laadImport(DO_CSV, "Voorbeeld OTL-export DO.csv");
    } else laadImport(DOCUMENTEN_CSV, "Voorbeeld documentenlijst.csv");
  },
  "imp-uitvoeren": () => void (IMP.soort === "objecten" && nietInPortaal() ? null : voerImportUit()),
  "dlg-sluit": () => sluitDialoog(),
};

const WIJZIG: Record<string, (el: HTMLInputElement & HTMLSelectElement) => void> = {
  ik: (el) => zetIk(el.value),
  overgang: (el) => {
    if (el.value) void R.overgang(el.dataset.id!, el.value as m.OvergangActie);
  },
  eigenaar: (el) => doe((q) => m.werkBij(q, S.ik, el.dataset.id!, { eigenaar: el.value || null }), "Eigenaar gewijzigd"),
  rol: (el) => (S.portaalModus ? teamInPortaal() : doe((q) => m.wijzigRol(q, S.ik, el.dataset.id!, el.value as m.Rol), "Rol gewijzigd")) ?? herteken(),
  delegatie: (el) => doe((q) => m.delegeer(q, S.ik, el.dataset.id!, el.checked), el.checked ? "Delegatie gegeven" : "Delegatie ingetrokken") ?? herteken(),
  "obj-eigenaar": (el) => doe((q) => m.zetEigenaar(q, S.ik, el.dataset.code!, el.value || null), "Verantwoordelijke gewijzigd"),
  onderliggend: (el) => {
    S.onderliggend = el.checked;
    herteken();
  },
  "obj-fase": (el) => {
    S.objectFase = el.value;
    herteken();
  },
  "imp-fase": (el) => (IMP.fase = el.value),
};

const FORMULIEREN: Record<string, (form: HTMLFormElement, fd: FormData) => void> = {
  registratie: (form) => R.bewaarFormulier(form),
  voortgang: (form, fd) => doe((q) => m.voegVoortgangToe(q, S.ik, form.dataset.id!, String(fd.get("tekst"))), "Voortgang vastgelegd"),
  snel: (_f, fd) => void snelMelden(String(fd.get("t") ?? "")),
  project: (_f, fd) =>
    doe(
      (q) =>
        m.wijzigProjectgegevens(q, S.ik, {
          // In het portaal zijn naam en nummer uitgeschakeld (niet in het formulier): dan niet wijzigen.
          ...(fd.has("naam") ? { naam: String(fd.get("naam")) } : {}),
          ...(fd.has("nummer") ? { nummer: String(fd.get("nummer")) } : {}),
          opdrachtgever: String(fd.get("opdrachtgever")),
          inboxDrempel: Number(fd.get("drempel")),
        }),
      "Projectgegevens opgeslagen",
    ),
  teamlid: (_f, fd) => S.portaalModus ? teamInPortaal() : doe((q) => m.voegToeAanTeam(q, S.ik, { naam: String(fd.get("naam")), rol: fd.get("rol") as m.Rol }), "Teamlid toegevoegd"),
  "doc-objecten": (_f, fd) => doe((q) => m.zetDocumentObjecten(q, S.ik, S.document!, codes(fd)), "Objecten opgeslagen"),
  revisie: (_f, fd) => doe((q) => m.legRevisieVast(q, S.ik, S.document!, String(fd.get("rev"))), "Revisie vastgelegd"),
};

function koppel() {
  document.addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!(e.target as HTMLElement).closest("#pop") && !el?.matches('[data-act="filter"]')) sluitFilter();
    if (!el || (el as HTMLButtonElement).disabled) return;
    const act = el.dataset.act!;
    if (filterActie(act, el)) return;
    const f = ACTIES[act];
    if (!f) return;
    e.preventDefault();
    Promise.resolve(f(el, e)).catch((err) => toast(foutTekst(err), true));
  });
  document.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement & HTMLSelectElement;
    if (el.closest("#pop")) return filterInvoer(el);
    const f = el.dataset.change && WIJZIG[el.dataset.change];
    if (f) f(el);
  });
  document.addEventListener("input", (e) => {
    const el = e.target as HTMLElement;
    if (el.matches("#pop [data-pop-tekst]")) filterInvoer(el);
  });
  document.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement;
    const naam = form.dataset.form;
    if (!naam || !FORMULIEREN[naam]) return;
    e.preventDefault();
    FORMULIEREN[naam](form, new FormData(form));
  });
  document.addEventListener("keydown", (e) => {
    const el = e.target as HTMLElement;
    if (e.key === "Enter" && el.matches("[data-kiezer-invoer]")) {
      e.preventDefault();
      kiezerToevoegen(el);
      return;
    }
    if (e.key === "Escape" && $("#pop")) return sluitFilter();
    const invoer = el.matches("input, textarea, select, [contenteditable]");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void opslaan();
    } else if (!invoer && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      ongedaan(!e.shiftKey);
    } else if (!invoer && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      ongedaan(false);
    }
  });
  window.addEventListener("beforeunload", (e) => {
    if (S.portaalModus) {
      if (!PT.weg && PT.bewaarder?.openstaand()) e.preventDefault();
      return;
    }
    if (S.p && S.gewijzigd && !S.handle) e.preventDefault();
  });
}

tekenSchil();
zetTekenaar(teken);
koppel();
(window as unknown as { logboek: unknown }).logboek = { S, m };
// Vanuit het Projectportaal geopend (context in sessionStorage of de hash): portaalmodus aan vóór het laden.
// Zonder context werkt de lichte versie zoals altijd.
S.portaalModus = heeftPortaalContext();
teken();
if (S.portaalModus) void startPortaal();
