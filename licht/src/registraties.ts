/** De vijf overzichten (issues, afwijkingen, wijzigingen, ontwerpkeuzes, raakvlakken) met het paneel onder de tabel. */
import * as m from "./model";
import { STATUS_LABEL, TYPE_LABEL, BRON_LABEL } from "@/domain/labels";
import { VELDEN, type Veld } from "@/lib/veldconfig";
import { SOORTEN } from "@/lib/soorten";
import { S, h, datum, datumTijd, doe, toast, vraag, bevestig, kiezer, codes, herteken, filterVoorstel, type Kol } from "./kern";
import { tabel } from "./tabel";
import { registratieBinnenFilter } from "./portaal";

const KEUZE: Record<string, Record<string, string>> = {
  prioriteit: { hoog: "Hoog", normaal: "Normaal", laag: "Laag" },
  aanleiding: { opdrachtgever: "Opdrachtgever", intern: "Intern", extern: "Extern" },
  soort: { fysiek: "Fysiek", functioneel: "Functioneel", ruimtelijk: "Ruimtelijk" },
};
const INSTEMMING: Record<string, string> = { aangevraagd: "Aangevraagd", verleend: "Verleend", geweigerd: "Geweigerd" };
const d = (r: m.Registratie, k: string) => (r.details[k] as string | undefined) ?? "";
export const instemmingTekst = (r: m.Registratie) => {
  const i = r.details.instemming as { nodig?: boolean; status?: string } | undefined;
  return !i?.nodig ? "Niet nodig" : INSTEMMING[i.status ?? ""] ?? "Nog aan te vragen";
};
const NIEUW: Record<m.RegistratieType, string> = {
  issue: "Nieuw issue",
  afwijking: "Nieuwe afwijking",
  wijziging: "Nieuwe wijziging",
  ontwerpkeuze: "Nieuwe ontwerpkeuze",
  raakvlak: "Nieuwe raakvlakafspraak",
};

type Extra = { kol: Kol; waarde: (r: m.Registratie) => string; sorteer?: (r: m.Registratie) => string };
const objectenKol: Extra = { kol: { sleutel: "objecten", kop: "Objecten", mono: true }, waarde: m.objectenTekst };
const EXTRA: Record<m.RegistratieType, Extra[]> = {
  issue: [
    objectenKol,
    { kol: { sleutel: "prioriteit", kop: "Prioriteit" }, waarde: (r) => KEUZE.prioriteit[d(r, "prioriteit")] ?? "", sorteer: (r) => ({ hoog: "1", normaal: "2", laag: "3" })[d(r, "prioriteit")] ?? "" },
    { kol: { sleutel: "streefdatum", kop: "Streefdatum" }, waarde: (r) => datum(d(r, "streefdatum")), sorteer: (r) => d(r, "streefdatum") },
    { kol: { sleutel: "voortgang", kop: "Laatste voortgang", breed: true }, waarde: (r) => (r.voortgang[0] ? `${datum(r.voortgang[0].op)}: ${r.voortgang[0].tekst}` : ""), sorteer: (r) => r.voortgang[0]?.op ?? "" },
  ],
  afwijking: [objectenKol, { kol: { sleutel: "afwijkingVan", kop: "Afwijking van", breed: true }, waarde: (r) => d(r, "afwijkingVan") }, { kol: { sleutel: "instemming", kop: "Instemming OG" }, waarde: instemmingTekst }],
  wijziging: [objectenKol, { kol: { sleutel: "aanleiding", kop: "Aanleiding" }, waarde: (r) => KEUZE.aanleiding[d(r, "aanleiding")] ?? "" }, { kol: { sleutel: "instemming", kop: "Instemming OG" }, waarde: instemmingTekst }],
  ontwerpkeuze: [objectenKol, { kol: { sleutel: "gekozen", kop: "Gekozen", breed: true }, waarde: (r) => d(r, "gekozen") }],
  raakvlak: [
    { kol: { sleutel: "kanten", kop: "Kanten", mono: true }, waarde: (r) => r.kanten.map((k) => k.object).join(" ↔ ") },
    { kol: { sleutel: "soort", kop: "Soort" }, waarde: (r) => KEUZE.soort[d(r, "soort")] ?? "" },
    { kol: { sleutel: "akkoord", kop: "Akkoord" }, waarde: (r) => `${r.kanten.filter((k) => k.afgestemdOp).length}/${r.kanten.length} afgestemd` },
  ],
};

