// Lichte versie in het Projectportaal: dist/ontwerp-logboek.html draait als apps/logboek.html met een geïnjecteerde
// context (sessionStorage['portaal:context']) en geheugenadapter (window.__portaalTestAdapter), en één keer zonder.
import { test, expect, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

const PAGINA = path.resolve(__dirname, "../../dist/ontwerp-logboek.html");
const PID = "p-000996";
const obj = (id: string, code: string, naam: string, niveau: number, ouderId: string | null) => ({
  id, code, naam, niveau, ouderId, objecttype: "Gemaal", toepassing: null, locatie: null, extern: false, eigenaarOrganisatie: null, uri: null,
});
const GV = obj("obj-gv", "GV", "Gemaal Voorofsepolder", 0, null);
const GVPK = obj("obj-gv-pk", "GV.PK", "Pompkelder Voorofsepolder", 1, GV.id);
const GVPI = obj("obj-gv-pi", "GV.PI", "Pompinstallatie Voorofsepolder", 1, GV.id);
const GD = obj("obj-gd", "GD", "Gemaal Doespolder", 0, null);
const GDPK = obj("obj-gd-pk", "GD.PK", "Pompkelder Doespolder", 1, GD.id);
const SO = obj("obj-so", "SO", "Stuw <b>Oost</b>", 0, null);
const structuur = {
  format: "projectstructuur", schemaVersion: 1, projectId: PID,
  project: { nummer: "000996", naam: "Van Boekel - Gemalen", opdrachtgever: "Waterschap", start: null, eind: null },
  fasen: ["VO", "DO", "UO"], objecten: [GV, GVPK, GVPI, GD, GDPK, SO], wbs: [],
  team: [
    { id: "t1", naam: "Anna de Vries", organisatie: "Van Boekel", rol: "Projectleider", email: "anna@voorbeeld.nl" },
    { id: "t2", naam: "Mark Jansen", organisatie: "Nobleo", rol: "Ontwerpleider", email: "m.jansen@voorbeeld.nl" },
  ],
  bijgewerkt: "2026-12-08T00:00:00Z",
};
const SPAD = `projecten/${PID}`;
const SAM = `${SPAD}/samenvattingen/logboek`;
const WIJZER = `${SPAD}/appstaat/logboek`;
const BRON = {
  app: "logboek",
  bijgewerkt: "2026-12-01T10:00:00.000Z",
  registraties: [
    { nummer: "IS-0001", type: "issue", titel: "Sparing pompkelder", status: "open", datum: "2026-11-03", objectIds: [GVPK.id] },
    { nummer: "IS-0002", type: "issue", titel: "Kabeltracé Doespolder", status: "in_behandeling", datum: "2026-11-04", objectIds: [GDPK.id] },
    { nummer: "WZ-0001", type: "wijziging", titel: "Dompelpompen i.p.v. vijzel", status: "goedgekeurd", datum: "2026-10-15", objectIds: [GV.id] },
    { nummer: "RV-0001", type: "raakvlak", titel: "Sparingen persleidingen", status: "afgestemd", datum: "2026-11-26", objectIds: [GVPK.id, GVPI.id] },
    { nummer: "XX-0001", type: "notitie", titel: "Geen logboektype", status: "open", datum: "2026-11-26", objectIds: [] },
  ],
};
const STRUCTUUR = { [SPAD]: structuur };
const metStaat = (tekst: string) => ({ ...STRUCTUUR, [SAM]: BRON, [WIJZER]: { rev: "r1", totaal: 1, bijgewerkt: "x" }, [`${WIJZER}-r1-0`]: { deel: 0, totaal: 1, rev: "r1", tekst } });

// Vóór de scripts van de app: context, geheugenadapter (inhoud zichtbaar als window.__docs), "ik" en een oude browserkopie.
function injecteer({ docs, context, ik }: { docs: Record<string, unknown>; context: { projectId: string; objectId: string | null } | null; ik: string }) {
  if (context) sessionStorage.setItem("portaal:context", JSON.stringify(context));
  localStorage.setItem("ontwerp-logboek:ik:000996", JSON.stringify(ik));
  localStorage.setItem("ontwerp-logboek:backup", JSON.stringify({ tekst: JSON.stringify({ soort: "ontwerp-logboek", meta: { naam: "Oude kopie", nummer: "1" } }), bestandsnaam: "oud.logboek.json", op: "2026-01-01T00:00:00Z" }));
  const map = new Map(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
  const w = window as unknown as Record<string, unknown>;
  w.__docs = map;
  w.__adapterGebruikt = false;
  w.__portaalTestAdapter = {
    async lees(p: string) { w.__adapterGebruikt = true; return map.has(p) ? JSON.parse(map.get(p)!) : null; },
    async schrijf(p: string, d: unknown) { w.__adapterGebruikt = true; map.set(p, JSON.stringify(d)); },
    async verwijder(p: string) { map.delete(p); },
    async lijst(c: string) {
      w.__adapterGebruikt = true;
      const diepte = c.split("/").length + 1;
      return [...map.keys()].filter((k) => k.startsWith(c + "/") && k.split("/").length === diepte).map((k) => ({ id: k.split("/").pop(), data: JSON.parse(map.get(k)!) }));
    },
  };
}

let server: Server;
let basis: string;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = (req.url ?? "/").split("?")[0];
    if (url === "/apps/logboek.html") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(readFileSync(PAGINA));
    } else if (url === "/index.html") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end("<!doctype html><title>Projectportaal</title><p>portaal</p>");
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const adres = server.address() as { port: number };
  basis = `http://127.0.0.1:${adres.port}`;
});
test.afterAll(() => server?.close());

