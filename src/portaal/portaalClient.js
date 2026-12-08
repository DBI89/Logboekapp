// Gegenereerd uit DBI89/Projectportaal 2f2091a — niet met de hand wijzigen.
// src/kern/model.js
var FORMAAT = "projectstructuur";
var SCHEMA_VERSIE = 1;
function nieuweId() {
  return globalThis.crypto.randomUUID();
}
function valideer(s) {
  if (!s || typeof s !== "object") return "Dit is geen projectstructuur.";
  if (s.format !== FORMAAT) return "Dit is geen projectstructuur.";
  if (typeof s.schemaVersion !== "number") return "De schemaversie ontbreekt.";
  if (typeof s.projectId !== "string" || !s.projectId.trim()) return "Het project-id ontbreekt.";
  if (!s.project || typeof s.project !== "object") return "De projectgegevens ontbreken.";
  for (const sleutel of ["fasen", "objecten", "wbs", "team"]) {
    if (!Array.isArray(s[sleutel])) return `De lijst "${sleutel}" ontbreekt.`;
  }
  const isObject2 = (x) => x != null && typeof x === "object" && !Array.isArray(x);
  for (const [sleutel, label] of [["objecten", "Object"], ["wbs", "WBS-element"], ["team", "Teamlid"]]) {
    const i = s[sleutel].findIndex((x) => !isObject2(x));
    if (i >= 0) return `${label} ${i + 1} in de lijst is leeg of ongeldig.`;
  }
  const objectIds = /* @__PURE__ */ new Set();
  const codes = /* @__PURE__ */ new Set();
  for (const o of s.objecten) {
    if (objectIds.has(o.id)) return `Object-id ${o.id} komt dubbel voor.`;
    objectIds.add(o.id);
    if (codes.has(o.code)) return `Objectcode ${o.code} komt dubbel voor.`;
    codes.add(o.code);
  }
  const ouderVan = /* @__PURE__ */ new Map();
  for (const o of s.objecten) {
    if (o.ouderId == null) continue;
    if (!objectIds.has(o.ouderId)) return `Object ${o.code} verwijst naar een onbekend bovenliggend object.`;
    ouderVan.set(o.id, o.ouderId);
  }
  for (const o of s.objecten) {
    const gezien = /* @__PURE__ */ new Set([o.id]);
    for (let id = ouderVan.get(o.id); id != null; id = ouderVan.get(id)) {
      if (gezien.has(id)) return `De objectboom bevat een cyclus bij object ${o.code}.`;
      gezien.add(id);
    }
  }
  const wbsIds = /* @__PURE__ */ new Set();
  const wbsCodes = /* @__PURE__ */ new Set();
  for (const e of s.wbs) {
    if (wbsIds.has(e.id)) return `WBS-id ${e.id} komt dubbel voor.`;
    wbsIds.add(e.id);
    if (wbsCodes.has(e.code)) return `WBS-code ${e.code} komt dubbel voor.`;
    wbsCodes.add(e.code);
  }
  for (const e of s.wbs) {
    if (e.ouder != null && !wbsIds.has(e.ouder)) return `WBS-element ${e.code} verwijst naar een onbekend bovenliggend element.`;
    if (!Array.isArray(e.objectIds)) return `WBS-element ${e.code} mist de lijst met objecten.`;
    for (const id of e.objectIds) {
      if (!objectIds.has(id)) return `WBS-element ${e.code} is gekoppeld aan een onbekend object.`;
    }
  }
  return null;
}