export function kolommen(type: m.RegistratieType): Kol[] {
  return [
    { sleutel: "nummer", kop: "Nr.", mono: true },
    { sleutel: "titel", kop: "Titel", breed: true },
    ...EXTRA[type].map((e) => e.kol),
    { sleutel: "status", kop: "Status" },
    { sleutel: "eigenaar", kop: "Eigenaar" },
    { sleutel: "fase", kop: "Fase" },
  ];
}

export function rijen(p: m.Project, type: m.RegistratieType) {
  const f = S.portaalFilter;
  return p.registraties
    .filter((r) => r.type === type && (!f || registratieBinnenFilter(p, r, f.codes)))
    .sort((a, b) => a.nummer.localeCompare(b.nummer))
    .map((r) => ({
      id: r.id,
      klasse: ["vervallen", "vervangen"].includes(r.status) ? "off" : "",
      waarden: {
        nummer: r.nummer,
        titel: r.titel,
        status: STATUS_LABEL[r.status] ?? r.status,
        eigenaar: r.eigenaar ? m.naamVan(p, r.eigenaar) : "",
        fase: r.fase,
        ...Object.fromEntries(EXTRA[type].map((e) => [e.kol.sleutel, e.waarde(r)])),
      },
      sorteer: Object.fromEntries(EXTRA[type].filter((e) => e.sorteer).map((e) => [e.kol.sleutel, e.sorteer!(r)])),
    }));
}

export function overzicht(type: m.RegistratieType) {
  const p = S.p!;
  const s = SOORTEN.find((x) => x.type === type)!;
  const beoordelaar = m.magBeoordelen(p, S.ik);
  const open = S.open[type] && p.registraties.some((r) => r.id === S.open[type]) ? S.open[type]! : null;
  const r = open ? m.haal(p, open) : null;
  return `<div class="page-head"><div><h1>${h(s.titel)}</h1><div class="sub">${h(s.uitleg)}</div></div>
    <div class="row-inline"><button class="btn" data-act="excel-overzicht" data-type="${type}">Naar Excel</button>${
      beoordelaar
        ? `<button class="btn primary" data-act="nieuw-direct" data-type="${type}">${h(NIEUW[type])}</button>`
        : `<button class="btn primary" data-act="nieuwe-melding" data-type="${type}">${type === "issue" ? "Nieuw issue melden" : "Nieuwe melding"}</button>`
    }</div></div>
    ${tabel(type, kolommen(type), rijen(p, type), { open, act: "open-registratie", leeg: `Nog geen ${s.titel.toLowerCase()}.` })}
    ${r ? `<section class="card paneel" id="paneel">${paneel(r)}</section>` : ""}`;
}

// ---------- Paneel ----------

const pill = (status: string) => `<span class="pill st-${h(status)}">${h(STATUS_LABEL[status] ?? status)}</span>`;
const link = (p: m.Project, id: string) => {
  const r = p.registraties.find((x) => x.id === id);
  return r ? `<button type="button" class="link" data-act="ga-naar" data-id="${h(r.id)}">${h(r.nummer)}</button> ${h(r.titel)}` : "?";
};