async function open(page: Page, { docs = STRUCTUUR as Record<string, unknown>, objectId = null as string | null, context = true, hash = "", ik = "t2" } = {}) {
  const fouten: string[] = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.addInitScript(injecteer, { docs, context: context ? { projectId: PID, objectId } : null, ik });
  await page.goto(`${basis}/apps/logboek.html${hash}`);
  return fouten;
}
const docs = (page: Page) => page.evaluate(() => Object.fromEntries([...(window as unknown as { __docs: Map<string, string> }).__docs].map(([k, v]) => [k, JSON.parse(v)])));
async function opgeslagenProject(page: Page) {
  const d = await docs(page);
  const { rev, totaal } = d[WIJZER] as { rev: string; totaal: number };
  return JSON.parse(Array.from({ length: totaal }, (_, i) => (d[`${WIJZER}-${rev}-${i}`] as { tekst: string }).tekst).join(""));
}
const tab = (page: Page, naam: string | RegExp) => page.locator("#tabs").getByRole("tab", { name: naam });
const dialoog = (page: Page) => page.locator("dialog[open]");
const wachtOpPortaal = (page: Page) => expect(page.locator("#file-state")).toHaveText(/Opgeslagen in het portaal/);

test("start uit structuur en samenvatting: project, objecten en registraties uit het portaal, één keer opgeslagen", async ({ page }) => {
  const fouten = await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON } });
  await wachtOpPortaal(page);
  await expect(page.locator("#project-name")).toHaveText("Van Boekel - Gemalen");
  await expect(page.locator("#toast")).toContainText("4 registraties overgenomen");
  await expect(page.locator("#toast")).toContainText("XX-0001");
  await expect(dialoog(page)).toHaveCount(0);

  // Kop: "← Portaal", geen bestandsknoppen; de import is er nog (documentenlijst), zonder objectstructuur.
  await expect(page.getByRole("button", { name: "← Portaal" })).toBeVisible();
  for (const naam of ["Nieuw", "Openen", "Opslaan"]) await expect(page.locator(".top .actions").getByRole("button", { name: naam, exact: true })).toBeHidden();
  await page.locator(".top .actions").getByRole("button", { name: "Importeren" }).click();
  await expect(dialoog(page)).toContainText("Documentenlijst");
  await expect(dialoog(page).getByRole("button", { name: "Objectstructuur (OTL)" })).toHaveCount(0);
  await dialoog(page).getByRole("button", { name: "Annuleren" }).click();

  await tab(page, "Issues").click();
  await expect(page.getByRole("row", { name: /IS-0001/ })).toContainText("Open");
  await expect(page.getByRole("row", { name: /IS-0002/ })).toContainText("In behandeling");
  await tab(page, "Objecten").click();
  await expect(page.locator(".boom")).toContainText("Pompkelder Voorofsepolder");
  await expect(page.locator(".boom")).toContainText("Stuw <b>Oost</b>");

  // Ruling 14: appstaat en samenvatting staan zonder wijziging in het portaal; geen browserkopie.
  const p = await opgeslagenProject(page);
  expect(p.soort).toBe("ontwerp-logboek");
  expect(p.registraties.map((r: { nummer: string }) => r.nummer)).toEqual(["IS-0001", "IS-0002", "WZ-0001", "RV-0001"]);
  const sam = (await docs(page))[SAM] as { app: string; registraties: { nummer: string; objectIds: string[] }[] };
  expect(sam.app).toBe("logboek");
  expect(sam.registraties.map((r) => [r.nummer, r.objectIds])).toEqual([["IS-0001", [GVPK.id]], ["IS-0002", [GDPK.id]], ["RV-0001", [GVPK.id, GVPI.id]], ["WZ-0001", [GV.id]]]);
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem("ontwerp-logboek:backup")))!).bestandsnaam).toBe("oud.logboek.json");
  expect(fouten).toEqual([]);
});

