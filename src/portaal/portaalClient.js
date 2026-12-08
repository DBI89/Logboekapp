// Gegenereerd uit DBI89/Projectportaal 7f9e4ae — niet met de hand wijzigen.
// ../projectportaal/src/kern/model.js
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
  const isObject = (x) => x != null && typeof x === "object" && !Array.isArray(x);
  for (const [sleutel, label] of [["objecten", "Object"], ["wbs", "WBS-element"], ["team", "Teamlid"]]) {
    const i = s[sleutel].findIndex((x) => !isObject(x));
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

// ../projectportaal/src/kern/structuur.js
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

// ../projectportaal/src/gegevens/adapterGeheugen.js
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

// ../projectportaal/src/gegevens/adapterDb.js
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

// ../projectportaal/src/gegevens/laag.js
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
function maakGegevenslaag(adapter) {
  const structuurPad = (pid) => `projecten/${pid}`;
  const samenvattingPad = (pid, app) => `projecten/${pid}/samenvattingen/${app}`;
  const delenPad = (pid) => `projecten/${pid}/appstaat`;
  const deelPad = (pid, app, i) => `${delenPad(pid)}/${app}-${i}`;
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
    async laadAppStaat(projectId, app) {
      const eerste = await adapter.lees(deelPad(projectId, app, 0));
      if (!eerste) return null;
      const onvolledig = () => new Error(`Projectbestand van ${app} is onvolledig opgeslagen; probeer opnieuw`);
      let tekst = eerste.tekst;
      for (let i = 1; i < eerste.totaal; i++) {
        const deel = await adapter.lees(deelPad(projectId, app, i));
        if (!deel || deel.rev !== eerste.rev || deel.totaal !== eerste.totaal) throw onvolledig();
        tekst += deel.tekst;
      }
      return tekst;
    },
    async bewaarAppStaat(projectId, app, tekst) {
      const delen = deelTekst(tekst);
      const totaal = delen.length;
      const rev = nieuweId();
      for (let i = 0; i < totaal; i++) {
        await adapter.schrijf(deelPad(projectId, app, i), { deel: i, totaal, rev, tekst: delen[i] });
      }
      const voorvoegsel = `${app}-`;
      for (const { id } of await adapter.lijst(delenPad(projectId))) {
        if (!id.startsWith(voorvoegsel)) continue;
        const nr = id.slice(voorvoegsel.length);
        if (!/^\d+$/.test(nr)) continue;
        if (Number(nr) >= totaal) await adapter.verwijder(deelPad(projectId, app, Number(nr)));
      }
    },
    async laadSamenvatting(projectId, app) {
      return adapter.lees(samenvattingPad(projectId, app));
    },
    async bewaarSamenvatting(projectId, app, samenvatting) {
      await adapter.schrijf(samenvattingPad(projectId, app), samenvatting);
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

// ../projectportaal/src/kern/otlCsv.js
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

// ../projectportaal/src/client/portaalClient.js
var SLEUTEL = "portaal:context";
function zetContext({ projectId, objectId }) {
  const ctx = { projectId, objectId: objectId ?? null };
  try {
    globalThis.sessionStorage?.setItem(SLEUTEL, JSON.stringify(ctx));
  } catch {
  }
  try {
    if (globalThis.location) {
      globalThis.location.hash = `#p-${projectId}` + (ctx.objectId ? `-o-${ctx.objectId}` : "");
    }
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
    terugNaarPortaal: () => {
      globalThis.location.href = basis;
    },
    otlCsv: () => schrijfOtlCsv(structuur.objecten)
  };
}
export {
  naarScope,
  verbindPortaal,
  zetContext
};