export function paneel(r: m.Registratie) {
  const p = S.p!;
  const overgangen = m.mogelijkeOvergangen(p, S.ik, r.id);
  const corrigeer = S.correctie && m.magCorrigeren(p, S.ik, r);
  const bewerk = m.bewerkbaar(r) || corrigeer;
  const eigenaarKeuze = m.magBeoordelen(p, S.ik) && !["vervangen", "vervallen"].includes(r.status) && r.type !== "raakvlak";
  return `<div class="pn-head">
      <div><div class="label">${h(TYPE_LABEL[r.type])} · fase ${h(r.fase)}</div><h2><span class="mono">${h(r.nummer)}</span> ${h(r.titel)}</h2>
      <div class="pn-meta">${pill(r.status)}<span>Opgesteld door ${h(m.naamVan(p, r.door))} op ${h(datum(r.op))}</span>${
        r.type !== "raakvlak" ? `<span>Eigenaar: ${eigenaarKeuze ? eigenaarSelect(r) : h(r.eigenaar ? m.naamVan(p, r.eigenaar) : "–")}</span>` : ""
      }${r.goedgekeurd ? `<span>${r.type === "raakvlak" ? "Vastgesteld" : "Goedgekeurd"} door ${h(m.naamVan(p, r.goedgekeurd.door))} op ${h(datum(r.goedgekeurd.op))}${r.goedgekeurd.onderDelegatie ? " (onder delegatie)" : ""}</span>` : ""}${
        r.verwerkt ? `<span>Verwerkt op ${h(datum(r.verwerkt.op))}</span>` : ""
      }</div></div>
      <div class="row-inline">${
        overgangen.length
          ? `<select class="status-menu" data-change="overgang" data-id="${h(r.id)}" aria-label="Status wijzigen"><option value="">Status wijzigen…</option>${overgangen.map((o) => `<option value="${o.actie}">${h(o.label)}</option>`).join("")}</select>`
          : ""
      }${m.magCorrigeren(p, S.ik, r) ? `<button class="btn sm${S.correctie ? " primary" : ""}" data-act="correctie">${S.correctie ? "Tekstcorrectie aan" : "Tekstcorrectie"}</button>` : ""}<button class="btn sm" data-act="sluit-paneel" data-type="${r.type}">Sluiten</button></div>
    </div>
    ${r.status === "afgewezen" && r.afwijsToelichting ? `<div class="melding warn"><b>Afgewezen:</b> ${h(r.afwijsToelichting)}</div>` : ""}
    ${r.vervangenDoor ? `<div class="melding">Vervangen door ${link(p, r.vervangenDoor)}</div>` : ""}
    ${!bewerk && r.status === "ter_goedkeuring" ? `<div class="melding">Staat ter goedkeuring; de inhoud ligt vast. Laat hem afwijzen om nog te wijzigen.</div>` : ""}
    ${corrigeer ? `<div class="melding warn">Tekstcorrectie: je past de tekst aan van een vastgelegde registratie. Dit komt in de historie.</div>` : ""}
    <div class="pn-grid">
      <div class="pn-main">${bewerk ? formulier(r, corrigeer) : weergave(r)}</div>
      <div class="pn-side">
        ${["afwijking", "wijziging", "ontwerpkeuze"].includes(r.type) ? instemmingBlok(r) : ""}
        ${r.type === "issue" ? voortgangBlok(r) : ""}
        ${r.type === "raakvlak" ? kantenBlok(r) : koppelingenBlok(r, bewerk && !corrigeer)}
        ${relatiesBlok(r)}
        ${historieBlok(r)}
      </div>
    </div>`;
}

function eigenaarSelect(r: m.Registratie) {
  const p = S.p!;
  return `<select data-change="eigenaar" data-id="${h(r.id)}"><option value="">–</option>${p.team
    .map((t) => `<option value="${h(t.id)}"${t.id === r.eigenaar ? " selected" : ""}>${h(t.naam)}</option>`)
    .join("")}</select>`;
}

function veldWaarde(r: m.Registratie, v: Veld) {
  const w = r.details[v.sleutel];
  if (v.soort === "keuze") return KEUZE[v.sleutel]?.[w as string] ?? "";
  if (v.soort === "datum") return datum(w as string);
  if (v.soort === "groep")
    return v.delen
      .map(([k, l]) => ((w as Record<string, string>)?.[k] ? `${l}: ${(w as Record<string, string>)[k]}` : ""))
      .filter(Boolean)
      .join("\n");
  if (v.soort === "lijst") return ((w as string[]) ?? []).join("\n");
  if (v.soort === "alternatieven")
    return ((w as { naam: string; voordelen?: string; nadelen?: string }[]) ?? [])
      .map((a) => `${a.naam}${a.voordelen ? ` — voordelen: ${a.voordelen}` : ""}${a.nadelen ? ` — nadelen: ${a.nadelen}` : ""}`)
      .join("\n");
  return (w as string) ?? "";
}

function weergave(r: m.Registratie) {
  const rij = (l: string, w: string) => `<dt>${h(l.replace(/ \*.*$/, "").replace(/ \(.*\)$/, ""))}</dt><dd>${w ? h(w) : '<span class="muted">–</span>'}</dd>`;
  return `<dl class="velden">${rij("Omschrijving", r.omschrijving)}${VELDEN[r.type].map((v) => rij(v.label, veldWaarde(r, v))).join("")}</dl>`;
}