test("zonder samenvatting en zonder registraties schrijft de start niets; de eerste registratie wel", async ({ page }) => {
  const fouten = await open(page);
  await expect(page.locator("#project-name")).toHaveText("Van Boekel - Gemalen");
  await expect(page.locator("#file-state")).toHaveText(/^Projectportaal/);
  await page.waitForTimeout(1500);
  expect(Object.keys(await docs(page))).toEqual([SPAD]);
  await tab(page, "Issues").click();
  await page.getByRole("button", { name: "Nieuw issue" }).click();
  await dialoog(page).getByLabel("Titel").fill("Eerste issue");
  await dialoog(page).getByRole("button", { name: "Aanmaken" }).click();
  await expect.poll(async () => ((await docs(page))[SAM] as { registraties: { nummer: string }[] } | undefined)?.registraties.map((r) => r.nummer)).toEqual(["IS-0001"]);
  expect((await opgeslagenProject(page)).registraties.length).toBe(1);
  expect(fouten).toEqual([]);
});

test("projectnaam en -nummer zijn in het portaal niet te wijzigen", async ({ page }) => {
  await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON } });
  await wachtOpPortaal(page);
  await expect(page.locator('[data-form="project"] input[name="naam"]')).toBeDisabled();
  await expect(page.locator('[data-form="project"] input[name="nummer"]')).toBeDisabled();
  await expect(page.locator('[data-form="project"] input[name="opdrachtgever"]')).toBeEnabled();
  await expect(page.locator('[data-form="project"]')).toContainText("beheerd in het Projectportaal");
  // De overige projectgegevens blijven te wijzigen; naam en nummer blijven die van het portaal.
  await page.locator('[data-form="project"] input[name="opdrachtgever"]').fill("Hoogheemraadschap");
  await page.locator('[data-form="project"]').getByRole("button", { name: "Opslaan" }).click();
  await expect(page.locator("#toast")).toContainText("Projectgegevens opgeslagen");
  await expect(page.locator("#project-name")).toHaveText("Van Boekel - Gemalen");
  await expect.poll(async () => (await opgeslagenProject(page)).meta).toEqual({ naam: "Van Boekel - Gemalen", nummer: "000996", opdrachtgever: "Hoogheemraadschap" });
});

test("objectfilter: balk met objectnaam, overzichten op het object en eronder, voorstel bij nieuw, ✕ heft op", async ({ page }) => {
  const fouten = await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON }, objectId: GV.id });
  await wachtOpPortaal(page);
  await expect(page.locator(".filterbalk")).toHaveText(/Gefilterd op Gemaal Voorofsepolder\s*✕/);
  await tab(page, "Issues").click();
  await expect(page.getByRole("row", { name: /IS-0001/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /IS-0002/ })).toHaveCount(0);
  await tab(page, "Wijzigingen").click();
  await expect(page.getByRole("row", { name: /WZ-0001/ })).toBeVisible();

  await tab(page, "Issues").click();
  await page.getByRole("button", { name: "Nieuw issue" }).click();
  await expect(dialoog(page).locator(".chip")).toContainText("GV");
  await dialoog(page).getByLabel("Titel").fill("Fundering gemaal");
  await dialoog(page).getByRole("button", { name: "Aanmaken" }).click();
  await expect(page.getByRole("row", { name: /IS-0003/ })).toBeVisible();

  await page.locator(".filterbalk").getByRole("button", { name: "✕" }).click();
  await expect(page.locator(".filterbalk")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /IS-0002/ })).toBeVisible();
  expect(fouten).toEqual([]);
});

