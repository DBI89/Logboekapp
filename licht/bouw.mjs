// Bouwt de lichte versie tot één HTML-bestand: dist/ontwerp-logboek.html (los te openen)
// en dist/artifact.html (zelfde inhoud zonder documentkop, voor de deelbare link).
import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const hier = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(hier, "..");
const uit = await build({
  entryPoints: [path.join(hier, "src/app.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  charset: "ascii",
  write: false,
  legalComments: "none",
  alias: { "@": path.join(root, "src") },
  loader: { ".txt": "text" },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});
const js = uit.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = (await readFile(path.join(hier, "src/basis.css"), "utf8")) + "\n" + (await readFile(path.join(hier, "src/logboek.css"), "utf8"));
const fonts = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Mulish:wght@400;600;700&display=swap">';
const inhoud = `<title>Ontwerp logboek</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
${fonts}
<style>${css}</style>
<div id="app"></div><div id="toast" role="status" aria-live="polite"></div>
<script>${js}</script>`;
await mkdir(path.join(hier, "dist"), { recursive: true });
await writeFile(path.join(hier, "dist/artifact.html"), inhoud);
await writeFile(path.join(hier, "dist/ontwerp-logboek.html"), `<!doctype html>\n<html lang="nl"><head><meta charset="utf-8">\n${inhoud.replace(/<div id="app">/, '</head><body><div id="app">')}</body></html>\n`);
console.log(`klaar: ${(inhoud.length / 1024).toFixed(0)} kB`);