function formulier(r: m.Registratie, correctie: boolean) {
  const veld = (v: Veld) => {
    const w = r.details[v.sleutel];
    const naam = `d.${v.sleutel}`;
    switch (v.soort) {
      case "tekst":
        return `<label class="full">${h(v.label)}<input name="${naam}" value="${h(w ?? "")}"></label>`;
      case "datum":
        return `<label>${h(v.label)}<input type="date" name="${naam}" value="${h(w ?? "")}"></label>`;
      case "lang":
        return `<label class="full">${h(v.label)}<textarea name="${naam}" rows="3">${h(w ?? "")}</textarea></label>`;
      case "keuze":
        return `<label>${h(v.label)}<select name="${naam}"><option value="">–</option>${v.opties.map(([k, l]) => `<option value="${k}"${w === k ? " selected" : ""}>${h(l)}</option>`).join("")}</select></label>`;
      case "lijst":
        return `<label class="full">${h(v.label)}<textarea name="${naam}" rows="3">${h(((w as string[]) ?? []).join("\n"))}</textarea></label>`;
      case "groep":
        return `<fieldset class="full"><legend>${h(v.label)}</legend><div class="grid2">${v.delen
          .map(([k, l]) => `<label>${h(l)}<input name="${naam}.${k}" value="${h((w as Record<string, string>)?.[k] ?? "")}"></label>`)
          .join("")}</div></fieldset>`;
      case "alternatieven": {
        const lijst = [...((w as { naam: string; voordelen?: string; nadelen?: string }[]) ?? [])];
        while (lijst.length < 3) lijst.push({ naam: "" });
        lijst.push({ naam: "" });
        return `<fieldset class="full"><legend>${h(v.label)}</legend>${lijst
          .map(
            (a, i) =>
              `<div class="alt"><input name="alt.${i}.naam" placeholder="Alternatief ${i + 1}" value="${h(a.naam)}"><input name="alt.${i}.voordelen" placeholder="Voordelen" value="${h(a.voordelen ?? "")}"><input name="alt.${i}.nadelen" placeholder="Nadelen" value="${h(a.nadelen ?? "")}"></div>`,
          )
          .join("")}</fieldset>`;
      }
    }
  };
  return `<form class="reg-form" data-form="registratie" data-id="${h(r.id)}" data-correctie="${correctie ? "1" : ""}">
    <label class="full">Titel<input name="titel" value="${h(r.titel)}" required></label>
    <label class="full">Omschrijving<textarea name="omschrijving" rows="3">${h(r.omschrijving)}</textarea></label>
    ${VELDEN[r.type].map(veld).join("")}
    <div class="full row-inline"><button class="btn primary">${correctie ? "Correctie opslaan" : "Opslaan"}</button>${
      !correctie && ["concept", "afgewezen"].includes(r.status) && r.type !== "raakvlak" ? '<span class="hint">Velden met * zijn nodig om ter goedkeuring aan te bieden.</span>' : ""
    }</div>
  </form>`;
}

