// Browsertest portaalmodus: de Vite-build draait als apps/logboek/index.html met een geïnjecteerde context
// (sessionStorage['portaal:context']) en geheugenadapter (window.__portaalTestAdapter), en één keer zonder context.
import { test, expect, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const DIST = path.resolve(__dirname, "../../.data/browser-dist");
const TYPEN: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
};

const PID = "6f0c2a4e-1b7d-4c3e-9a51-0d2b8e7f9a10";
const obj = (id: string, code: string, naam: string, niveau: number, ouderId: string | null) => ({
  id, code, naam, niveau, ouderId, objecttype: "Gemaal", toepassing: null, locatie: null, extern: false, eigenaarOrganisatie: null, uri: null,
});
const GV = obj("obj-gv", "GV", "Gemaal Voorofsepolder", 0, null);
const GVPK = obj("obj-gv-pk", "GV.PK", "Pompkelder Voorofsepolder", 1, GV.id);
const GVPI = obj("obj-gv-pi", "GV.PI", "Pompinstallatie Voorofsepolder", 1, GV.id);
const GD = obj("obj-gd", "GD", "Gemaal Doespolder", 0, null);
const GDPK = obj("obj-gd-pk", "GD.PK", "Pompkelder Doespolder", 1, GD.id);
const SO = obj("obj-so", "SO", "Stuw <b>Oost</b>", 0, null);

function structuur(objecten = [GV, GVPK, GVPI, GD, GDPK, SO]) {
  return {
    format: "projectstructuur", schemaVersion: 1, projectId: PID,
    project: { nummer: "000996", naam: "Van Boekel - Gemalen", opdrachtgever: "Waterschap", start: null, eind: null },
    fasen: ["VO", "DO", "UO"], objecten, wbs: [],
    team: [
      { id: "t1", naam: "Anna de Vries", organisatie: "Van Boekel", rol: "Projectleider", email: "anna@voorbeeld.nl" },
      { id: "t2", naam: "Mark Jansen", organisatie: "Nobleo", rol: "Ontwerpleider", email: "m.jansen@voorbeeld.nl" },
    ],
    bijgewerkt: "2026-12-08T00:00:00Z",
  };
}
const SPAD = `projecten/${PID}`;
const SAM = `projecten/${PID}/samenvattingen/logboek`;
const STAAT = `projecten/${PID}/appstaat/logboek-0`;
const BRON = {
  app: "logboek",
  bijgewerkt: "2026-12-01T10:00:00.000Z",
  registraties: [
    { nummer: "IS-0001", type: "issue", titel: "Sparing pompkelder", status: "open", datum: "2026-11-03", objectIds: [GVPK.id] },
    { nummer: "IS-0002", type: "issue", titel: "Kabeltracé Doespolder", status: "in_behandeling", datum: "2026-11-04", objectIds: [GDPK.id] },
    { nummer: "WZ-0001", type: "wijziging", titel: "Dompelpompen i.p.v. vijzel", status: "goedgekeurd", datum: "2026-10-15", objectIds: [GV.id] },
  ],
};
const metBron = () => ({ [SPAD]: structuur(), [STAAT]: { deel: 0, totaal: 1, rev: "r1", tekst: JSON.stringify(BRON) } });

// Vóór de scripts van de app: context in sessionStorage en een geheugenadapter (inhoud zichtbaar als window.__docs).
function injecteer({ docs, context }: { docs: Record<string, unknown>; context: { projectId: string; objectId: string | null } | null }) {
  if (context) sessionStorage.setItem("portaal:context", JSON.stringify(context));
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
      return [...map.keys()].filter((k) => k.startsWith(c + "/") && k.split("/").length === diepte)
        .map((k) => ({ id: k.split("/").pop(), data: JSON.parse(map.get(k)!) }));
    },
  };
}