// src/kern/structuur.js
var StructuurFout = class extends Error {
};
function naarScope(s) {
  const project = { nummer: s.project.nummer, naam: s.project.naam, opdrachtgever: s.project.opdrachtgever };
  if (s.project.start != null) project.start = s.project.start;
  if (s.project.eind != null) project.eind = s.project.eind;
  return {
    format: "scope",
    schemaVersion: SCHEMA_VERSIE,
    projectId: s.projectId,
    project,
    fasen: [...s.fasen],
    elementen: s.wbs.map(({ objectIds: _weg, ...rest }) => rest),
    bijgewerkt: s.bijgewerkt
  };
}
function metOnderliggende(s, objectId) {
  const kinderen = /* @__PURE__ */ new Map();
  for (const o of s.objecten) {
    if (o.ouderId == null) continue;
    if (!kinderen.has(o.ouderId)) kinderen.set(o.ouderId, []);
    kinderen.get(o.ouderId).push(o.id);
  }
  const set = /* @__PURE__ */ new Set([objectId]);
  const rij = [objectId];
  while (rij.length) {
    for (const k of kinderen.get(rij.pop()) || []) {
      if (!set.has(k)) {
        set.add(k);
        rij.push(k);
      }
    }
  }
  return set;
}
function wbsVoorObject(s, objectId) {
  const set = metOnderliggende(s, objectId);
  const resultaat = [];
  for (const element of s.wbs) {
    const ids = element.objectIds || [];
    if (!ids.some((id) => set.has(id))) continue;
    resultaat.push({ element, gedeeldMet: new Set(ids.filter((id) => !set.has(id))).size });
  }
  return resultaat;
}
function wbsCodesVoorObject(s, objectId) {
  return new Set(wbsVoorObject(s, objectId).map((r) => r.element.code));
}

// src/gegevens/adapterGeheugen.js
function maakGeheugenAdapter() {
  const docs = /* @__PURE__ */ new Map();
  return {
    async lees(pad) {
      return docs.has(pad) ? JSON.parse(docs.get(pad)) : null;
    },
    async schrijf(pad, data) {
      docs.set(pad, JSON.stringify(data));
    },
    async verwijder(pad) {
      docs.delete(pad);
    },
    async lijst(collectiePad) {
      const diepte = collectiePad.split("/").length + 1;
      return [...docs.keys()].filter((k) => k.startsWith(collectiePad + "/") && k.split("/").length === diepte).map((k) => ({ id: k.split("/").pop(), data: JSON.parse(docs.get(k)) }));
    }
  };
}

// src/gegevens/adapterDb.js
var MAX_DEEL_BYTES = 2e5;
function maakDbAdapter(db) {
  return {
    async lees(pad) {
      const snap = await db.doc(pad).get();
      return snap.exists ? structuredClone(snap.data()) : null;
    },
    async schrijf(pad, data) {
      await db.doc(pad).set(data);
    },
    async verwijder(pad) {
      await db.doc(pad).delete();
    },
    async lijst(collectiePad) {
      const res = await db.collection(collectiePad).get();
      return res.docs.map((d) => ({ id: d.id, data: structuredClone(d.data()) }));
    }
  };
}

