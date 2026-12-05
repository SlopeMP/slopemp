import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { clone, createNote, createSong, createTransaction, required } from "@slopemp/song";
import type { Song } from "@slopemp/song";
import { parseSongBytes, serializeSongBytes } from "@slopemp/song/codec";

import { loadSong, saveSong } from "./song-file";
import { connect, join as joinServer, submit } from "./test-peer";
import type { Peer } from "./test-peer";

type CliProcess = Bun.Subprocess<"ignore", "pipe", "pipe">;
const entry = new URL("./index.ts", import.meta.url).pathname;
const fileName = "currentsong.slopemp";

const inWorkspace = async (run: (directory: string) => Promise<void>): Promise<void> => {
  const workspace = await realpath(await mkdtemp(join(tmpdir(), "slopemp-server-test-")));
  try {
    const directory = join(workspace, "run-server");
    await mkdir(directory);
    await run(directory);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
};

const launch = async (directory: string, settings = ""): Promise<CliProcess> => {
  await writeFile(join(directory, "config.toml"), `port = 0\n${settings}`);
  return Bun.spawn([process.execPath, entry], {
    cwd: join(directory, ".."),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 4000,
    killSignal: "SIGKILL",
  });
};

const addressOf = async (server: CliProcess): Promise<URL> => {
  const reader = server.stdout.getReader();
  const decoder = new TextDecoder();
  let stdout = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        throw new Error(
          `Server closed before listening. ${await new Response(server.stderr).text()}`,
        );
      }
      stdout += decoder.decode(chunk.value, { stream: true });
      const address = /listening at (ws:\/\/\S+)\n/u.exec(stdout)?.[1];
      if (address !== undefined) {
        return new URL(address);
      }
    }
  } finally {
    reader.releaseLock();
  }
};

const commit = async (
  peer: Peer,
  previous: Song,
  proposal: Song,
  revision: number,
): Promise<number> => {
  const id = `persistence-edit-${revision}`;
  submit(peer, id, revision, createTransaction(previous, proposal));
  const result = await peer.next("accepted");
  expect(result.id).toBe(id);
  expect(result.revision).toBe(revision + 1);
  return result.revision;
};

const waitForSong = async (path: string, tempo: number): Promise<Song> => {
  const deadline = performance.now() + 2000;
  while (performance.now() < deadline) {
    if (await Bun.file(path).exists()) {
      const song = parseSongBytes(await readFile(path));
      if (song.tempo === tempo) {
        return song;
      }
    }
    await Bun.sleep(15);
  }
  throw new Error(`Timed out waiting for the song at ${tempo} BPM to be saved.`);
};

test("starts from a song file, saves edits on SIGTERM, and restores them on restart", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    const fixture = createSong();
    fixture.tempo = 120;
    const track = required(fixture.channels[0]);
    track.cells[0] = 1;
    required(track.patterns[1]).notes.push(createNote(0, 1, 48));
    const initialBytes = serializeSongBytes(fixture);
    const baseline = parseSongBytes(initialBytes);
    await writeFile(path, initialBytes);

    await using server = await launch(directory);
    const { peer, welcome } = await joinServer(await addressOf(server));
    expect(welcome.song).toEqual(baseline);

    const changed = clone(baseline);
    changed.tempo = 175;
    const editedTrack = required(changed.channels[0]);
    editedTrack.name = "Harmony";
    required(editedTrack.patterns[1]).notes.push(createNote(2, 3, 55));
    await commit(peer, baseline, changed, welcome.revision);

    // The default timer has not reached its first tick.
    await Bun.sleep(100);
    expect(await readFile(path)).toEqual(Buffer.from(initialBytes));

    server.kill("SIGTERM");
    expect(await server.exited).toBe(0);
    expect(parseSongBytes(await readFile(path))).toEqual(changed);

    await using restarted = await launch(directory);
    const joined = await joinServer(await addressOf(restarted));
    expect(joined.welcome.song).toEqual(changed);
    expect(joined.welcome.revision).toBe(0);
    restarted.kill("SIGTERM");
    expect(await restarted.exited).toBe(0);
  });
});

test("generates a missing song and periodically saves its latest accepted edits", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    await using server = await launch(directory, "save_interval_ms = 100\n");
    const { peer, welcome } = await joinServer(await addressOf(server));
    expect(welcome.song.channels.length).toBeGreaterThan(0);
    expect(welcome.revision).toBe(0);

    let { song } = welcome;
    let { revision } = welcome;
    for (const tempo of [130, 145]) {
      const changed = { ...song, tempo };
      revision = await commit(peer, song, changed, revision);
      expect(await waitForSong(path, tempo)).toEqual(changed);
      song = changed;
    }

    server.kill("SIGINT");
    expect(await server.exited).toBe(0);
    expect(parseSongBytes(await readFile(path))).toEqual(song);
  });
});