let server: Server;
let basis: string;
test.beforeAll(async () => {
  if (!existsSync(path.join(DIST, "index.html"))) throw new Error("Eerst bouwen: npx vite build (of npm run e2e:portaal)");
  server = createServer((req, res) => {
    const url = (req.url ?? "/").split("?")[0];
    if (url === "/index.html") {
      res.setHeader("content-type", TYPEN[".html"]);
      return res.end("<!doctype html><title>Projectportaal</title><p>portaal</p>");
    }
    const m = /^\/apps\/logboek\/(.*)$/.exec(url);
    const bestand = m ? path.join(DIST, m[1] || "index.html") : "";
    if (!m || !bestand.startsWith(DIST) || !existsSync(bestand) || !statSync(bestand).isFile()) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("content-type", TYPEN[path.extname(bestand)] ?? "application/octet-stream");
    res.end(readFileSync(bestand));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const adres = server.address();
  basis = `http://127.0.0.1:${typeof adres === "object" && adres ? adres.port : 0}`;
});
test.afterAll(() => void server?.close());

async function open(page: Page, { docs = { [SPAD]: structuur() } as Record<string, unknown>, objectId = null as string | null, context = true, hash = "" } = {}) {
  const fouten: string[] = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.addInitScript(injecteer, { docs, context: context ? { projectId: PID, objectId } : null });
  await page.goto(`${basis}/apps/logboek/index.html${hash}`);
  return fouten;
}
const docs = (page: Page) =>
  page.evaluate(() => Object.fromEntries([...(window as unknown as { __docs: Map<string, string> }).__docs].map(([k, v]) => [k, JSON.parse(v)])));
const wachtOpSamenvatting = (page: Page, test: string) =>
  page.waitForFunction(
    ([pad, t]) => {
      const v = (window as unknown as { __docs: Map<string, string> }).__docs.get(pad);
      return !!v && new Function("s", `return ${t}`)(JSON.parse(v));
    },
    [SAM, test] as const,
    { timeout: 10_000 },
  );
const menu = (page: Page, naam: string) => page.locator("#hoofdmenu").getByRole("link", { name: naam, exact: true }).click();

test("met context, lege database: objecten uit de structuur, ← Portaal, geen handmatige structuurimport", async ({ page }) => {
  const fouten = await open(page);
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "← Portaal" })).toBeVisible();
  await expect(page.getByText("Demo", { exact: true })).toHaveCount(0);
  // Ruling 17: de structuur komt uit het portaal; geen handmatige import.
  await expect(page.locator("#hoofdmenu").getByRole("link", { name: "Structuur import" })).toHaveCount(0);

  await menu(page, "Objecten");
  await expect(page.getByRole("heading", { name: "Objecten" })).toBeVisible();
  for (const o of [GV, GVPK, GVPI, GD, GDPK, SO]) await expect(page.getByText(o.naam, { exact: true })).toBeVisible();
  await expect(page.locator(".filterbalk")).toHaveCount(0);

  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(`${basis}/index.html#start`);
  expect(fouten).toEqual([]);
});

test("geen samenvatting in het portaal en een lege database: de start schrijft niets", async ({ page }) => {
  const voor = { [SPAD]: structuur() };
  const fouten = await open(page, { docs: voor });
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await menu(page, "Objecten");
  await expect(page.getByText("Gemaal Doespolder", { exact: true })).toBeVisible();
  await page.waitForTimeout(2000);
  expect(await docs(page)).toEqual(voor);
  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(`${basis}/index.html#start`);
  expect(fouten).toEqual([]);
});

