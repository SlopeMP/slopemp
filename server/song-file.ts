import { constants } from "node:fs";
import { lstat, open, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { createSong } from "@slopemp/song";
import type { Song } from "@slopemp/song";
import { parseSongBytes, serializeSongBytes } from "@slopemp/song/codec";

const maximumBytes = 16 * 1024 * 1024;
const writes = new Map<string, Promise<void>>();
const fileMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

const inspectSongFile = async (path: string): Promise<Awaited<ReturnType<typeof lstat>> | null> => {
  try {
    return await lstat(path);
  } catch (error) {
    if (fileMissing(error)) {
      return null;
    }
    throw new Error(`Could not inspect song file ${path}.`, { cause: error });
  }
};

const readSongFile = async (path: string): Promise<Uint8Array | null> => {
  const entry = await inspectSongFile(path);
  if (entry === null) {
    return null;
  }
  try {
    if (!entry.isFile()) {
      throw new Error(
        entry.isDirectory()
          ? "EISDIR: song path is a directory."
          : "Song path must be a regular file.",
      );
    }
    if (entry.size > maximumBytes) {
      throw new Error("Song file exceeds 16 MiB.");
    }
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > maximumBytes) {
        throw new Error("Song file must be a regular file no larger than 16 MiB.");
      }
      // A bounded read also protects against a file growing after inspection.
      const bytes = new Uint8Array(maximumBytes + 1);
      let length = 0;
      while (length < bytes.length) {
        const result = await file.read(bytes, length, bytes.length - length, null);
        if (result.bytesRead === 0) {
          break;
        }
        length += result.bytesRead;
      }
      if (length > maximumBytes) {
        throw new Error("Song file exceeds 16 MiB.");
      }
      return bytes.subarray(0, length);
    } finally {
      await file.close();
    }
  } catch (error) {
    throw new Error(`Could not read song file ${path}.`, { cause: error });
  }
};

export const loadSong = async (path: string): Promise<Song> => {
  const bytes = await readSongFile(path);
  if (bytes === null) {
    return createSong();
  }
  try {
    return parseSongBytes(bytes);
  } catch (error) {
    throw new Error(`Corrupt song file ${path}.`, { cause: error });
  }
};

export const cleanupSongTemps = async (path: string): Promise<void> => {
  const prefix = `.${basename(path)}.`;
  for (const name of await readdir(dirname(path))) {
    if (!name.startsWith(prefix) || !name.endsWith(".tmp")) {
      continue;
    }
    const parts = name.slice(prefix.length, -4).split(".");
    const pid = Number(parts[0]);
    if (
      parts.length !== 2 ||
      !Number.isSafeInteger(pid) ||
      pid < 1 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(parts[1] ?? "")
    ) {
      continue;
    }
    try {
      process.kill(pid, 0);
      continue;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
        continue;
      }
    }
    const temporary = join(dirname(path), name);
    try {
      if ((await lstat(temporary)).isFile()) {
        await rm(temporary);
      }
    } catch (error) {
      if (!fileMissing(error)) {
        throw error;
      }
    }
  }
};

const writeSong = async (path: string, bytes: Uint8Array): Promise<void> => {
  const temporary = join(
    dirname(path),
    `.${basename(path)}.${process.pid}.${crypto.randomUUID()}.tmp`,
  );
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
    const directory = await open(dirname(path), "r");
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } catch (error) {
    try {
      await rm(temporary, { force: true });
    } catch {
      // Preserve the original write failure.
    }
    throw error;
  }
};

export const saveSong = async (path: string, song: Song): Promise<void> => {
  const target = resolve(path);
  const bytes = serializeSongBytes(song);
  const previous = writes.get(target) ?? Promise.resolve();
  const writeAfterPrevious = async (): Promise<void> => {
    try {
      await previous;
    } catch {
      // A failed save leaves subsequent saves free to retry.
    }
    await writeSong(target, bytes);
  };
  const pending = writeAfterPrevious();
  writes.set(target, pending);
  try {
    await pending;
  } finally {
    if (writes.get(target) === pending) {
      writes.delete(target);
    }
  }
};
