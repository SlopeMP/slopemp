import { parseSongBytes } from "@slopemp/song/codec";

import { snapshotAudioResources } from "../src/audio";
import { renderAudioExport } from "../src/audio-export-worker";
import { loadSoundFont } from "../src/soundfont-loader";
import { readCachedSoundFont } from "./soundfont-cache";

const [input, output] = process.argv.slice(2);
if (input === undefined || output === undefined || !/\.(?:wav|mp3)$/iu.test(output)) {
  throw new Error("Usage: bun scripts/render-song.ts <song.slopemp> <output.wav|output.mp3>");
}

const song = parseSongBytes(await Bun.file(input).bytes());
const soundFonts = new Set<string>();
for (const channel of song.channels) {
  for (const instrument of channel.instruments) {
    if (instrument.type === "SoundFont") {
      soundFonts.add(instrument.resourceId);
    } else if (instrument.resourceId !== "") {
      throw new Error(`Command-line export does not support the asset used by ${instrument.name}.`);
    }
  }
}
for (const id of soundFonts) {
  const resource = song.resources.find((entry) => entry.id === id);
  if (resource === undefined) {
    throw new Error(`Missing SoundFont resource ${id}.`);
  }
  await loadSoundFont(id, async () =>
    resource.metadata?.bundled === true
      ? await Bun.file(new URL(resource.url, new URL("../public/", import.meta.url))).arrayBuffer()
      : await readCachedSoundFont(resource.url, resource.metadata?.revision),
  );
}
const { buffer } = await renderAudioExport(
  {
    song,
    sampleRate: 44_100,
    threadCount: 1,
    sequence: Array.from({ length: song.barCount }, (_, bar) => bar),
    format: output.toLowerCase().endsWith(".wav") ? "wav" : "mp3",
    resources: snapshotAudioResources(soundFonts),
  },
  () => {
    // The command reports errors via its exit status.
  },
);
await Bun.write(output, buffer);