// src/gegevens/laag.js
var TIJDSLIMIET_MS = 1e4;
var OVERHEAD_BYTES = 128;
var enc = new TextEncoder();
var bytesVan = (s) => enc.encode(s).length;
function deelTekst(tekst, maxBytes = MAX_DEEL_BYTES - OVERHEAD_BYTES) {
  const delen = [];
  let begin = 0;
  let bytes = 0;
  let i = 0;
  while (i < tekst.length) {
    const cp = tekst.codePointAt(i);
    const teken = String.fromCodePoint(cp);
    const b = bytesVan(JSON.stringify(teken)) - 2;
    if (bytes + b > maxBytes) {
      delen.push(tekst.slice(begin, i));
      begin = i;
      bytes = 0;
    }
    bytes += b;
    i += teken.length;
  }
  delen.push(tekst.slice(begin));
  return delen;
}
var BUNDEL_FORMAAT = "projectbundel";
var BUNDEL_VERSIE = 1;
var SUBCOLLECTIES = ["samenvattingen", "appstaat"];
var isObject = (x) => x != null && typeof x === "object" && !Array.isArray(x);
function controleerBundel(b) {
  if (!isObject(b) || b.format !== BUNDEL_FORMAAT) return "Dit is geen projectbundel.";
  if (typeof b.versie !== "number") return "Dit is geen projectbundel.";
  if (b.versie > BUNDEL_VERSIE) return "Deze projectbundel is gemaakt met een nieuwere versie van het portaal.";
  const pid = b.projectId;
  if (typeof pid !== "string" || !pid.trim() || pid.includes("/")) return "Het project-id van de bundel ontbreekt of is ongeldig.";
  if (!Array.isArray(b.documenten)) return "De lijst met documenten ontbreekt.";
  const basis = `projecten/${pid}`;
  const gezien = /* @__PURE__ */ new Set();
  let structuur = null;
  const appstaten = /* @__PURE__ */ new Map();
  for (const [i, d] of b.documenten.entries()) {
    if (!isObject(d) || typeof d.pad !== "string" || !isObject(d.data)) return `Document ${i + 1} in de bundel is leeg of ongeldig.`;
    const { pad, data } = d;
    if (pad !== basis && !pad.startsWith(`${basis}/`)) return `Document ${pad} staat buiten project ${pid}.`;
    if (gezien.has(pad)) return `Document ${pad} komt dubbel voor.`;
    gezien.add(pad);
    const delenPad = pad.split("/");
    if (pad === basis) {
      structuur = data;
      continue;
    }
    const [, , sub, naam] = delenPad;
    if (delenPad.length !== 4 || !SUBCOLLECTIES.includes(sub) || !/^[A-Za-z0-9_-]+$/.test(naam ?? "")) return `Document ${pad} heeft een ongeldig pad.`;
    if (sub === "appstaat") {
      const w = /^([A-Za-z0-9_]+)$/.exec(naam);
      const n = /^([A-Za-z0-9_]+)-(.+)-(\d+)$/.exec(naam);
      const o = /^([A-Za-z0-9_]+)-(\d+)$/.exec(naam);
      const app = (w || o || n)?.[1];
      if (!app) return `Document ${pad} heeft een ongeldig pad.`;
      if (!appstaten.has(app)) appstaten.set(app, { wijzer: null, delen: [], oud: [] });
      const st = appstaten.get(app);
      if (w) st.wijzer = data;
      else if (o) st.oud.push({ nr: Number(o[2]), data });
      else st.delen.push({ rev: n[2], nr: Number(n[3]), data });
    }
  }
  if (!structuur) return "De projectstructuur ontbreekt in de bundel.";
  const probleem = valideer(structuur);
  if (probleem) return probleem;
  if (structuur.projectId !== pid) return "De projectstructuur in de bundel hoort bij een ander project.";
  const compleet = (lijst, totaal, rev) => Number.isInteger(totaal) && totaal >= 1 && lijst.length === totaal && lijst.every(({ nr, data }) => nr < totaal && data.deel === nr && data.totaal === totaal && data.rev === rev && typeof data.tekst === "string");
  for (const [app, { wijzer, delen, oud }] of appstaten) {
    let goed;
    if (wijzer) {
      goed = typeof wijzer.rev === "string" && compleet(delen.filter((d) => d.rev === wijzer.rev), wijzer.totaal, wijzer.rev);
    } else if (delen.length) {
      goed = false;
    } else {
      const eerste = oud.find((x) => x.nr === 0)?.data;
      goed = compleet(oud, eerste?.totaal, eerste?.rev);
    }
    if (!goed) return `Het projectbestand van ${app} is onvolledig in de bundel.`;
  }
  return null;
}
function maakGegevenslaag(adapter, { nu = () => /* @__PURE__ */ new Date() } = {}) {
  const structuurPad = (pid) => `projecten/${pid}`;
  const samenvattingPad = (pid, app) => `projecten/${pid}/samenvattingen/${app}`;
  const delenPad = (pid) => `projecten/${pid}/appstaat`;
  const wijzerPad = (pid, app) => `${delenPad(pid)}/${app}`;
  const deelPad = (pid, app, rev, i) => `${delenPad(pid)}/${app}-${rev}-${i}`;
  const oudDeelPad = (pid, app, i) => `${delenPad(pid)}/${app}-${i}`;
  async function documentenVan(projectId) {
    const docs = [];
    const structuur = await adapter.lees(structuurPad(projectId));
    if (structuur) docs.push({ pad: structuurPad(projectId), data: structuur });
    for (const sub of SUBCOLLECTIES) {
      const coll = `${structuurPad(projectId)}/${sub}`;
      for (const { id, data } of await adapter.lijst(coll)) docs.push({ pad: `${coll}/${id}`, data });
    }
    return docs.sort((a, b) => a.pad < b.pad ? -1 : a.pad > b.pad ? 1 : 0);
  }
  return {
    async projecten() {
      const lijst = await adapter.lijst("projecten");
      return lijst.map(({ id, data }) => ({
        projectId: data.projectId ?? id,
        nummer: data.project?.nummer ?? "",
        naam: data.project?.naam ?? ""
      }));
    },
    async laadStructuur(projectId) {
      return adapter.lees(structuurPad(projectId));
    },
    async bewaarStructuur(s) {
      const probleem = valideer(s);
      if (probleem) throw new StructuurFout(probleem);
      await adapter.schrijf(structuurPad(s.projectId), s);
    },
    // Volgt de wijzer naar de delen van de actuele versie; zonder wijzer het oude formaat {app}-{i}.
    async laadAppStaat(projectId, app) {
      const onvolledig = () => new Error(`Projectbestand van ${app} is onvolledig opgeslagen; probeer opnieuw`);
      const wijzer = await adapter.lees(wijzerPad(projectId, app));
      if (wijzer) {
        let tekst2 = "";
        for (let i = 0; i < wijzer.totaal; i++) {
          const deel = await adapter.lees(deelPad(projectId, app, wijzer.rev, i));
          if (!deel || deel.rev !== wijzer.rev || deel.totaal !== wijzer.totaal) throw onvolledig();
          tekst2 += deel.tekst;
        }
        return tekst2;
      }
      const eerste = await adapter.lees(oudDeelPad(projectId, app, 0));
      if (!eerste) return null;
      let tekst = eerste.tekst;
      for (let i = 1; i < eerste.totaal; i++) {
        const deel = await adapter.lees(oudDeelPad(projectId, app, i));
        if (!deel || deel.rev !== eerste.rev || deel.totaal !== eerste.totaal) throw onvolledig();
        tekst += deel.tekst;
      }
      return tekst;
    },
    // Ruling 24: eerst de delen op rev-eigen paden, dan de wijzer; daarna de delen van de vorige versie opruimen.
    // Een afgebroken opslag laat de vorige versie leesbaar. Geen lijst van de collectie per opslag.
    async bewaarAppStaat(projectId, app, tekst) {
      const vorige = await adapter.lees(wijzerPad(projectId, app));
      const oudEerste = vorige ? null : await adapter.lees(oudDeelPad(projectId, app, 0));
      const delen = deelTekst(tekst);
      const totaal = delen.length;
      const rev = nieuweId();
      for (let i = 0; i < totaal; i++) {
        await adapter.schrijf(deelPad(projectId, app, rev, i), { deel: i, totaal, rev, tekst: delen[i] });
      }
      await adapter.schrijf(wijzerPad(projectId, app), { rev, totaal, bijgewerkt: nu().toISOString() });
      if (vorige && vorige.rev !== rev) {
        for (let i = 0; i < (Number(vorige.totaal) || 0); i++) await adapter.verwijder(deelPad(projectId, app, vorige.rev, i));
      } else if (oudEerste) {
        for (let i = 0; i < (Number(oudEerste.totaal) || 1); i++) await adapter.verwijder(oudDeelPad(projectId, app, i));
      }
    },
    async laadSamenvatting(projectId, app) {
      return adapter.lees(samenvattingPad(projectId, app));
    },
    async bewaarSamenvatting(projectId, app, samenvatting) {
      await adapter.schrijf(samenvattingPad(projectId, app), samenvatting);
    },
    async projectBestaat(projectId) {
      return await adapter.lees(structuurPad(projectId)) != null;
    },
    async exporteerBundel(projectId) {
      const documenten = await documentenVan(projectId);
      if (!documenten.some((d) => d.pad === structuurPad(projectId))) throw new Error("Project bestaat niet.");
      return { format: BUNDEL_FORMAAT, versie: BUNDEL_VERSIE, projectId, documenten };
    },
    // Controleert eerst; schrijft dan elk document (de structuur als laatste) en ruimt documenten van
    // het project op die niet in de bundel staan. Andere projecten blijven ongemoeid.
    async importeerBundel(bundel) {
      const probleem = controleerBundel(bundel);
      if (probleem) throw new StructuurFout(probleem);
      const pid = bundel.projectId;
      const nieuw = new Set(bundel.documenten.map((d) => d.pad));
      const oud = (await documentenVan(pid)).map((d) => d.pad).filter((p) => !nieuw.has(p));
      const basis = structuurPad(pid);
      for (const { pad, data } of bundel.documenten) if (pad !== basis) await adapter.schrijf(pad, data);
      for (const pad of oud) await adapter.verwijder(pad);
      await adapter.schrijf(basis, bundel.documenten.find((d) => d.pad === basis).data);
      return { projectId: pid, aantal: bundel.documenten.length };
    }
  };
}
function metTijdslimiet(belofte, ms) {
  let timer;
  const limiet = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([belofte, limiet]).finally(() => clearTimeout(timer));
}
async function verbindGegevenslaag() {
  const test = globalThis.window?.__portaalTestAdapter;
  if (test) return { ...maakGegevenslaag(test), alleenTijdelijk: false };
  let db = null;
  try {
    const gebruik = globalThis.claude?.use;
    if (typeof gebruik === "function") {
      db = await metTijdslimiet(Promise.resolve(globalThis.claude.use("db")), TIJDSLIMIET_MS);
    }
  } catch {
    db = null;
  }
  if (db) return { ...maakGegevenslaag(maakDbAdapter(db)), alleenTijdelijk: false };
  return { ...maakGegevenslaag(maakGeheugenAdapter()), alleenTijdelijk: true };
}

