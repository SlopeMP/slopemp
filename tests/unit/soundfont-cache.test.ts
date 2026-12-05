import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readCachedSoundFont } from "../../scripts/soundfont-cache";

test("SoundFont cache coalesces reads, ignores fragments, and stores each revision", async () => {
  const directory = await mkdtemp(join(tmpdir(), "slopemp-soundfont-cache-"));
  const fixture = Bun.file(new URL("../fixtures/soundfont-vorbis.sf3", import.meta.url));
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      requests++;
      return new Response(fixture);
    },
  });
  const url = new URL("font.sf3", server.url).href;
  try {
    const [first, second] = await Promise.all([
      readCachedSoundFont(url, "1", directory),
      readCachedSoundFont(`${url}#fragment`, "1", directory),
    ]);
    expect(first).toEqual(await fixture.arrayBuffer());
    expect(second).toBe(first);
    expect(requests).toBe(1);
    await readCachedSoundFont(url, "2", directory);
    expect(requests).toBe(2);
    await server.stop(true);
    expect(await readCachedSoundFont(url, "1", directory)).toEqual(first);
  } finally {
    await server.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
});

test("SoundFont cache retries when a download was not a SoundFont", async () => {
  const directory = await mkdtemp(join(tmpdir(), "slopemp-soundfont-cache-"));
  const fixture = Bun.file(new URL("../fixtures/soundfont-vorbis.sf3", import.meta.url));
  let sendFont = false;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(sendFont ? fixture : "<html>Asset unavailable</html>"),
  });
  const url = new URL("font.sf3", server.url).href;
  try {
    const failed = await readCachedSoundFont(url, "", directory).catch((error: unknown) => error);
    expect(String(failed)).toContain("valid SF2 or SF3");
    sendFont = true;
    expect(await readCachedSoundFont(url, "", directory)).toEqual(await fixture.arrayBuffer());
  } finally {
    await server.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
});