/** Leest het formulier terug naar een patch voor werkBij. */
export function leesFormulier(form: HTMLFormElement, r: m.Registratie) {
  const fd = new FormData(form);
  const details: Record<string, unknown> = {};
  for (const v of VELDEN[r.type]) {
    const naam = `d.${v.sleutel}`;
    if (v.soort === "groep") {
      const g: Record<string, string> = {};
      for (const [k] of v.delen) {
        const w = String(fd.get(`${naam}.${k}`) ?? "").trim();
        if (w) g[k] = w;
      }
      details[v.sleutel] = g;
    } else if (v.soort === "lijst") {
      details[v.sleutel] = String(fd.get(naam) ?? "")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (v.soort === "alternatieven") {
      const alt: { naam: string; voordelen?: string; nadelen?: string }[] = [];
      for (let i = 0; fd.has(`alt.${i}.naam`); i++) {
        const naamAlt = String(fd.get(`alt.${i}.naam`)).trim();
        if (!naamAlt) continue;
        const voordelen = String(fd.get(`alt.${i}.voordelen`) ?? "").trim();
        const nadelen = String(fd.get(`alt.${i}.nadelen`) ?? "").trim();
        alt.push({ naam: naamAlt, ...(voordelen ? { voordelen } : {}), ...(nadelen ? { nadelen } : {}) });
      }
      details[v.sleutel] = alt;
    } else {
      const w = String(fd.get(naam) ?? "").trim();
      if (w) details[v.sleutel] = w;
      else if (r.details[v.sleutel] !== undefined) details[v.sleutel] = v.soort === "keuze" || v.soort === "datum" ? undefined : "";
    }
  }
  // Lege keuzes en datums kunnen niet leeg in het schema; die halen we weg.
  for (const k of Object.keys(details)) if (details[k] === undefined) delete details[k];
  return { titel: String(fd.get("titel") ?? ""), omschrijving: String(fd.get("omschrijving") ?? ""), details };
}

export function bewaarFormulier(form: HTMLFormElement) {
  const r = m.haal(S.p!, form.dataset.id!);
  const patch = leesFormulier(form, r);
  const correctie = form.dataset.correctie === "1";
  doe((p) => {
    // Gewiste keuze- of datumvelden verwijderen we expliciet uit de details.
    const reg = m.haal(p, r.id);
    for (const v of VELDEN[r.type]) if ((v.soort === "keuze" || v.soort === "datum") && !(v.sleutel in patch.details)) delete reg.details[v.sleutel];
    m.werkBij(p, S.ik, r.id, patch, { correctie });
  }, correctie ? "Tekstcorrectie opgeslagen" : "Opgeslagen");
  if (correctie) S.correctie = false;
}

function instemmingBlok(r: m.Registratie) {
  const i = (r.details.instemming as { nodig?: boolean; status?: string; datum?: string; referentie?: string } | undefined) ?? { nodig: false };
  const kan = r.status !== "vervangen";
  return `<div class="blok"><div class="label">Instemming opdrachtgever</div>
    <p><b>${h(instemmingTekst(r))}</b>${i.referentie ? ` · ${h(i.referentie)}` : ""}${i.datum ? ` · ${h(datum(i.datum))}` : ""}</p>
    ${kan ? `<button class="btn sm" data-act="instemming" data-id="${h(r.id)}">Instemming bijwerken</button>` : ""}</div>`;
}

function voortgangBlok(r: m.Registratie) {
  const p = S.p!;
  const kan = ["open", "in_behandeling"].includes(r.status);
  return `<div class="blok"><div class="label">Voortgang</div>
    ${kan ? `<form data-form="voortgang" data-id="${h(r.id)}" class="stack"><textarea name="tekst" rows="2" placeholder="Wat is er gebeurd of afgesproken?"></textarea><div><button class="btn sm primary">Voortgang vastleggen</button></div></form>` : ""}
    ${r.voortgang.length ? `<ul class="tijdlijn">${r.voortgang.map((v) => `<li><small>${h(datumTijd(v.op))} · ${h(m.naamVan(p, v.door))}</small>${h(v.tekst)}</li>`).join("")}</ul>` : '<p class="muted">Nog geen voortgang vastgelegd.</p>'}</div>`;
}

function kantenBlok(r: m.Registratie) {
  const p = S.p!;
  const mag = (k: m.Kant) => k.verantwoordelijke === S.ik || m.isOntwerpleider(p, S.ik);
  return `<div class="blok"><div class="label">Kanten van de afspraak</div>
    <table class="list compact"><thead><tr><th>Object</th><th>Verantwoordelijke</th><th>Afgestemd</th><th>Verwerkt</th></tr></thead><tbody>${r.kanten
      .map((k, i) => {
        const o = m.object(p, k.object);
        const afg = k.afgestemdOp
          ? `${h(datum(k.afgestemdOp))}${k.bron ? `<br><small>${h(k.bron)}</small>` : ""}`
          : r.status === "concept" && mag(k)
            ? `<button class="btn sm good" data-act="kant-afgestemd" data-id="${h(r.id)}" data-index="${i}">Afgestemd</button>`
            : '<span class="muted">open</span>';
        const verw = k.verwerktOp
          ? h(datum(k.verwerktOp))
          : r.status === "afgestemd" && mag(k)
            ? `<button class="btn sm good" data-act="kant-verwerkt" data-id="${h(r.id)}" data-index="${i}">Verwerkt</button>`
            : '<span class="muted">–</span>';
        return `<tr><td><span class="mono">${h(k.object)}</span><br><small>${h(o?.naam ?? "")}${o?.extern ? ` · extern (${h(o.eigenaarOrganisatie ?? "")})` : ""}</small></td><td>${h(k.verantwoordelijke ? m.naamVan(p, k.verantwoordelijke) : "– (geen eigenaar)")}</td><td>${afg}</td><td>${verw}</td></tr>`;
      })
      .join("")}</tbody></table>
    <p class="hint">Elke kant stemt af en verwerkt. Daarna geeft de ontwerpleider of ontwerpmanager het eindoordeel via het statusmenu.</p></div>`;
}

function koppelingenBlok(r: m.Registratie, bewerk: boolean) {
  const p = S.p!;
  const tekst = (k: m.Koppeling) =>
    k.soort === "exemplaar"
      ? `<span class="mono">${h(k.object)}</span> ${h(m.object(p, k.object)?.naam ?? "")}`
      : `alle <b>${h(k.toepassing ?? k.objecttype)}</b>${k.bereik ? ` in <span class="mono">${h(k.bereik)}</span>` : ""} <small class="muted">(type)</small>`;
  return `<div class="blok"><div class="label">Gekoppelde objecten</div>
    ${r.koppelingen.length ? `<ul class="koppel">${r.koppelingen.map((k, i) => `<li>${tekst(k)}${k.teHerkoppelen ? ' <span class="tag warn">te herkoppelen</span>' : ""}${bewerk && !k.teHerkoppelen ? ` <button class="x" data-act="koppeling-weg" data-id="${h(r.id)}" data-index="${i}" aria-label="Verwijderen">×</button>` : ""}</li>`).join("")}</ul>` : '<p class="muted">Nog niet gekoppeld.</p>'}
    ${bewerk ? `<div class="row-inline"><button class="btn sm" data-act="koppel-object" data-id="${h(r.id)}">+ Object</button><button class="btn sm" data-act="koppel-type" data-id="${h(r.id)}">+ Alle objecten van een type</button></div>` : ""}</div>`;
}

function relatiesBlok(r: m.Registratie) {
  const p = S.p!;
  const regels: string[] = [];
  for (const x of r.relaties) regels.push(`${{ vervangt: "Vervangt", lost_op: "Opgelost door", verfijnt: "Verfijnt" }[x.soort]} ${link(p, x.naar)}`);
  for (const o of p.registraties)
    for (const x of o.relaties)
      if (x.naar === r.id && x.soort === "lost_op") regels.push(`Lost op ${link(p, o.id)}`);
      else if (x.naar === r.id && x.soort === "vervangt" && o.id !== r.vervangenDoor) regels.push(`Vervanging in voorbereiding: ${link(p, o.id)}`);
  for (const b of r.bronnen) {
    const mel = p.meldingen.find((x) => x.id === b);
    if (mel) regels.push(`Bron: melding <span class="mono">${h(mel.nummer)}</span> ${h(mel.titel)} <small class="muted">(${h(BRON_LABEL[mel.bron])}${mel.bronRef ? `: ${h(mel.bronRef)}` : ""})</small>`);
  }
  const opgenomen = m.opgenomenIn(p, r.id);
  if (opgenomen.length) regels.push(`Opgenomen in ${h(opgenomen.join(", "))}`);
  return regels.length ? `<div class="blok"><div class="label">Relaties en bronnen</div><ul class="koppel">${regels.map((x) => `<li>${x}</li>`).join("")}</ul></div>` : "";
}

function historieBlok(r: m.Registratie) {
  const p = S.p!;
  return `<details class="blok"><summary class="label">Historie (${r.historie.length})</summary><ul class="tijdlijn">${[...r.historie]
    .reverse()
    .map((g) => `<li><small>${h(datumTijd(g.op))} · ${h(m.naamVan(p, g.door))}</small>${h(g.actie)}${g.info ? `: ${h(g.info)}` : ""}</li>`)
    .join("")}</ul></details>`;
}

// ---------- Handelingen ----------

export async function overgang(id: string, actie: m.OvergangActie) {
  const p = S.p!;
  const r = m.haal(p, id);
  const o = m.mogelijkeOvergangen(p, S.ik, id).find((x) => x.actie === actie);
  if (!o) return;
  const invoer: m.OvergangInvoer = {};
  if (o.vraagt === "toelichting") {
    const fd = await vraag(`${r.nummer} afwijzen`, `<label>Toelichting voor de opsteller<textarea name="t" rows="3" autofocus></textarea></label>`, {
      ok: "Afwijzen",
      gevaar: true,
      controle: (f) => (String(f.get("t")).trim() ? null : "Toelichting is verplicht"),
    });
    if (!fd) return herteken();
    invoer.toelichting = String(fd.get("t"));
  } else if (o.vraagt === "reden") {
    const fd = await vraag(`${r.nummer} laten vervallen`, `<label>Reden<textarea name="t" rows="3" autofocus></textarea></label>`, {
      ok: "Laten vervallen",
      gevaar: true,
      controle: (f) => (String(f.get("t")).trim() ? null : "Reden is verplicht"),
    });
    if (!fd) return herteken();
    invoer.reden = String(fd.get("t"));
  } else if (o.vraagt === "oplossing") {
    const kandidaten = p.registraties.filter((x) => x.id !== id && !["vervallen", "vervangen"].includes(x.status)).sort((a, b) => a.nummer.localeCompare(b.nummer));
    if (!kandidaten.length) {
      toast("Er is nog geen registratie die dit issue oplost. Maak eerst de afwijking, wijziging of ontwerpkeuze aan.", true);
      return herteken();
    }
    const fd = await vraag(
      `${r.nummer} oplossen`,
      `<p>Een issue is opgelost door een andere registratie, bijvoorbeeld een ontwerpkeuze of wijziging.</p><label>Opgelost door<select name="o" autofocus>${kandidaten
        .map((x) => `<option value="${h(x.id)}">${h(x.nummer)} — ${h(x.titel)} (${h(STATUS_LABEL[x.status] ?? x.status)})</option>`)
        .join("")}</select></label>`,
      { ok: "Opgelost" },
    );
    if (!fd) return herteken();
    invoer.oplossing = String(fd.get("o"));
  } else if (o.vraagt === "opmerking_kanten") {
    const fd = await vraag(
      `${r.nummer}: eindoordeel niet akkoord`,
      `<label>Opmerking<textarea name="t" rows="3" autofocus></textarea></label><div class="lbl">Welke kant(en) moeten nog actie ondernemen?</div>${r.kanten
        .map((k, i) => `<label class="check-rij"><input type="checkbox" name="k" value="${i}"> <span class="mono">${h(k.object)}</span> ${h(m.naamVan(p, k.verantwoordelijke))}</label>`)
        .join("")}`,
      { ok: "Terugsturen", gevaar: true, controle: (f) => (!String(f.get("t")).trim() ? "Opmerking is verplicht" : !f.getAll("k").length ? "Kies minstens één kant" : null) },
    );
    if (!fd) return herteken();
    invoer.opmerking = String(fd.get("t"));
    invoer.kanten = fd.getAll("k").map(Number);
  } else if (actie === "vervangen") {
    if (!(await bevestig(`${r.nummer} vervangen`, "Er wordt een nieuwe registratie aangemaakt met dezelfde inhoud. Zodra die is goedgekeurd of vastgesteld, krijgt deze registratie de status Vervangen.", "Nieuwe versie maken")))
      return herteken();
  }
  const uit = doe((q) => m.voerOvergangUit(q, S.ik, id, actie, invoer), (x) => (x.nieuwNummer ? `${x.nieuwNummer} aangemaakt als vervanging` : `Status: ${STATUS_LABEL[m.haal(S.p!, id).status] ?? ""}`));
  if (!uit) return herteken();
  if (uit.nieuwNummer) {
    const nieuw = m.opNummer(S.p!, uit.nieuwNummer);
    if (nieuw) gaNaar(nieuw.id);
  }
}

export function gaNaar(id: string) {
  const r = S.p!.registraties.find((x) => x.id === id);
  if (!r) return;
  S.tab = r.type;
  S.open[r.type] = r.id;
  S.correctie = false;
  herteken();
  requestAnimationFrame(() => document.getElementById("paneel")?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

export async function nieuwDirect(type: m.RegistratieType) {
  const fd = await vraag(
    NIEUW[type],
    `<label>Titel<input name="titel" autofocus></label>${kiezer("objecten", filterVoorstel(), type === "raakvlak" ? "Objecten (minstens twee, op hetzelfde niveau)" : "Objecten")}<p class="hint">De registratie opent onder de tabel; daar vul je de overige velden in.</p>`,
    { ok: "Aanmaken", controle: (f) => (String(f.get("titel")).trim() ? null : "Titel is verplicht") },
  );
  if (!fd) return;
  const uit = doe((p) => m.maakDirect(p, S.ik, { type, titel: String(fd.get("titel")), objecten: codes(fd) }), (x) => `${x.nummer} aangemaakt`);
  if (uit) gaNaar(uit.id);
}

export async function instemming(id: string) {
  const r = m.haal(S.p!, id);
  const i = (r.details.instemming as { nodig?: boolean; status?: string; datum?: string; referentie?: string } | undefined) ?? { nodig: false };
  const fd = await vraag(
    `Instemming opdrachtgever — ${r.nummer}`,
    `<label class="check-rij"><input type="checkbox" name="nodig"${i.nodig ? " checked" : ""}> Instemming van de opdrachtgever is nodig</label>
     <label>Status<select name="status"><option value="">Nog aan te vragen</option>${Object.entries(INSTEMMING).map(([k, l]) => `<option value="${k}"${i.status === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
     <label>Datum<input type="date" name="datum" value="${h(i.datum ?? "")}"></label>
     <label>Referentie (bijv. RFC- of briefnummer)<input name="referentie" value="${h(i.referentie ?? "")}"></label>`,
  );
  if (!fd) return;
  const nodig = fd.get("nodig") === "on";
  const status = String(fd.get("status") || "");
  const dat = String(fd.get("datum") || "");
  const ref = String(fd.get("referentie") || "").trim();
  doe((p) => m.zetInstemming(p, S.ik, id, { nodig, ...(nodig && status ? { status } : {}), ...(nodig && dat ? { datum: dat } : {}), ...(nodig && ref ? { referentie: ref } : {}) }), "Instemming bijgewerkt");
}

export async function kant(id: string, index: number, stap: "afgestemd" | "verwerkt") {
  const p = S.p!;
  const r = m.haal(p, id);
  const k = r.kanten[index];
  if (stap === "afgestemd") {
    let bron: string | undefined;
    if (m.object(p, k.object)?.extern) {
      const fd = await vraag(
        `Akkoord ${k.object}`,
        `<p>Dit is een extern object. Leg vast waaruit het akkoord van de externe partij blijkt.</p><label>Bron (mail, brief, overleg)<input name="b" autofocus></label>`,
        { ok: "Afgestemd", controle: (f) => (String(f.get("b")).trim() ? null : "Bron is verplicht") },
      );
      if (!fd) return;
      bron = String(fd.get("b"));
    }
    doe((q) => m.kantAfgestemd(q, S.ik, id, index, bron), `${k.object} afgestemd`);
  } else doe((q) => m.kantVerwerkt(q, S.ik, id, index), `${k.object} verwerkt`);
}

export async function koppelObject(id: string) {
  const fd = await vraag("Object koppelen", kiezer("objecten", []), { ok: "Koppelen" });
  if (!fd) return;
  const nieuw = codes(fd);
  if (!nieuw.length) return;
  doe((p) => {
    const r = m.haal(p, id);
    const rest = r.koppelingen.filter((k) => !k.teHerkoppelen);
    m.werkBij(p, S.ik, id, { koppelingen: [...rest, ...nieuw.filter((c) => !rest.some((k) => k.soort === "exemplaar" && k.object === c)).map((object) => ({ soort: "exemplaar" as const, object }))] });
  }, "Gekoppeld");
}

export async function koppelType(id: string) {
  const p = S.p!;
  const typen = [...new Set(m.actieveObjecten(p).filter((o) => o.niveau <= 3).map((o) => `${o.objecttype}|${o.toepassing ?? ""}`))].sort();
  const fd = await vraag(
    "Alle objecten van een type koppelen",
    `<p>Bijvoorbeeld een afwijking die voor alle steunpunten geldt. Nieuwe objecten van dit type tellen na een import automatisch mee.</p>
     <label>Type en toepassing<select name="t" autofocus>${typen.map((t) => { const [ot, tp] = t.split("|"); return `<option value="${h(t)}">${h(tp ? `${tp} (${ot})` : ot)}</option>`; }).join("")}</select></label>
     <label>Binnen object (leeg = hele project)<input name="bereik" list="dl-objecten" placeholder="Code, bijvoorbeeld VN"></label>`,
    { ok: "Koppelen" },
  );
  if (!fd) return;
  const [objecttype, toepassing] = String(fd.get("t")).split("|");
  const bereikTekst = String(fd.get("bereik") ?? "").trim();
  const bereik = bereikTekst ? (m.object(p, bereikTekst) ? bereikTekst : null) : null;
  if (bereikTekst && !bereik) return toast(`Object "${bereikTekst}" bestaat niet`, true);
  doe((q) => {
    const r = m.haal(q, id);
    m.werkBij(q, S.ik, id, { koppelingen: [...r.koppelingen.filter((k) => !k.teHerkoppelen), { soort: "type", objecttype, toepassing: toepassing || null, bereik }] });
  }, "Gekoppeld");
}

export function koppelingWeg(id: string, index: number) {
  doe((p) => {
    const r = m.haal(p, id);
    const rest = r.koppelingen.filter((k, i) => i !== index && !k.teHerkoppelen);
    m.werkBij(p, S.ik, id, { koppelingen: rest });
  }, "Koppeling verwijderd");
}

export const ROL_LABEL = m.ROL_LABEL;
