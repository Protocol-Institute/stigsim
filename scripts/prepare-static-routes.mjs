import { copyFile, mkdir, readFile } from "node:fs/promises";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

const outputDir = resolve("dist");
const entryPage = resolve(outputDir, "index.html");
const fallbackPage = resolve(outputDir, "404.html");
const staticRoutes = ["levels", "onboarding", "strategy-lab", "maze-memory", "delivery-lab", "model-war", "highway-lab", "swarm-ant", "model-ant", "maze", "war", "multiplayer", "infinite"];

const entryHtml = await readFile(entryPage, "utf8");

// GitHub Pages serves unknown nested paths through 404.html. Keeping the SPA
// entry there lets direct match URLs such as /multiplayer/:matchId hydrate and
// resolve client-side instead of showing the hosting provider's 404 page.
await copyFile(entryPage, fallbackPage);

const fallbackHtml = await readFile(fallbackPage, "utf8");
if (fallbackHtml !== entryHtml) {
  throw new Error("Static route verification failed for /404.html");
}

for (const route of staticRoutes) {
  const routeDir = resolve(outputDir, route);
  const routePage = resolve(routeDir, "index.html");

  await mkdir(routeDir, { recursive: true });
  await copyFile(entryPage, routePage);

  const routeHtml = await readFile(routePage, "utf8");
  if (routeHtml !== entryHtml) {
    throw new Error(`Static route verification failed for /${route}`);
  }

  console.log(`[static-route] /${route}/ -> ${routePage}`);
}

// Keep the public game independent of the protected preview shell and assets.
await build({
  configFile: false,
  root: resolve("src/modes/super-ant"),
  publicDir: false,
  base: (process.env.BASE_PATH ?? "/").replace(/\/?$/, "/") + "super-ant/",
  plugins: [react()],
  build: { outDir: resolve(outputDir, "super-ant"), emptyOutDir: true },
});