test("geseede samenvatting, geen appstaat: registraties overgenomen, samenvatting na de start gelijk", async ({ page }) => {
  const fouten = await open(page, { docs: { [SPAD]: structuur(), [SAM]: BRON } });
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await menu(page, "Issues");
  await expect(page.getByRole("link", { name: "IS-0001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "IS-0002" })).toBeVisible();
  await page.waitForTimeout(1500);
  const sam = (await docs(page))[SAM];
  expect(sam.registraties).toEqual(BRON.registraties);
  expect(fouten).toEqual([]);
});

test("filter op Gemaal Voorofsepolder: objecten en registraties beperkt; ✕ heft het op; registraties uit de bron", async ({ page }) => {
  const fouten = await open(page, { docs: metBron(), objectId: GV.id });
  await expect(page.getByRole("heading", { name: "Objecten" })).toBeVisible({ timeout: 60_000 });
  const balk = page.locator(".filterbalk");
  await expect(balk).toBeVisible();
  expect((await balk.innerText()).replace(/\s+/g, " ").trim()).toBe("Gefilterd op Gemaal Voorofsepolder ✕");
  await expect(page.getByText("Pompkelder Voorofsepolder", { exact: true })).toBeVisible();
  await expect(page.getByText("Gemaal Doespolder", { exact: true })).toHaveCount(0);

  await menu(page, "Issues");
  await expect(page.getByRole("heading", { name: "Issues" })).toBeVisible();
  await expect(page.getByRole("link", { name: "IS-0001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "IS-0002" })).toHaveCount(0);

  // De samenvatting na de start bevat de drie overgenomen registraties met dezelfde objectIds.
  await wachtOpSamenvatting(page, "s.registraties.length === 3");
  const sam = (await docs(page))[SAM];
  expect(sam.registraties.map((r: { nummer: string; objectIds: string[] }) => [r.nummer, r.objectIds])).toEqual(
    BRON.registraties.map((r) => [r.nummer, r.objectIds]),
  );

  await balk.getByRole("button", { name: "Filter opheffen" }).click();
  await expect(page.locator(".filterbalk")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "IS-0002" })).toBeVisible();
  await menu(page, "Objecten");
  await expect(page.getByText("Gemaal Doespolder", { exact: true })).toBeVisible();
  expect(fouten).toEqual([]);
});

test("na een nieuwe registratie wordt de samenvatting bijgewerkt", async ({ page }) => {
  const fouten = await open(page, { docs: metBron() });
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await wachtOpSamenvatting(page, "s.registraties.length === 3");
  await menu(page, "Issues");
  await page.getByRole("button", { name: "Nieuw issue" }).click();
  await page.getByRole("textbox", { name: "Titel" }).fill("Nieuw issue uit de browsertest");
  await page.getByRole("button", { name: "Aanmaken" }).click();
  await expect(page.getByRole("region", { name: "Registratie IS-0003" })).toBeVisible();
  await wachtOpSamenvatting(page, "s.registraties.some((r) => r.nummer === 'IS-0003' && r.titel === 'Nieuw issue uit de browsertest')");
  const alle = await docs(page);
  const wijzer = alle[`projecten/${PID}/appstaat/logboek`] as { rev: string };
  const staat = JSON.parse((alle[`projecten/${PID}/appstaat/logboek-${wijzer.rev}-0`] as { tekst: string }).tekst);
  expect(staat.registraties.length).toBe(4);
  expect(fouten).toEqual([]);
});

test("markup in een objectnaam blijft tekst in de filterbalk", async ({ page }) => {
  const fouten = await open(page, { objectId: SO.id });
  const balk = page.locator(".filterbalk");
  await expect(balk).toBeVisible({ timeout: 60_000 });
  expect(await balk.innerText()).toContain("Gefilterd op Stuw <b>Oost</b>");
  await expect(balk.locator("b")).toHaveCount(0);
  expect(fouten).toEqual([]);
});

test("start mislukt (structuur niet over te nemen): duidelijke melding, niets in het portaal gewijzigd", async ({ page }) => {
  const kapot = { [SPAD]: structuur([GV, { ...GVPK, niveau: 5 }]) };
  await open(page, { docs: kapot });
  await expect(page.getByRole("heading", { name: "Ontwerp logboek kon niet starten in het portaal" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("alert")).toContainText("niveau 5");
  await page.waitForTimeout(1500);
  expect(await docs(page)).toEqual(kapot);
  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(`${basis}/index.html#start`);
});

test("zonder context: de demo zoals altijd, geen portaal", async ({ page }) => {
  const fouten = await open(page, { context: false });
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Beginstand herstellen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "← Portaal" })).toHaveCount(0);
  await expect(page.locator(".filterbalk")).toHaveCount(0);
  await expect(page.locator("#hoofdmenu").getByRole("link", { name: "Structuur import" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __adapterGebruikt: boolean }).__adapterGebruikt)).toBe(false);
  expect(fouten).toEqual([]);
});

// ---------- Eindreview ----------

test("item 2: nieuwere portaalgegevens dan deze browser → alleen-lezen, niets geschreven; overnemen haalt ze binnen", async ({ page }) => {
  const fouten = await open(page, { docs: metBron() });
  await expect(page.getByRole("heading", { name: "Mijn werk" })).toBeVisible({ timeout: 60_000 });
  await wachtOpSamenvatting(page, "s.registraties.length === 3");
  await expect(page.locator("[data-portaal-alleen-lezen]")).toHaveCount(0);

  // Het portaal is intussen teruggezet/bijgewerkt: andere samenvatting bij de volgende start (zelfde browserdatabase).
  const nieuwer = {
    app: "logboek",
    bijgewerkt: "2026-12-08T09:00:00.000Z",
    registraties: [
      { nummer: "IS-0001", type: "issue", titel: "Sparing pompkelder (uit het portaal)", status: "opgelost", datum: "2026-11-03", objectIds: [GVPK.id] },
      { nummer: "IS-0009", type: "issue", titel: "Alleen in het portaal", status: "open", datum: "2026-12-02", objectIds: [GD.id] },
    ],
  };
  const portaalDocs = { [SPAD]: structuur(), [SAM]: nieuwer };
  await page.addInitScript(injecteer, { docs: portaalDocs, context: { projectId: PID, objectId: null } });
  await page.reload();
  const melding = page.locator("[data-portaal-alleen-lezen]");
  await expect(melding).toBeVisible({ timeout: 60_000 });
  await expect(melding).toContainText("Alleen lezen");
  await page.waitForTimeout(2000);
  expect(await docs(page)).toEqual(portaalDocs);

  await melding.getByRole("button", { name: "Gegevens uit het portaal overnemen" }).click();
  await expect(melding).toHaveCount(0);
  await menu(page, "Issues");
  await expect(page.getByRole("link", { name: "IS-0009" })).toBeVisible();
  await expect(page.getByRole("link", { name: "IS-0002" })).toHaveCount(0);
  expect(fouten).toEqual([]);
});

test("item 10: \"← Portaal\" met objectfilter gaat terug naar het objectscherm", async ({ page }) => {
  const fouten = await open(page, { objectId: GV.id });
  await expect(page.locator(".filterbalk")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(`${basis}/index.html#object-${GV.id}`);
  expect(fouten).toEqual([]);
});

test("item 3: context alleen in de hash → portaalmodus", async ({ page }) => {
  const fouten = await open(page, { context: false, hash: `#p-${PID}` });
  await expect(page.getByRole("button", { name: "← Portaal" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Demo", { exact: true })).toHaveCount(0);
  expect(fouten).toEqual([]);
});

test("item 3: context maar portaal niet bereikbaar → melding in plaats van de demo", async ({ page }) => {
  const fouten = await open(page, { docs: {} });
  const melding = page.locator("[role=alertdialog]", { hasText: "Projectportaal niet bereikbaar" });
  await expect(melding).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText("Demo", { exact: true })).toHaveCount(0);
  expect(await docs(page)).toEqual({});
  await expect(melding.getByRole("button", { name: "Opnieuw proberen" })).toBeVisible();
  await melding.getByRole("button", { name: "← Portaal" }).click();
  await page.waitForURL(`${basis}/index.html#start`);
  expect(fouten).toEqual([]);
});
