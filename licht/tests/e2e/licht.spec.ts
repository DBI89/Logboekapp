import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const PAGINA = "file://" + path.resolve(__dirname, "../../dist/ontwerp-logboek.html");

async function start(page: Page) {
  // Zonder bestandskiezer van het besturingssysteem: opslaan wordt een download, openen een bestandskeuze.
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showOpenFilePicker;
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker;
  });
  const fouten: string[] = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.goto(PAGINA);
  await page.getByRole("button", { name: /Voorbeeldproject/ }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "Verder" }).click();
  return fouten;
}
const tab = (page: Page, naam: string | RegExp) => page.locator("#tabs").getByRole("tab", { name: naam });
const dialoog = (page: Page) => page.locator("dialog[open]");
async function ikBen(page: Page, naam: string) {
  const waarde = await page.locator("#ik option", { hasText: naam }).getAttribute("value");
  await page.locator("#ik").selectOption(waarde!);
}

test("melden, omzetten, voortgang en goedkeuren", async ({ page }) => {
  const fouten = await start(page);
  await expect(page.getByRole("heading", { name: "Traject N-weg — Viaduct Noord" })).toBeVisible();

  await tab(page, /Inbox/).click();
  await page.getByPlaceholder(/Snel melden/).fill("Wapening steunpunt botst met sparing #VN-SP-1");
  await page.getByRole("button", { name: "Melden", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("M-0005 gemeld");
  await page.getByRole("row", { name: /M-0005/ }).click();
  await expect(page.locator("#paneel")).toContainText("Voorstel (op trefwoorden)");
  await page.getByRole("button", { name: "Omzetten…" }).click();
  await expect(dialoog(page).locator(".chip")).toContainText("VN-SP-1");
  await dialoog(page).getByRole("button", { name: "Omzetten" }).click();
  await expect(page.locator("#paneel h2")).toContainText("IS-0002");

  await page.getByPlaceholder("Wat is er gebeurd of afgesproken?").fill("Constructeur kijkt naar alternatieve sparing.");
  await page.getByRole("button", { name: "Voortgang vastleggen" }).click();
  await expect(page.locator("#paneel .tijdlijn").first()).toContainText("alternatieve sparing");
  await expect(page.getByRole("row", { name: /IS-0002/ })).toContainText("alternatieve sparing");

  await tab(page, "Afwijkingen").click();
  await page.getByRole("row", { name: /AF-0001/ }).click();
  await page.locator("#paneel select.status-menu").selectOption("goedkeuren");
  await expect(page.locator("#paneel .pill").first()).toHaveText("Goedgekeurd");

  // Ongedaan maken zet de status terug.
  await page.getByTitle(/Ongedaan maken/).click();
  await expect(page.locator("#paneel .pill").first()).toHaveText("Ter goedkeuring");

  // Teamlid maakt niet direct een afwijking aan, maar meldt via de inbox.
  await ikBen(page, "Fatma");
  await expect(page.getByRole("button", { name: "Nieuwe afwijking" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nieuwe melding" })).toBeVisible();
  expect(fouten).toEqual([]);
});

test("filter in de kolomkop en direct aanmaken door de ontwerpleider", async ({ page }) => {
  await start(page);
  await tab(page, "Raakvlakken").click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.locator('th .th-btn[data-kol="status"]').click();
  await page.locator('#pop [data-pop-waarde="Concept"]').check();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator(".tabel-voet")).toContainText("1 van 2");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Filters en sortering wissen" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);

  await page.getByRole("button", { name: "Nieuwe raakvlakafspraak" }).click();
  await dialoog(page).getByLabel("Titel").fill("Aansluiting overspanning op steunpunt as-3");
  for (const code of ["VN-OV-23", "VN-SP-3"]) {
    await dialoog(page).locator("[data-kiezer-invoer]").fill(code);
    await dialoog(page).locator("[data-kiezer-invoer]").press("Enter");
  }
  await dialoog(page).getByRole("button", { name: "Aanmaken" }).click();
  await expect(page.locator("#paneel h2")).toContainText("RV-0003");
  await page.locator('#paneel select[name="d.soort"]').selectOption("fysiek");
  await page.locator('#paneel textarea[name="d.afspraak"]').fill("Oplegging op as-3 volgens detail D-12.");
  await page.locator("#paneel").getByRole("button", { name: "Opslaan" }).click();
  await expect(page.locator("#toast")).toContainText("Opgeslagen");

  // Raakvlak met een externe kant: akkoord vraagt om een bron.
  await ikBen(page, "Pieter");
  await page.getByRole("row", { name: /RV-0002/ }).click();
  await page.locator('#paneel [data-act="kant-afgestemd"][data-index="0"]').click();
  await dialoog(page).getByLabel(/Bron/).fill("Mail netbeheerder 2-12-2026");
  await dialoog(page).getByRole("button", { name: "Afgestemd" }).click();
  await page.locator('#paneel [data-act="kant-afgestemd"][data-index="1"]').click();
  await expect(page.locator("#paneel .pill").first()).toHaveText("Afgestemd");
});

test("import met herkoppelen, documentbijlage en projectbestand", async ({ page }) => {
  await start(page);
  await page.getByRole("button", { name: "Importeren" }).click();
  await dialoog(page).getByRole("button", { name: /Voorbeeld DO/ }).click();
  await expect(dialoog(page)).toContainText("verdwenen");
  await dialoog(page).getByRole("button", { name: "Import uitvoeren" }).click();
  await expect(page.getByRole("heading", { name: "Objecten" })).toBeVisible();

  await tab(page, "Documenten").click();
  await page.getByRole("row", { name: /VN-NOT-001/ }).click();
  await expect(page.locator("#paneel")).toContainText("Ten opzichte van revisie A");
  const excel = page.waitForEvent("download");
  await page.getByRole("button", { name: "Bijlage naar Excel" }).click();
  expect((await excel).suggestedFilename()).toBe("VN-NOT-001 logboekbijlage.xlsx");

  const opslaan = page.waitForEvent("download");
  await page.getByRole("button", { name: "Opslaan", exact: true }).click();
  const bestand = await opslaan;
  expect(bestand.suggestedFilename()).toBe("P-2026-014 Traject N-weg - Viaduct Noord.logboek.json");
  const tekst = await readFile((await bestand.path())!, "utf8");
  expect(JSON.parse(tekst).soort).toBe("ontwerp-logboek");

  // Opnieuw openen in een schone pagina.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const kies = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Project openen/ }).click();
  await (await kies).setFiles({ name: "project.logboek.json", mimeType: "application/json", buffer: Buffer.from(tekst) });
  await dialoog(page).getByRole("button", { name: "Verder" }).click();
  await expect(page.locator("#file-state")).toContainText("project.logboek.json");
  await tab(page, "Objecten").click();
  await expect(page.getByText(/Te herkoppelen na de laatste import/)).toBeVisible();
});
