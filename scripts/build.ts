import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { solidPlugin } from "./solid-plugin";

const outdir = new URL("../dist/web/", import.meta.url);
await rm(outdir, { recursive: true, force: true });
const result = await Bun.build({
  entrypoints: [
    "index.html",
    "audio-worker.ts",
    "audio-track-worker.ts",
    "audio-export-worker.ts",
  ].map((entry) => fileURLToPath(new URL(`../src/${entry}`, import.meta.url))),
  outdir: fileURLToPath(outdir),
  target: "browser",
  plugins: [solidPlugin],
  conditions: ["browser"],
  splitting: true,
  minify: true,
  publicPath: "./",
  naming: { asset: "[name].[ext]" },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!result.success) {
  throw new AggregateError(result.logs, "Browser build failed.");
}

const workletResult = await Bun.build({
  entrypoints: [fileURLToPath(new URL("../src/audio-worklet.ts", import.meta.url))],
  outdir: fileURLToPath(outdir),
  target: "browser",
  conditions: ["browser"],
  minify: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
if (!workletResult.success) {
  throw new AggregateError(workletResult.logs, "Audio worklet build failed.");
}

const workerEntries = ["audio-worker.js", "audio-track-worker.js", "audio-export-worker.js"];
for (const name of ["index.html", "audio-worklet.js", ...workerEntries]) {
  if (!(await Bun.file(new URL(name, outdir)).exists())) {
    throw new Error(`Missing build output: ${name}`);
  }
}

const staticImports = (source: string): string[] =>
  Array.from(
    source.matchAll(/\bimport\s*(?:[^"'();]*?\s*from\s*)?["']([^"']+)["']/gu),
    (match) => match[1] ?? "",
  );
if (staticImports(await Bun.file(new URL("audio-worklet.js", outdir)).text()).length > 0) {
  throw new Error("Audio worklet must not contain static imports.");
}

const pending = [...workerEntries];
const visited = new Set<string>();
while (pending.length > 0) {
  const name = pending.pop();
  if (name === undefined || visited.has(name)) {
    continue;
  }
  visited.add(name);
  const source = await Bun.file(new URL(name, outdir)).text();
  if (source.includes("honky-tonk piano") || source.includes("google.protobuf.DoubleValue")) {
    throw new Error(`Worker bundle contains preset data or protobuf runtime: ${name}`);
  }
  for (const target of staticImports(source)) {
    if (!target.startsWith("./")) {
      continue;
    }
    const importedName = target.slice(2);
    if (importedName.includes("/") || importedName.includes("\\") || importedName === "..") {
      throw new Error(`Worker import must be flat: ${name} imports ${target}`);
    }
    pending.push(importedName);
  }
}
await Bun.write(new URL(".nojekyll", outdir), "");

// Bun injects an inline HMR client in development; production does not need it.
const html = new URL("index.html", outdir);
const sourceHTML = await Bun.file(html).text();
const productionHTML = sourceHTML.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'");
if (productionHTML === sourceHTML) {
  throw new Error("Production script CSP did not remove 'unsafe-inline'.");
}
await Bun.write(html, productionHTML);

await cp(new URL("../public/", import.meta.url), outdir, { recursive: true });
await cp(new URL("../license/", import.meta.url), new URL("license/", outdir), { recursive: true });
await cp(new URL("../UNLICENSE", import.meta.url), new URL("UNLICENSE", outdir));

const serviceWorker = new URL("../src/service-worker/service-worker.ts", import.meta.url);
// Hosting metadata is not a runtime app resource.
const precachePaths = Array.from(new Bun.Glob("**/*").scanSync(fileURLToPath(outdir)))
  .filter((path) => path !== "_headers" && path !== ".nojekyll")
  .sort();
const revision = new Bun.CryptoHasher("sha256");
for (const path of precachePaths) {
  const contents = await Bun.file(new URL(path, outdir)).arrayBuffer();
  revision.update(JSON.stringify([path, contents.byteLength]));
  revision.update(contents);
}
revision.update(await Bun.file(serviceWorker).arrayBuffer());

const swResult = await Bun.build({
  entrypoints: [fileURLToPath(serviceWorker)],
  outdir: fileURLToPath(outdir),
  target: "browser",
  format: "iife",
  minify: true,
  define: {
    BUILD_REVISION: JSON.stringify(revision.digest("hex")),
    PRECACHE_PATHS: JSON.stringify(precachePaths),
  },
});
if (!swResult.success) {
  throw new AggregateError(swResult.logs, "Service worker build failed.");
}
