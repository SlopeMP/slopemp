import { afterEach, beforeEach, expect, test } from "bun:test";

import { BrowserHistory, loadEditor } from "../../src/browser-history";
import { createSong } from "../../src/model";
import { decodeSong, encodeSong } from "../../src/storage";

type BrowserEntry = { state: unknown; href: string };
const originals = new Map<string, PropertyDescriptor | undefined>();
let entries: BrowserEntry[] = [];
let cursor = 0;
let goCalls = 0;
let forwardCalls = 0;
let noOp = false;
let disconnect: (() => void) | null = null;
const disconnectCurrent = (): void => {
  disconnect?.();
  disconnect = null;
};
let events = new EventTarget();
const current = (): BrowserEntry => {
  const entry = entries[cursor];
  if (entry === undefined) {
    throw new Error("Missing browser entry");
  }
  return entry;
};
const pop = (): void => {
  events.dispatchEvent(new Event("popstate"));
};
const replace = (state: unknown, _title: string, url?: URL | string | null): void => {
  entries[cursor] = {
    state,
    href: url === undefined || url === null ? current().href : String(url),
  };
};
const install = (name: string, value: unknown): void => {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, value });
};
beforeEach(() => {
  entries = [{ state: null, href: "https://slopemp.test/" }];
  cursor = 0;
  goCalls = 0;
  forwardCalls = 0;
  noOp = false;
  events = new EventTarget();
  install("location", {
    get href(): string {
      return current().href;
    },
    get hash(): string {
      return new URL(current().href).hash;
    },
  });
  install("history", {
    get state(): unknown {
      return current().state;
    },
    get length(): number {
      return entries.length;
    },
    replaceState: replace,
    pushState: (state: unknown, title: string, url?: URL | string | null): void => {
      entries.splice(cursor + 1);
      entries.push({ state: null, href: current().href });
      cursor++;
      replace(state, title, url);
    },
    go: (direction: number): void => {
      goCalls++;
      if (!noOp && entries[cursor + direction] !== undefined) {
        cursor += direction;
        pop();
      }
    },
    forward: (): void => {
      forwardCalls++;
    },
  });
  install("addEventListener", events.addEventListener.bind(events));
  install("removeEventListener", events.removeEventListener.bind(events));
});
afterEach(() => {
  disconnectCurrent();
  for (const [name, descriptor] of originals) {
    if (descriptor === undefined) {
      Reflect.deleteProperty(globalThis, name);
    } else {
      Object.defineProperty(globalThis, name, descriptor);
    }
  }
  originals.clear();
});
const connect = (songInURL = true): BrowserHistory => {
  const history = new BrowserHistory(createSong(), songInURL);
  disconnect = history.connect(
    (): undefined => undefined,
    (message) => {
      throw new Error(message);
    },
  );
  history.execute((song) => {
    song.tempo = 190;
  });
  return history;
};

test("no-op browser traversal falls back to working in-memory undo and redo", async () => {
  const history = connect();
  noOp = true;
  expect(history.undo()).toBe(true);
  expect(history.undo()).toBe(false);
  await Bun.sleep(1100);
  expect(history.song.tempo).toBe(150);
  expect(history.redo()).toBe(true);
  expect(history.song.tempo).toBe(190);
  expect(history.undo()).toBe(true);
  expect(goCalls).toBe(1);
});

test("an edit during navigation cancels the pending fallback", async () => {
  const history = connect();
  noOp = true;
  history.undo();
  history.execute((song) => {
    song.tempo = 200;
  });
  await Bun.sleep(1100);
  expect(history.song.tempo).toBe(200);
  expect(history.undo()).toBe(true);
  expect(history.song.tempo).toBe(190);
  pop();
  expect(history.song.tempo).toBe(190);
});

test("collaboration leaves unrelated Back and Forward entries alone", () => {
  const history = connect();
  history.beginCollaboration(createSong(), {
    editable: () => true,
    submit: () => null,
    onError: (): undefined => undefined,
  });
  const entry = current();
  entries[cursor] = { state: null, href: "https://slopemp.test/#unrelated" };
  pop();
  pop();
  expect(forwardCalls).toBe(0);
  expect(current()).toEqual({ state: null, href: "https://slopemp.test/#unrelated" });
  expect(history.song.tempo).toBe(150);
  entries[cursor] = entry;
});

test("empty and unrelated hashes preserve browser history availability", () => {
  const history = connect();
  const entry = current();
  for (const hash of ["", "#unrelated"]) {
    entries[cursor] = { state: null, href: `https://slopemp.test/${hash}` };
    pop();
    expect(history.song.tempo).toBe(190);
    expect(current().state).toBeNull();
  }
  entries[cursor] = entry;
  expect(history.undo()).toBe(true);
  expect(goCalls).toBe(1);
  expect(history.song.tempo).toBe(150);
  expect(history.redo()).toBe(true);
  expect(history.song.tempo).toBe(190);
});

test("corrupt slopemp history state preserves the current edit and reports an error", () => {
  const errors: string[] = [];
  const history = new BrowserHistory(createSong(), true);
  disconnect = history.connect(
    (): undefined => undefined,
    (message) => {
      errors.push(message);
    },
  );
  history.execute((song) => {
    song.tempo = 184;
  });
  entries[cursor] = {
    state: { slopemp: { data: "corrupt" } },
    href: "https://slopemp.test/#corrupt",
  };
  pop();
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain("The current edit is preserved");
  expect(history.song.tempo).toBe(184);
  expect(history.undo()).toBe(true);
  expect(history.song.tempo).toBe(150);
  expect(history.redo()).toBe(true);
  expect(history.song.tempo).toBe(184);
});

for (const songInURL of [true, false]) {
  test(`history state stores one song payload with song URLs ${String(songInURL)}`, async () => {
    const history = connect(songInURL);
    const data = encodeSong(history.song);
    expect(JSON.stringify(current().state).split(data)).toHaveLength(2);
    expect(new URL(current().href).hash).toBe(songInURL ? `#${data}` : "");
    if (songInURL) {
      expect(decodeSong(new URL(current().href).hash).tempo).toBe(190);
    }
    expect(history.undo()).toBe(true);
    expect(history.song.tempo).toBe(150);
    expect(history.redo()).toBe(true);
    expect(history.song.tempo).toBe(190);
    disconnectCurrent();
    const { history: reloaded } = await loadEditor();
    reloaded.setSongInURL(songInURL);
    const disconnectReloaded = reloaded.connect(
      (): undefined => undefined,
      (): undefined => undefined,
    );
    try {
      expect(reloaded.song.tempo).toBe(190);
      expect(reloaded.undo()).toBe(true);
      expect(reloaded.song.tempo).toBe(150);
      expect(reloaded.redo()).toBe(true);
      expect(reloaded.song.tempo).toBe(190);
    } finally {
      disconnectReloaded();
    }
  });
}