// src/kern/otlCsv.js
var KOLOMMEN = ["code", "naam", "niveau", "objecttype", "toepassing", "locatie", "ouder_code", "extern", "eigenaar_organisatie"];
var veld = (w) => /[;"\r\n]/.test(w) ? `"${w.replace(/"/g, '""')}"` : w;
function schrijfOtlCsv(objecten) {
  const perId = new Map(objecten.map((o) => [o.id, o]));
  const geschreven = /* @__PURE__ */ new Set();
  const volgorde = [];
  const zet = (o) => {
    if (geschreven.has(o.id)) return;
    geschreven.add(o.id);
    const ouder = o.ouderId != null ? perId.get(o.ouderId) : null;
    if (ouder) zet(ouder);
    volgorde.push(o);
  };
  objecten.forEach(zet);
  const regels = volgorde.map((o) => {
    const ouder = o.ouderId != null ? perId.get(o.ouderId) : null;
    return [o.code, o.naam, o.niveau, o.objecttype, o.toepassing ?? "", o.locatie ?? "", ouder ? ouder.code : "", o.extern ? "ja" : "nee", o.eigenaarOrganisatie ?? ""].map((w) => veld(String(w))).join(";");
  });
  return [KOLOMMEN.join(";"), ...regels].join("\n") + "\n";
}

// src/client/portaalClient.js
var SLEUTEL = "portaal:context";
function contextHash({ projectId, objectId }) {
  return `#p-${projectId}` + (objectId ? `-o-${objectId}` : "");
}
function zetContext({ projectId, objectId }) {
  const ctx = { projectId, objectId: objectId ?? null };
  try {
    globalThis.sessionStorage?.setItem(SLEUTEL, JSON.stringify(ctx));
  } catch {
  }
  try {
    if (globalThis.location) globalThis.location.hash = contextHash(ctx);
  } catch {
  }
}
function leesContext() {
  try {
    const tekst = globalThis.sessionStorage?.getItem(SLEUTEL);
    if (tekst) {
      const c = JSON.parse(tekst);
      if (c && typeof c.projectId === "string" && c.projectId) return { projectId: c.projectId, objectId: c.objectId ?? null };
    }
  } catch {
  }
  const m = /^#?p-(.+?)(?:-o-(.+))?$/.exec(globalThis.location?.hash || "");
  return m ? { projectId: m[1], objectId: m[2] ?? null } : null;
}
function heeftPortaalContext() {
  return leesContext() != null;
}
var terugAdres = (basis, objectId) => basis + (objectId != null ? `#object-${objectId}` : "#start");
function toonPortaalOnbereikbaar({ basis = "../index.html", opnieuw } = {}) {
  const doc = globalThis.document;
  const ctx = leesContext();
  const el = (tag, tekst, stijl = {}) => {
    const e = doc.createElement(tag);
    if (tekst != null) e.textContent = tekst;
    Object.assign(e.style, stijl);
    return e;
  };
  const knopStijl = { font: "inherit", padding: "7px 14px", borderRadius: "6px", border: "1px solid #c9ced6", background: "#fff", cursor: "pointer" };
  const achter = el("div", null, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483647",
    background: "#f4f5f7",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    color: "#1f2328"
  });
  achter.className = "portaal-onbereikbaar";
  achter.setAttribute("role", "alertdialog");
  achter.setAttribute("aria-modal", "true");
  achter.setAttribute("aria-labelledby", "portaal-onbereikbaar-titel");
  const kaart = el("div", null, { background: "#fff", border: "1px solid #dde1e6", borderRadius: "10px", padding: "22px 24px", maxWidth: "480px" });
  const titel = el("h2", "Projectportaal niet bereikbaar", { margin: "0 0 8px", fontSize: "18px" });
  titel.id = "portaal-onbereikbaar-titel";
  const uitleg = el("p", "Deze app is vanuit het Projectportaal geopend, maar de gedeelde opslag of de projectstructuur is nu niet bereikbaar. Er is niets geladen en niets gewijzigd.", { margin: "0 0 16px", lineHeight: "1.45" });
  const terug = el("button", "\u2190 Portaal", knopStijl);
  terug.type = "button";
  terug.addEventListener("click", () => {
    globalThis.location.href = terugAdres(basis, ctx?.objectId ?? null);
  });
  const nogmaals = el("button", "Opnieuw proberen", { ...knopStijl, background: "#1f6feb", borderColor: "#1f6feb", color: "#fff", marginLeft: "8px" });
  nogmaals.type = "button";
  nogmaals.addEventListener("click", () => (opnieuw ?? (() => globalThis.location.reload()))());
  const knoppen = el("div");
  knoppen.append(terug, nogmaals);
  kaart.append(titel, uitleg, knoppen);
  achter.append(kaart);
  doc.body.append(achter);
  nogmaals.focus();
  return achter;
}
async function verbindPortaal({ app, basis = "../index.html" } = {}) {
  const ctx = leesContext();
  if (!ctx) return null;
  let laag;
  let structuur;
  try {
    laag = await verbindGegevenslaag();
    if (laag.alleenTijdelijk) return null;
    structuur = await laag.laadStructuur(ctx.projectId);
  } catch {
    return null;
  }
  if (!structuur) return null;
  const { projectId, objectId } = ctx;
  return {
    projectId,
    objectId,
    structuur,
    laadAppStaat: () => laag.laadAppStaat(projectId, app),
    bewaarAppStaat: (tekst) => laag.bewaarAppStaat(projectId, app, tekst),
    bewaarSamenvatting: (sam) => laag.bewaarSamenvatting(projectId, app, sam),
    // De eigen samenvatting van deze app, of null (ontbreekt of niet te lezen).
    laadSamenvatting: async () => {
      try {
        return await laag.laadSamenvatting(projectId, app) ?? null;
      } catch {
        return null;
      }
    },
    objectIdsBinnenFilter: () => objectId == null ? null : metOnderliggende(structuur, objectId),
    wbsCodesBinnenFilter: () => {
      if (objectId == null) return null;
      const codes = /* @__PURE__ */ new Set();
      for (const id of metOnderliggende(structuur, objectId)) {
        for (const c of wbsCodesVoorObject(structuur, id)) codes.add(c);
      }
      return codes;
    },
    // Terug naar het scherm van waaruit de app geopend is: het object, anders het startscherm.
    terugNaarPortaal: () => {
      globalThis.location.href = terugAdres(basis, objectId);
    },
    otlCsv: () => schrijfOtlCsv(structuur.objecten)
  };
}
export {
  contextHash,
  heeftPortaalContext,
  naarScope,
  toonPortaalOnbereikbaar,
  verbindPortaal,
  zetContext
};
