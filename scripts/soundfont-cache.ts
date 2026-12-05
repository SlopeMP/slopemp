import { createHash } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseSoundFont } from "../src/synth/soundfont-file";

const directory = fileURLToPath(new URL("../.asset-cache/", import.meta.url));
const pending = new Map<string, Promise<ArrayBuffer>>();

const readOrDownload = async (
  url: URL,
  path: string,
  cacheDirectory: string,
): Promise<ArrayBuffer> => {
  const file = Bun.file(path);
  if (await file.exists()) {
    return await file.arrayBuffer();
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    throw new Error(`Could not download SoundFont from ${url.hostname} (${response.status}).`);
  }
  const data = await response.arrayBuffer();
  parseSoundFont(data);
  await mkdir(cacheDirectory, { recursive: true });
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await Bun.write(temporary, data);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return data;
};

export const readCachedSoundFont = async (
  source: string,
  revision = "",
  cacheDirectory = directory,
): Promise<ArrayBuffer> => {
  const url = new URL(source);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Remote SoundFonts require an HTTP or HTTPS URL.");
  }
  url.hash = "";
  const key = createHash("sha256")
    .update(JSON.stringify([url.href, revision]))
    .digest("hex");
  const path = join(cacheDirectory, `${key}.sf`);
  const existing = pending.get(path);
  if (existing !== undefined) {
    return await existing;
  }
  const load = readOrDownload(url, path, cacheDirectory);
  pending.set(path, load);
  try {
    return await load;
  } finally {
    pending.delete(path);
  }
};