test("reports corrupt song files with the codec error and preserves the original bytes", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    const original = Buffer.from("This is not a SlopeMP song file.");
    await writeFile(path, original);
    await using server = await launch(directory);
    const [exitCode, stdout, stderr] = await Promise.all([
      server.exited,
      new Response(server.stdout).text(),
      new Response(server.stderr).text(),
    ]);
    expect(exitCode).toBeGreaterThan(0);
    expect(stdout).not.toContain("listening at");
    expect(stderr).toContain(`Corrupt song file ${path}`);
    expect(stderr).toContain("error: Invalid or corrupt SlopeMP data.");
    expect(await readFile(path)).toEqual(original);
  });
});

test("reports filesystem issues if the song path is a directory", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    await mkdir(path);
    await using server = await launch(directory);
    const [exitCode, stderr] = await Promise.all([
      server.exited,
      new Response(server.stderr).text(),
    ]);
    expect(exitCode).toBeGreaterThan(0);
    expect(stderr).toContain(`Could not read song file ${path}`);
    expect(stderr).toContain("EISDIR");
  });
});

test("requires the password configured in TOML", async () => {
  await inWorkspace(async (directory) => {
    await using server = await launch(directory, 'password = "private room"\n');
    const address = await addressOf(server);
    const incorrect = await connect(address);
    incorrect.send({ type: "hello", password: "wrong" });
    expect((await incorrect.next("error")).reason).toBe("Incorrect server password.");
    const { welcome } = await joinServer(address, "private room");
    expect(welcome.revision).toBe(0);
    server.kill("SIGTERM");
    expect(await server.exited).toBe(0);
  });
});

for (const settings of [
  'passwrod = "secret"',
  'tls_cert = ""\ntls_key = ""',
  'allowed_origins = ["https://example.com/path"]',
  "allowed_origins = [42]",
]) {
  test(`rejects invalid configuration: ${settings}`, async () => {
    await inWorkspace(async (directory) => {
      await using server = await launch(directory, `${settings}\n`);
      const [exitCode, stdout, stderr] = await Promise.all([
        server.exited,
        new Response(server.stdout).text(),
        new Response(server.stderr).text(),
      ]);
      expect(exitCode).toBeGreaterThan(0);
      expect(stdout).not.toContain("listening at");
      expect(stderr).toContain(
        settings.startsWith("passwrod")
          ? "Unknown config key passwrod"
          : (settings.split(" ")[0] ?? ""),
      );
      expect(await Bun.file(join(directory, fileName)).exists()).toBe(false);
    });
  });
}

test("persists the initial identity privately and leaves clean songs untouched", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    const orphan = `.${fileName}.2147483647.${crypto.randomUUID()}.tmp`;
    const active = `.${fileName}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await writeFile(join(directory, orphan), "interrupted write");
    await writeFile(join(directory, active), "active write");
    await writeFile(join(directory, "unrelated.tmp"), "unrelated");
    await using server = await launch(directory, "save_interval_ms = 30\n");
    const { welcome } = await joinServer(await addressOf(server));
    expect(parseSongBytes(await readFile(path))).toEqual(welcome.song);
    const initial = await stat(path);
    expect(initial.mode & 0o777).toBe(0o600);
    expect(await readdir(directory)).not.toContain(orphan);
    expect(await readdir(directory)).toContain(active);
    expect(await readdir(directory)).toContain("unrelated.tmp");
    await Bun.sleep(150);
    expect((await stat(path)).mtimeMs).toBe(initial.mtimeMs);
    server.kill("SIGTERM");
    expect(await server.exited).toBe(0);
    expect((await stat(path)).mtimeMs).toBe(initial.mtimeMs);
    await using restarted = await launch(directory);
    expect((await joinServer(await addressOf(restarted))).welcome.song.id).toBe(welcome.song.id);
    restarted.kill("SIGTERM");
    expect(await restarted.exited).toBe(0);
  });
});

test("rejects oversized files and symbolic links and FIFOs before reading song data", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    await writeFile(path, "");
    await truncate(path, 16 * 1024 * 1024 + 1);
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
    await expect(loadSong(path)).rejects.toThrow(`Could not read song file ${path}.`);
    await rm(path);
    await symlink(join(directory, "missing"), path);
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
    await expect(loadSong(path)).rejects.toThrow(`Could not read song file ${path}.`);
    await rm(path);
    // eslint-disable-next-line bun/no-unportable-commands -- A real FIFO exercises the Unix file-type check.
    expect(Bun.spawnSync(["mkfifo", path]).exitCode).toBe(0);
    // eslint-disable-next-line @typescript-eslint/no-confusing-void-expression -- Bun types async matchers as void.
    await expect(loadSong(path)).rejects.toThrow(`Could not read song file ${path}.`);
  });
});

test("serializes concurrent writes and removes completed temporary files", async () => {
  await inWorkspace(async (directory) => {
    const path = join(directory, fileName);
    const first = createSong();
    const last = { ...first, tempo: 180 };
    await Promise.all([saveSong(path, first), saveSong(path, last)]);
    expect(await loadSong(path)).toEqual(last);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(directory)).toEqual([fileName]);
  });
});