test("opslaan naar de adapter na een wijziging (1 s) en direct bij ← Portaal", async ({ page }) => {
  const fouten = await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON } });
  await wachtOpPortaal(page);
  await tab(page, "Issues").click();
  await page.getByRole("button", { name: "Nieuw issue" }).click();
  await dialoog(page).getByLabel("Titel").fill("Bemaling bouwput");
  await dialoog(page).getByRole("button", { name: "Aanmaken" }).click();
  await expect.poll(async () => ((await docs(page))[SAM] as { registraties: { nummer: string }[] }).registraties.map((r) => r.nummer)).toContain("IS-0003");
  expect((await opgeslagenProject(page)).registraties.some((r: { titel: string }) => r.titel === "Bemaling bouwput")).toBe(true);
  await wachtOpPortaal(page);

  // Direct opslaan vóór terug: wijziging en meteen "← Portaal".
  await tab(page, "Inbox").click();
  await page.getByPlaceholder(/Snel melden/).fill("Hekwerk ontbreekt");
  await page.getByRole("button", { name: "Melden", exact: true }).click();
  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(/\/index\.html#start$/);
  await expect(page.locator("body")).toHaveText("portaal");
  expect(fouten).toEqual([]);
});

test("← Portaal bewaart eerst: de melding staat in de appstaat vóór het navigeren", async ({ page }) => {
  await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON }, objectId: GV.id });
  await wachtOpPortaal(page);
  // Navigatie tegenhouden om te kunnen kijken wat er bewaard is.
  await page.evaluate(() => {
    const w = window as unknown as { __terug: number; logboek: { portaal: { terugNaarPortaal: () => void } } };
    w.__terug = 0;
    w.logboek.portaal.terugNaarPortaal = () => void w.__terug++;
  });
  await tab(page, "Inbox").click();
  await page.getByPlaceholder(/Snel melden/).fill("Hekwerk ontbreekt");
  await page.getByRole("button", { name: "Melden", exact: true }).click();
  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForFunction(() => (window as unknown as { __terug: number }).__terug === 1);
  expect((await opgeslagenProject(page)).meldingen.map((x: { titel: string }) => x.titel)).toEqual(["Hekwerk ontbreekt"]);
});

test("een appstaat die niet te lezen is: alleen lezen met melding, er wordt niets geschreven", async ({ page }) => {
  const fouten = await open(page, { docs: metStaat("{kapot") });
  await expect(page.locator("#banner")).toContainText("Alleen lezen");
  await expect(page.locator("#banner")).toContainText("geen geldige JSON");
  await expect(page.locator("#file-state")).toContainText("alleen lezen");
  const voor = await docs(page);
  await tab(page, "Inbox").click();
  await page.getByPlaceholder(/Snel melden/).fill("Mag niet");
  await page.getByRole("button", { name: "Melden", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("Alleen lezen");
  await page.waitForTimeout(1500);
  expect(await docs(page)).toEqual(voor);
  expect(fouten).toEqual([]);
});

test("context maar portaal onbereikbaar: melding uit de client, geen terugval op de browserkopie", async ({ page }) => {
  const fouten = await open(page, { docs: {} });
  await expect(page.locator(".portaal-onbereikbaar")).toContainText("Projectportaal niet bereikbaar");
  await expect(page.getByRole("button", { name: "Verder werken" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Voorbeeldproject/ })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { logboek: { S: { p: unknown } } }).logboek.S.p)).toBeNull();
  expect(fouten).toEqual([]);
});

test("context in de hash werkt ook", async ({ page }) => {
  await open(page, { docs: { ...STRUCTUUR, [SAM]: BRON }, context: false, hash: `#p-${PID}-o-${GD.id}` });
  await wachtOpPortaal(page);
  await expect(page.locator(".filterbalk")).toContainText("Gemaal Doespolder");
});

test("zonder context: de lichte versie zoals altijd, het portaal wordt niet gebruikt", async ({ page }) => {
  const fouten = await open(page, { context: false });
  await expect(page.getByRole("button", { name: /Voorbeeldproject/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verder werken" })).toBeVisible();
  await expect(page.getByRole("button", { name: "← Portaal" })).toHaveCount(0);
  await expect(page.locator(".top .actions").getByRole("button", { name: "Openen", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __adapterGebruikt: boolean }).__adapterGebruikt)).toBe(false);
  expect(fouten).toEqual([]);
});

// ---------- Team en bevoegdheden uit Projectorganisatie (structuur schema 2) ----------

const TEAM2 = {
  [SPAD]: {
    ...structuur,
    schemaVersion: 2,
    team: [
      { id: "t1", naam: "Anna de Vries", organisatie: "Waterschap", rol: "Opdrachtgever", bevoegdheid: "", actief: true },
      { id: "t2", naam: "Mark Jansen", organisatie: "Nobleo", rol: "Ontwerpleider", bevoegdheid: "ontwerpleider", actief: true },
      { id: "t3", naam: "Eva Smit", organisatie: "Nobleo", rol: "Projectmanager", bevoegdheid: "ontwerpmanager", actief: true },
      { id: "t4", naam: "Lisa Bos", organisatie: "Nobleo", rol: "Constructeur", bevoegdheid: "ontwerpcoordinator", actief: true },
      { id: "t5", naam: "Kees Mol", organisatie: "Nobleo", rol: "Tekenaar", bevoegdheid: "teamlid", actief: false },
      { id: "t6", naam: "Piet Pompen", organisatie: "Nobleo", rol: "Werktuigbouwer", bevoegdheid: "teamlid", actief: true },
    ],
  },
};

test("team uit Projectorganisatie: 'Ik ben' toont actieve leden met bevoegdheid; team wordt in het portaal beheerd", async ({ page }) => {
  const fouten = await open(page, { docs: TEAM2, ik: "t3" });
  await expect(page.locator("#project-name")).toHaveText("Van Boekel - Gemalen");
  await expect(page.locator("#ik option")).toHaveText(["Mark Jansen (Ontwerpleider)", "Eva Smit (Ontwerpmanager)", "Lisa Bos (Ontwerpcoördinator)", "Piet Pompen (Teamlid)"]);
  await expect(page.locator("#ik")).toHaveValue("t3");
  await expect(page.locator(".page-head .sub")).toContainText("jij bent Ontwerpmanager");

  // Tabblad Project: geen rolkeuze en geen toevoegen, wel delegeren; de hint verwijst naar Projectorganisatie.
  const team = page.locator(".card", { hasText: "Team en rollen" });
  await expect(team).toContainText("beheerd in Projectorganisatie (Projectportaal)");
  await expect(team.locator('select[data-change="rol"]')).toHaveCount(0);
  await expect(team.locator('[data-form="teamlid"]')).toHaveCount(0);
  await expect(team.getByRole("row", { name: /Eva Smit/ })).toContainText("Ontwerpmanager");
  await expect(team.getByRole("row", { name: /Anna de Vries/ })).toContainText("Geen bevoegdheid");
  await team.getByRole("row", { name: /Lisa Bos/ }).getByRole("checkbox").check();
  await expect(page.locator("#toast")).toContainText("Delegatie gegeven");

  // Een ontwerpmanager beoordeelt een melding: omzetten naar een issue.
  await page.locator("#ik").selectOption("t6");
  await tab(page, "Inbox").click();
  await page.getByPlaceholder(/Snel melden/).fill("Hekwerk ontbreekt");
  await page.getByRole("button", { name: "Melden", exact: true }).click();
  await page.locator("#ik").selectOption("t3");
  await tab(page, "Inbox").click();
  await page.getByRole("row", { name: /Hekwerk ontbreekt/ }).click();
  await page.locator("#paneel").getByRole("button", { name: "Omzetten…" }).click();
  for (const vak of await dialoog(page).locator('input[name="t"]').all()) await vak.uncheck();
  await dialoog(page).locator('input[name="t"][value="issue"]').check();
  await dialoog(page).getByRole("button", { name: "Omzetten" }).click();
  await expect(page.locator("#toast")).toContainText("Omgezet naar IS-0001");
  await expect.poll(async () => ((await docs(page))[WIJZER] ? (await opgeslagenProject(page)).meldingen.map((x: { status: string }) => x.status) : null)).toEqual(["omgezet"]);
  const p = await opgeslagenProject(page);
  expect(p.team.find((t: { id: string }) => t.id === "portaal-ontwerpleider")).toBeUndefined();
  expect(p.delegaties).toEqual(["t4"]);
  expect(fouten).toEqual([]);
});

for (const [ik, wat] of [["t5", "inactief"], ["t1", "zonder bevoegdheid"], ["weg", "niet meer in het team"]]) {
  test(`gekozen 'ik' is ${wat}: de app vraagt opnieuw wie je bent`, async ({ page }) => {
    const fouten = await open(page, { docs: TEAM2, ik });
    await expect(dialoog(page)).toContainText("Wie ben je?");
    await expect(dialoog(page).locator('select[name="ik"] option')).toHaveText(["Mark Jansen (Ontwerpleider)", "Eva Smit (Ontwerpmanager)", "Lisa Bos (Ontwerpcoördinator)", "Piet Pompen (Teamlid)"]);
    await dialoog(page).locator('select[name="ik"]').selectOption("t3");
    await dialoog(page).getByRole("button", { name: "Verder" }).click();
    await expect(page.locator(".page-head .sub")).toContainText("jij bent Ontwerpmanager");
    expect(fouten).toEqual([]);
  });
}
