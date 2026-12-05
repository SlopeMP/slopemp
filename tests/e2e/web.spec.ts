import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { createNote, createSong } from "../../src/model";
import type { Note, Song } from "../../src/model";
import { copyPatterns, setChannelCount, setSongLength } from "../../src/operations";
import { decodeSong, encodeSong, serializePatternClipboard } from "../../src/storage";
import { writeStoredState } from "./stored-state";
const requireValue = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error("Expected a saved song value.");
  }
  return value;
};
const readSong = async (page: Page): Promise<Song> =>
  decodeSong(await page.evaluate(() => location.hash.slice(1)));
const saved = async (page: Page): Promise<Song> => {
  await expect.poll(async () => await page.evaluate(() => location.hash.length)).toBeGreaterThan(1);
  await page.waitForTimeout(360);
  return await readSong(page);
};
const command = async (page: Page, name: string): Promise<void> => {
  await page
    .getByRole("combobox", { name: / menu$/u })
    .filter({ has: page.locator(`option[value="${name}"]`) })
    .selectOption(name);
};
const gridClick = async (page: Page, x = 0.1, y = 0.5): Promise<void> => {
  const grid = page.getByTestId("note-grid");
  const box = await grid.boundingBox();
  if (!box) {
    throw new Error("Missing note grid");
  }
  await grid.click({ position: { x: box.width * x, y: box.height * y } });
};
test.beforeEach(async ({ page }) => {
  await page.goto("./");
});

test("initial composition and mandatory control order fill the viewport without errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(page).toHaveTitle("SlopeMP");
  await expect(page.getByRole("heading", { name: "SlopeMP", level: 1 })).toHaveCount(0);
  for (const [name, value] of [
    ["Tempo", "150"],
    ["Beats per bar", "8"],
    ["Song length", "16"],
    ["Tracks", "3"],
    ["Automations", "0"],
    ["Max patterns", "8"],
  ] as const) {
    await expect(page.getByRole("spinbutton", { name, exact: true })).toHaveValue(value);
  }
  await expect(page.getByTestId("cell-0-0")).toHaveText("0");
  await expect(page.getByTestId("cell-0-4")).toHaveText("0");
  await expect(page.getByRole("slider", { name: "Octave", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});
test("note/chord edits preserve reuse and undo/redo restores the entire gesture", async ({
  page,
}) => {
  const fixture = createSong();
  requireValue(fixture.channels[0]).cells.fill(1, 0, 2);
  await page.goto(`./#${encodeSong(fixture)}`);
  await gridClick(page);
  let song = await saved(page);
  expect(requireValue(requireValue(song.channels[0]).patterns[1]).notes).toHaveLength(1);
  await gridClick(page, 0.1, 0.4);
  song = await saved(page);
  expect(
    requireValue(requireValue(requireValue(song.channels[0]).patterns[1]).notes[0]).pitches,
  ).toHaveLength(2);
  await command(page, "Undo");
  song = await saved(page);
  expect(
    requireValue(requireValue(requireValue(song.channels[0]).patterns[1]).notes[0]).pitches,
  ).toHaveLength(1);
  await command(page, "Redo");
  song = await saved(page);
  expect(
    requireValue(requireValue(requireValue(song.channels[0]).patterns[1]).notes[0]).pitches,
  ).toHaveLength(2);
  await page.getByTestId("cell-0-1").click();
  await expect(page.getByTestId("note")).toHaveCount(2);
});
test("piano roll inserts and deletes earlier notes without interrupting previews", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const fixture = createSong();
  const channel = requireValue(fixture.channels[0]);
  channel.cells[0] = 1;
  const pitch = 48;
  const originals = [createNote(2, 3, pitch), createNote(4, 5, pitch)];
  requireValue(channel.patterns[1]).notes = originals;
  await page.goto(`./#${encodeSong(fixture)}`);

  const notes = page.getByTestId("note");
  const status = page.locator(".status");
  await expect(notes).toHaveCount(2);
  const box = requireValue((await page.getByTestId("note-grid").boundingBox()) ?? undefined);
  const x = (beat: number): number => box.x + (box.width * beat) / fixture.beatsPerBar;
  const rows = channel.octaves * 12 + 1;
  const y = box.y + (box.height * (channel.octave * 12 + rows - 0.5 - pitch)) / rows;
  const savedNotes = async (): Promise<Note[] | undefined> =>
    (await saved(page)).channels[0]?.patterns[1]?.notes;

  await page.mouse.move(x(1.1), y);
  await page.mouse.down();
  await expect(status).toHaveCount(0);
  await expect(notes).toHaveCount(3);
  await page.mouse.up();
  const clicked = requireValue(await savedNotes());
  expect(clicked[0]).toMatchObject({ start: 1, end: 2, pitches: [pitch] });
  expect(clicked.slice(1)).toEqual(originals);

  await page.mouse.move(x(0.1), y);
  await page.mouse.down();
  await page.mouse.move(x(0.6), y, { steps: 5 });
  await expect(status).toHaveCount(0);
  await expect(notes).toHaveCount(4);
  await page.mouse.up();
  const drawn = requireValue(await savedNotes());
  expect(drawn[0]).toMatchObject({ start: 0, end: 0.75, pitches: [pitch] });
  expect(drawn.slice(1)).toEqual(clicked);

  await page.mouse.move(x(1.9), y);
  await page.mouse.down();
  await page.mouse.move(x(0.7), y, { steps: 5 });
  await expect(status).toHaveCount(0);
  await expect(notes).toHaveCount(3);
  await page.mouse.up();
  const deleted = [drawn[0], ...originals];
  expect(await savedNotes()).toEqual(deleted);

  await command(page, "Undo");
  await expect(notes).toHaveCount(4);
  expect(await savedNotes()).toEqual(drawn);
  await command(page, "Redo");
  await expect(notes).toHaveCount(3);
  expect(await savedNotes()).toEqual(deleted);
  await page.reload();
  await expect(notes).toHaveCount(3);
  expect(await savedNotes()).toEqual(deleted);
  await expect(status).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("large chords retain every pitch through editing, undo, redo and reload", async ({ page }) => {
  for (let index = 0; index < 12; index++) {
    await gridClick(page, 0.1, 0.15 + index * 0.06);
  }
  const song = await saved(page);
  const { pitches } = requireValue(
    requireValue(requireValue(song.channels[0]).patterns[1]).notes[0],
  );
  expect(pitches).toHaveLength(12);
  await command(page, "Undo");
  const undone = await saved(page);
  expect(
    requireValue(requireValue(requireValue(undone.channels[0]).patterns[1]).notes[0]).pitches,
  ).toEqual(pitches.slice(0, -1));
  await command(page, "Redo");
  await saved(page);
  await page.reload();
  const reloaded = await saved(page);
  expect(
    requireValue(requireValue(requireValue(reloaded.channels[0]).patterns[1]).notes[0]).pitches,
  ).toEqual(pitches);
  await expect(page.getByTestId("note")).toHaveCount(12);
});
test("moving a chord commits when its pitches snap to the same scale note", async ({ page }) => {
  const song = createSong();
  song.scale = "Custom";
  song.customScale = [0, 1, 7];
  const channel = requireValue(song.channels[0]);
  channel.octave = 3;
  channel.octaves = 2;
  channel.cells[0] = 1;
  requireValue(channel.patterns[1]).notes = [createNote(0, 2, [48, 49])];
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const box = requireValue((await grid.boundingBox()) ?? undefined);
  const x = box.width / song.beatsPerBar;
  const rowHeight = box.height / (channel.octaves * 12 + 1);
  const y = 12.5 * rowHeight;
  await grid.click({ modifiers: ["Shift"], position: { x, y } });
  await expect(page.locator(".time-selection")).toBeVisible();
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x, box.y + y - rowHeight);
  await page.mouse.up();
  await expect(page.getByTestId("note")).toHaveCount(1);
  expect((await saved(page)).channels[0]?.patterns[1]?.notes[0]?.pitches).toEqual([49]);
  await command(page, "Undo");
  await expect(page.getByTestId("note")).toHaveCount(2);
});
test("backward note drawing is a single history step and pointer cancel rolls back", async ({
  page,
}) => {
  const box = await page.getByTestId("note-grid").boundingBox();
  if (!box) {
    throw new Error("grid");
  }
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  const song = await saved(page);
  const note = requireValue(requireValue(requireValue(song.channels[0]).patterns[1]).notes[0]);
  expect(note.end - note.start).toBeGreaterThan(2);
  await command(page, "Undo");
  await expect(page.getByTestId("note")).toHaveCount(0);
  await command(page, "Redo");
  await expect(page.getByTestId("note")).toHaveCount(1);
});
test("zero cells allocate notes, clearing assignment retains stored pattern", async ({ page }) => {
  await page.getByTestId("cell-0-4").click();
  await gridClick(page);
  let song = await saved(page);
  const number = requireValue(requireValue(song.channels[0]).cells[4]);
  expect(number).toBeGreaterThan(0);
  expect(requireValue(requireValue(song.channels[0]).patterns[number]).notes).toHaveLength(1);
  await page.locator("main").focus();
  await page.keyboard.press("0");
  song = await saved(page);
  expect(requireValue(song.channels[0]).cells[4]).toBe(0);
  expect(requireValue(requireValue(song.channels[0]).patterns[number]).notes).toHaveLength(1);
});
test("track grid and piano roll selections replace each other", async ({ page }) => {
  const current = page.getByTestId("cell-0-0");
  const last = page.getByTestId("cell-0-3");
  const rectangle = page.locator(".channel-selection");
  const time = page.locator(".time-selection");
  const selectTime = async (): Promise<void> => {
    await page
      .getByTestId("note-grid")
      .click({ modifiers: ["Shift"], position: { x: 80, y: 100 } });
  };

  await last.click({ modifiers: ["Shift"] });
  await expect(rectangle).toBeVisible();
  await selectTime();
  await expect(time).toBeVisible();
  await expect(rectangle).toHaveCount(0);
  await expect(current).toHaveClass(/current/u);
  await expect(current).toHaveAttribute("aria-pressed", "false");

  await last.click({ modifiers: ["Shift"] });
  await expect(rectangle).toBeVisible();
  await expect(time).toHaveCount(0);
  await selectTime();
  await expect(time).toBeVisible();
  await page.locator("main").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(rectangle).toBeVisible();
  await expect(time).toHaveCount(0);
  await expect(page.getByTestId("cell-0-1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("cell-0-2")).toHaveAttribute("aria-pressed", "false");
});

test("track grid edits clear the selected range and keep its active cell", async ({ page }) => {
  const song = createSong();
  requireValue(song.channels[0]).cells.splice(1, 2, 1, 2);
  await page.goto(`./#${encodeSong(song)}`);
  const source = page.getByTestId("cell-0-1");
  const sourceEnd = page.getByTestId("cell-0-2");
  const destination = page.getByTestId("cell-0-4");
  const destinationEnd = page.getByTestId("cell-0-6");
  const selectedCells = page.locator('.channel-cell[aria-pressed="true"]');

  await source.click();
  await sourceEnd.click({ modifiers: ["Shift"] });
  await expect(selectedCells).toHaveCount(2);
  await command(page, "Copy");
  await expect(selectedCells).toHaveCount(0);
  await expect(source).toHaveClass(/current/u);
  await expect(sourceEnd).toHaveText("2");

  await sourceEnd.click({ modifiers: ["Shift"] });
  await expect(selectedCells).toHaveCount(2);
  await command(page, "Cut");
  await expect(selectedCells).toHaveCount(0);
  await expect(source).toHaveClass(/current/u);
  await expect(source).toHaveText("0");
  await expect(sourceEnd).toHaveText("0");

  await destination.click();
  await destinationEnd.click({ modifiers: ["Shift"] });
  await expect(selectedCells).toHaveCount(3);
  await command(page, "Paste");
  await expect(selectedCells).toHaveCount(0);
  await expect(destination).toHaveClass(/current/u);
  await expect(destinationEnd).toHaveText("1");

  await destinationEnd.click({ modifiers: ["Shift"] });
  await expect(selectedCells).toHaveCount(3);
  await page.keyboard.press("Delete");
  await expect(selectedCells).toHaveCount(0);
  await expect(destination).toHaveClass(/current/u);
  await expect(page.getByRole("spinbutton", { name: "Song length", exact: true })).toHaveValue(
    "13",
  );

  await destinationEnd.click({ modifiers: ["Shift"] });
  await expect(selectedCells).toHaveCount(3);
  await command(page, "Undo");
  await expect(page.getByRole("spinbutton", { name: "Song length", exact: true })).toHaveValue(
    "16",
  );
  await expect(selectedCells).toHaveCount(0);
});

test("channel rectangle and pattern clipboard keep bar count fixed", async ({ page }) => {
  await gridClick(page);
  await command(page, "Copy");
  await page.getByTestId("cell-1-2").click();
  await command(page, "Paste");
  let song = await saved(page);
  expect(
    requireValue(
      requireValue(song.channels[1]).patterns[
        requireValue(requireValue(song.channels[1]).cells[2])
      ],
    ).notes,
  ).toHaveLength(1);
  expect(song.barCount).toBe(16);
  await page.getByTestId("cell-1-3").click();
  await command(page, "Paste");
  song = await saved(page);
  expect(requireValue(song.channels[1]).cells[3]).toBe(1);
});
test("cut clears assignment without deleting bars and persistent clipboard survives reload", async ({
  page,
}) => {
  await gridClick(page);
  await command(page, "Cut");
  await expect(page.getByTestId("cell-0-0")).toHaveText("0");
  await page.reload();
  await page.getByTestId("cell-1-5").click();
  await command(page, "Paste");
  const song = await saved(page);
  expect(song.barCount).toBe(16);
  expect(
    requireValue(
      requireValue(song.channels[1]).patterns[
        requireValue(requireValue(song.channels[1]).cells[5])
      ],
    ).notes,
  ).toHaveLength(1);
});
test("a delayed clipboard read pastes into the selected destination at the time of the command", async ({
  page,
}) => {
  await gridClick(page);
  const clipboard = copyPatterns(await readSong(page), {
    channelStart: 0,
    channelEnd: 0,
    barStart: 0,
    barEnd: 0,
  });
  await page.evaluate(async (encoded) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("slopemp", 1);
      request.addEventListener("success", () => {
        resolve(request.result);
      });
      request.addEventListener("error", () => {
        reject(request.error ?? new Error("Could not open test storage."));
      });
    });
    const transaction = database.transaction("state", "readwrite");
    const store = transaction.objectStore("state");
    let waiting = true;
    globalThis.addEventListener(
      "release-clipboard-read",
      () => {
        waiting = false;
      },
      { once: true },
    );
    transaction.addEventListener("complete", () => {
      database.close();
    });
    // A new request in each success handler keeps the write transaction open.
    // The editor's read waits for this transaction to commit.
    const keepOpen = (): void => {
      if (waiting) {
        store.get("clipboard.pattern").addEventListener("success", keepOpen, { once: true });
      }
    };
    store.put(encoded, "clipboard.pattern").addEventListener("success", keepOpen);
  }, serializePatternClipboard(clipboard));

  const originalTarget = page.getByTestId("cell-1-2");
  const originalEnd = page.getByTestId("cell-1-3");
  const nextTarget = page.getByTestId("cell-1-4");
  const nextEnd = page.getByTestId("cell-1-5");
  const rectangle = page.locator(".channel-selection");
  try {
    await originalTarget.click();
    await originalEnd.click({ modifiers: ["Shift"] });
    await expect(rectangle).toBeVisible();
    await command(page, "Paste");
    await expect(rectangle).toHaveCount(0);
    await nextTarget.click();
    await nextEnd.click({ modifiers: ["Shift"] });
    await expect(originalTarget).toHaveText("0");
  } finally {
    await page.evaluate(() => {
      globalThis.dispatchEvent(new Event("release-clipboard-read"));
    });
  }
  await expect(originalTarget).toHaveText("1");
  await expect(originalEnd).toHaveText("1");
  await expect(nextTarget).toHaveText("0");
  await expect(nextEnd).toHaveAttribute("aria-pressed", "true");
});
test("track editor paste keeps pattern numbers within the same channel", async ({ page }) => {
  const song = createSong();
  const track = requireValue(song.channels[0]);
  track.cells.splice(0, 6, 2, 1, 3, 4, 3, 0);
  await page.goto(`./#${encodeSong(song)}`);
  await page.reload();

  await expect(page.getByTestId("cell-0-0")).toHaveText("2");
  await gridClick(page);
  await command(page, "Copy");
  await page.getByTestId("cell-0-4").click();
  await command(page, "Paste");
  await expect(page.getByTestId("cell-0-4")).toHaveText("2");

  await page.getByTestId("cell-0-0").click();
  await page.getByTestId("cell-0-1").click({ modifiers: ["Shift"] });
  await command(page, "Copy");
  await page.getByTestId("cell-0-2").click();
  await command(page, "Paste");
  await expect(page.getByTestId("cell-0-2")).toHaveText("2");
  await expect(page.getByTestId("cell-0-3")).toHaveText("1");
  expect(requireValue(requireValue((await saved(page)).channels[0]).patterns[3]).notes).toEqual([]);
});
test("Shift+B opens the beats-per-bar modes and applies one undoable edit", async ({ page }) => {
  await page.keyboard.press("Shift+B");
  const dialog = page.getByRole("dialog", { name: "Change Beats per Bar" });
  const beats = dialog.getByRole("spinbutton", { name: "Beats per bar" });
  await expect(beats).toBeFocused();
  await expect(dialog.getByRole("combobox", { name: "Mode" })).toHaveValue("cut");
  await beats.fill("4");
  await dialog.getByRole("combobox", { name: "Mode" }).selectOption("stretch");
  await beats.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("spinbutton", { name: "Tempo", exact: true })).toHaveValue("75");

  await command(page, "Undo");
  await command(page, "Change Beats per Bar");
  await beats.fill("4");
  await dialog.getByRole("combobox", { name: "Mode" }).selectOption("overflow");
  await dialog.getByRole("button", { name: "Okay" }).click();
  await expect(page.getByRole("spinbutton", { name: "Song length", exact: true })).toHaveValue(
    "32",
  );
  await expect(page.getByRole("spinbutton", { name: "Tempo", exact: true })).toHaveValue("150");
});

test("structure edits clamp meter, repair references, and undo shrinking preserves notes", async ({
  page,
}) => {
  await gridClick(page, 0.8, 0.5);
  await page.getByRole("spinbutton", { name: "Beats per bar", exact: true }).fill("2");
  await page.getByRole("spinbutton", { name: "Beats per bar", exact: true }).press("Enter");
  let song = await saved(page);
  expect(song.beatsPerBar).toBe(2);
  expect(requireValue(requireValue(song.channels[0]).patterns[1]).notes).toHaveLength(0);
  await command(page, "Undo");
  song = await saved(page);
  expect(song.beatsPerBar).toBe(8);
  expect(requireValue(requireValue(song.channels[0]).patterns[1]).notes).toHaveLength(1);
  await page.getByRole("spinbutton", { name: "Song length", exact: true }).fill("2");
  await page.getByRole("spinbutton", { name: "Song length", exact: true }).press("Enter");
  song = await saved(page);
  expect(song.loopEnd).toBeLessThanOrEqual(2);
  expect(song.channels.every((t) => t.cells.length === 2)).toBe(true);
});
test("custom scale cancel preserves contents and confirmed mask persists", async ({ page }) => {
  await page.getByRole("combobox", { name: "Scale", exact: true }).selectOption("Custom");
  await expect(page.getByRole("dialog", { name: "Edit Custom Scale" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Scale", exact: true })).toHaveValue("Free");
  await page.getByRole("combobox", { name: "Scale", exact: true }).selectOption("Custom");
  await page.getByRole("dialog").getByRole("checkbox", { name: "C♯", exact: true }).uncheck();
  await page.getByRole("button", { name: "Okay", exact: true }).click();
  const song = await saved(page);
  expect(song.scale).toBe("Custom");
  expect(song.customScale).not.toContain(1);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Scale", exact: true })).toHaveValue("Custom");
});
test("key changes preserve sounding notes; scale and rhythm do not rewrite them", async ({
  page,
}) => {
  await gridClick(page);
  const before = await saved(page);
  const pitch = requireValue(
    requireValue(requireValue(requireValue(before.channels[0]).patterns[1]).notes[0]).pitches[0],
  );
  await page.getByRole("combobox", { name: "Key", exact: true }).selectOption("5");
  await page.getByRole("combobox", { name: "Scale", exact: true }).selectOption("Minor");
  await page.getByRole("combobox", { name: "Rhythm", exact: true }).selectOption("3");
  const after = await saved(page);
  expect(
    requireValue(
      requireValue(requireValue(requireValue(after.channels[0]).patterns[1]).notes[0]).pitches[0],
    ) + after.key,
  ).toBe(pitch);
});
test("preferences apply immediately, persist separately from song, and do not clear redo", async ({
  page,
}) => {
  await gridClick(page);
  await command(page, "Undo");
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Preferences" });
  await dialog.getByRole("spinbutton", { name: "Volume", exact: true }).fill("35");
  await dialog.getByRole("spinbutton", { name: "Volume", exact: true }).press("Enter");
  await expect(dialog.getByRole("slider", { name: "Volume slider", exact: true })).toHaveValue(
    "35",
  );
  await dialog.getByRole("slider", { name: "Volume slider", exact: true }).fill("0");
  await expect(dialog.getByRole("spinbutton", { name: "Volume", exact: true })).toHaveValue("0");
  await dialog.getByRole("switch", { name: "Automatically View Current Bar" }).uncheck();
  await page.keyboard.press("Escape");
  await command(page, "Redo");
  await expect(page.getByTestId("note")).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await expect(dialog.getByRole("slider", { name: "Volume slider", exact: true })).toHaveValue("0");
  await expect(
    dialog.getByRole("switch", { name: "Automatically View Current Bar" }),
  ).not.toBeChecked();
});
test("playback moves playheads and preferences/help leave it running", async ({ page }) => {
  await gridClick(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".channel-playhead")).toBeVisible();
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Help" })).toBeVisible();
  await expect(page.locator(".channel-playhead")).toBeVisible();
});
test("auto-follow starts at the viewed bar and pause returns to the viewed bar", async ({
  page,
}) => {
  await page.getByTestId("cell-1-6").click();
  await expect(page.locator(".speaker span")).toHaveText("7:1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".playhead")).toHaveCount(1);
  await expect(page.locator(".channel-cell.current")).toHaveAttribute("data-testid", "cell-1-6");
  await page.getByTestId("cell-1-9").click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.locator(".speaker span")).toHaveText("10:1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".speaker span")).toHaveText(/^10:/u);
});
test("auto-follow permits browsing until a bar boundary and scrolls the playing bar into view", async ({
  page,
}) => {
  await page.getByRole("spinbutton", { name: "Song length", exact: true }).fill("64");
  await page.getByRole("spinbutton", { name: "Song length", exact: true }).press("Enter");
  await page.getByRole("spinbutton", { name: "Tempo", exact: true }).fill("120");
  await page.getByRole("spinbutton", { name: "Tempo", exact: true }).press("Enter");
  await page.getByRole("spinbutton", { name: "Beats per bar", exact: true }).fill("4");
  await page.getByRole("spinbutton", { name: "Beats per bar", exact: true }).press("Enter");
  const song = await saved(page);
  song.loopEnd = song.barCount;
  await page.goto(`./#${encodeSong(song)}`);
  await page.getByTestId("cell-1-32").click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // Selecting another bar must not seek or immediately snap back to playback.
  await page.getByTestId("cell-1-34").click();
  await page.waitForTimeout(250);
  await expect(page.locator(".channel-cell.current")).toHaveAttribute("data-testid", "cell-1-34");
  await expect(page.locator(".playhead")).toHaveCount(0);
  const arrangement = page.getByRole("region", { name: "Channel arrangement", exact: true });
  await arrangement.evaluate((element) => {
    element.scrollLeft = 0;
  });
  await expect(page.locator(".channel-cell.current")).toHaveAttribute("data-testid", "cell-1-33");
  await expect(page.locator(".playhead")).toHaveCount(1);
  expect(
    await arrangement.evaluate((element) => {
      const cell = element.querySelector(".channel-cell.current");
      if (!cell) {
        return false;
      }
      const viewport = element.getBoundingClientRect();
      const bounds = cell.getBoundingClientRect();
      return bounds.left >= viewport.left && bounds.right <= viewport.left + element.clientWidth;
    }),
  ).toBe(true);
});
test("disabling auto-follow keeps selection and playback independent", async ({ page }) => {
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page.getByRole("switch", { name: "Automatically View Current Bar" }).uncheck();
  await page.keyboard.press("Escape");
  await page.getByTestId("cell-1-6").click();
  await expect(page.locator(".speaker span")).toHaveText("1:1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator(".channel-playhead")).toBeVisible();
  await expect(page.locator(".channel-cell.current")).toHaveAttribute("data-testid", "cell-1-6");
  await expect(page.locator(".playhead")).toHaveCount(0);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.locator(".speaker span")).toHaveText("1:1");
});
test("recording locks the entire editor, captures physical keys, and commits one undo step", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page
    .getByRole("switch", { name: "Count-in one bar of metronome before recording" })
    .uncheck();
  await page.getByRole("switch", { name: "Hear metronome while recording" }).uncheck();
  await page.getByRole("button", { name: "Key Bindings", exact: true }).click();
  await page.getByRole("switch", { name: "Unbound keys play notes", exact: true }).check();
  await page.keyboard.press("Escape");
  await page.locator("main").focus();
  await page.keyboard.press("Control+p");
  await expect(page.getByRole("button", { name: "Stop Recording", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Preferences", exact: true })).toBeDisabled();
  await expect(page.getByRole("spinbutton", { name: "Tempo", exact: true })).toBeDisabled();
  await page.keyboard.down("KeyF");
  await page.waitForTimeout(200);
  await page.keyboard.up("KeyF");
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Preferences", exact: true })).toBeEnabled();
  const song = await saved(page);
  expect(
    requireValue(
      requireValue(song.channels[0]).patterns[
        requireValue(requireValue(song.channels[0]).cells[0])
      ],
    ).notes.length,
  ).toBeGreaterThan(0);
  await command(page, "Undo");
  await expect(page.getByTestId("note")).toHaveCount(0);
});
test("Binary song export uses finite loop choices, downloads and can be imported undoably", async ({
  page,
}) => {
  await gridClick(page);
  await command(page, "Export Song");
  await page.getByRole("combobox", { name: "File Type", exact: true }).selectOption("slopemp");
  await page.getByRole("spinbutton", { name: "Loop Count", exact: true }).fill("2");
  await page.getByRole("spinbutton", { name: "Loop Count", exact: true }).press("Enter");
  await page.evaluate(() => Reflect.set(globalThis, "showSaveFilePicker", undefined));
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toBe("Song.slopemp");
  const path = await file.path();
  if (!path) {
    throw new Error("No download");
  }
  await command(page, "New Blank Song");
  await expect(page.getByTestId("note")).toHaveCount(0);
  const choosing = page.waitForEvent("filechooser");
  await command(page, "Import Song");
  const chooser = await choosing;
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await chooser.setFiles(path);
  const song = await saved(page);
  expect(song.barCount).toBe(20);
  await expect(page.getByTestId("note")).toHaveCount(1);
  await command(page, "Undo");
  await expect(page.getByTestId("note")).toHaveCount(0);
});
test("corrupt imports report failure and preserve song contents", async ({ page }) => {
  await gridClick(page);
  await saved(page);
  const choosing = page.waitForEvent("filechooser");
  await command(page, "Import Song");
  const chooser = await choosing;
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await chooser.setFiles({
    name: "bad.slopemp",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("{broken"),
  });
  await expect(page.getByRole("status")).toContainText("Import failed");
  await expect(page.getByTestId("note")).toHaveCount(1);
});
test("an invalid asset URL reports a load error and closing discards the draft", async ({
  page,
}) => {
  const baseline = (await saved(page)).resources.length;
  await command(page, "Add Assets");
  const dialog = page.getByRole("dialog", { name: "Add Assets", exact: true });
  await dialog.getByRole("button", { name: "Add Asset", exact: true }).click();
  const url = dialog.getByRole("textbox", { name: `Asset ${baseline + 1} URL`, exact: true });
  await url.fill("not-a-url");
  await url.blur();
  await expect(dialog.getByRole("alert")).toContainText("http");
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect((await saved(page)).resources).toHaveLength(baseline);
});
test("changing an asset URL releases its pending load and allows a replacement", async ({
  page,
}) => {
  const original = new URL("./pending-sample.wav", page.url()).href;
  const release = Promise.withResolvers<undefined>();
  await page.route(original, async (route) => {
    await release.promise;
    await route.fulfill({ status: 404 });
  });
  await command(page, "Add Assets");
  const dialog = page.getByRole("dialog", { name: "Add Assets", exact: true });
  await dialog.getByRole("button", { name: "Add Asset", exact: true }).click();
  const asset = dialog.locator(".resource-entry").last();
  const url = asset.getByRole("textbox", { name: /Asset \d+ URL$/u });
  const okay = dialog.getByRole("button", { name: "Okay", exact: true });
  try {
    await expect(okay).toBeEnabled();
    await url.fill(original);
    await url.blur();
    await expect(asset.getByText("Loading", { exact: true })).toBeVisible();
    await okay.click();
    await expect(okay).toBeDisabled();

    const replacement = new URL("./test-assets/flute-C4.wav", page.url()).href;
    await page.route(replacement, async (route) => {
      await route.fulfill({ path: new URL("../assets/flute-C4.wav", import.meta.url).pathname });
    });
    await url.fill(replacement);
    await expect(okay).toBeEnabled();
    await url.blur();
    await expect(asset.getByText("Ready", { exact: true })).toBeVisible();
    await expect(okay).toBeEnabled();
    await okay.click();
    const entry = requireValue((await saved(page)).resources.at(-1));
    expect(entry.url).toBe(replacement);
    expect(entry).not.toHaveProperty("name");
    expect(entry).not.toHaveProperty("type");
  } finally {
    release.resolve(undefined);
  }
});
test("mute is temporary and is absent from shared song content", async ({ page }) => {
  await page.getByRole("button", { name: "Mute Track 1", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute Track 1", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "Mute Track 1", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
test("URL sharing restores editable notes with local preferences independent", async ({
  page,
  context,
}) => {
  await gridClick(page);
  await saved(page);
  const url = page.url();
  const other = await context.newPage();
  await other.goto(url);
  await expect(other.getByTestId("note")).toHaveCount(1);
  await expect(other.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await other.close();
});
test("mobile layout scrolls to settings, preserves grid and has no horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("note-grid")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Channel arrangement", exact: true }),
  ).toBeVisible();
  await page.getByRole("spinbutton", { name: "Song length", exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("spinbutton", { name: "Song length", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const { layout, width, height } of [
  { layout: "long", width: 1280, height: 600 },
  { layout: "tall", width: 1280, height: 600 },
  { layout: "long", width: 390, height: 700 },
] as const) {
  test(`loop bar stays at the bottom of the ${layout} arrangement at ${width}px`, async ({
    page,
  }) => {
    const song = createSong();
    setSongLength(song, 48);
    setChannelCount(song, "track", 24);
    await page.setViewportSize({ width, height });
    await writeStoredState(page, { preferences: { layout } });
    await page.goto(`./#${encodeSong(song)}`);
    await page.reload();
    await expect(page.locator(".editor")).toHaveClass(new RegExp(`layout-${layout}`, "u"));

    const arrangement = page.getByRole("region", { name: "Channel arrangement", exact: true });
    const loopBar = page.getByRole("slider", { name: "Loop region", exact: true });
    const bottomGap = async (): Promise<number> =>
      await arrangement.evaluate((element) => {
        const footer = element.querySelector(".loop-strip");
        if (!footer) {
          throw new Error("Missing loop strip.");
        }
        return (
          footer.getBoundingClientRect().bottom -
          (element.getBoundingClientRect().top + element.clientTop + element.clientHeight)
        );
      });

    await arrangement.scrollIntoViewIfNeeded();
    await expect.poll(bottomGap).toBeCloseTo(0, 0);

    await page.getByTestId("cell-0-0").click();
    await page.keyboard.press("ArrowUp");
    const lastRowCell = page.getByTestId("cell-23-0");
    await expect(lastRowCell).toHaveClass(/\bcurrent\b/u);
    const rowBounds = requireValue((await lastRowCell.boundingBox()) ?? undefined);
    const loopBounds = requireValue((await loopBar.boundingBox()) ?? undefined);
    expect(rowBounds.y + rowBounds.height).toBeLessThanOrEqual(loopBounds.y + 0.5);

    await arrangement.evaluate((element) => {
      element.scrollTop = 0;
      element.scrollLeft = element.scrollWidth;
    });
    await page.getByTestId("cell-0-47").hover();
    await page.mouse.wheel(0, 2000);
    await expect
      .poll(
        async () =>
          await arrangement.evaluate(
            (element) => element.scrollHeight - element.clientHeight - element.scrollTop,
          ),
      )
      .toBeCloseTo(0, 0);
    await expect.poll(bottomGap).toBeCloseTo(0, 0);
    const lastCell = page.getByTestId("cell-23-47");
    await expect(lastCell).toBeInViewport({ ratio: 1 });
    await lastCell.click();
    await expect(lastCell).toHaveClass(/\bcurrent\b/u);
  });
}

test("cancelling a live note gesture restores contents and does not add undo history", async ({
  page,
}) => {
  const grid = page.getByTestId("note-grid");
  const box = await grid.boundingBox();
  if (box === null) {
    throw new Error("Missing grid.");
  }
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 4 });
  await expect(page.getByTestId("note")).toHaveCount(1);
  await grid.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse" });
  await page.mouse.up();
  await expect(page.getByTestId("note")).toHaveCount(0);
  await expect(
    page.getByRole("combobox", { name: "Edit menu" }).locator('option[value="Undo"]'),
  ).toBeDisabled();
});

test("current arrangement cell increments and decrements without changing another row", async ({
  page,
}) => {
  const cell = page.getByTestId("cell-0-0");
  const box = await cell.boundingBox();
  if (box === null) {
    throw new Error("Missing current cell.");
  }
  await cell.click({ position: { x: box.width / 2, y: 3 } });
  await expect(cell).toHaveText("1");
  await cell.click({ position: { x: box.width / 2, y: box.height - 3 } });
  await expect(cell).toHaveText("0");
  await expect(page.getByTestId("cell-1-0")).toHaveText("0");
});

test("loop boundaries swap when crossed and an outside click moves the full loop", async ({
  page,
}) => {
  const strip = page.getByRole("slider", { name: "Loop region", exact: true });
  const bounds = await strip.boundingBox();
  if (bounds === null) {
    throw new Error("Missing loop strip.");
  }
  await page.mouse.move(bounds.x + 32, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 6 * 32, bounds.y + bounds.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const song = await readSong(page);
      return [song.loopStart, song.loopEnd];
    })
    .toEqual([4, 5]);
  await command(page, "Undo");
  await expect
    .poll(async () => {
      const song = await readSong(page);
      return [song.loopStart, song.loopEnd];
    })
    .toEqual([0, 4]);
  await strip.click({ position: { x: 12 * 32, y: bounds.height / 2 } });
  await expect
    .poll(async () => {
      const song = await readSong(page);
      return [song.loopStart, song.loopEnd];
    })
    .toEqual([10, 14]);
});

test("control press and release feedback follows pointer and keyboard activation", async ({
  page,
}) => {
  const mute = page.getByRole("button", { name: "Mute Track 1", exact: true });
  await mute.hover();
  await expect(mute).toHaveCSS("background-color", "rgb(45, 61, 82)");
  await page.mouse.down();
  await expect(mute).toHaveCSS("background-color", "rgb(19, 27, 38)");
  await page.mouse.up();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(mute).toHaveCSS("background-color", "rgb(106, 46, 49)");
  await mute.focus();
  await page.keyboard.down("Space");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(mute).not.toHaveClass(/pressed/u);
  await page.keyboard.up("Space");
});

test("losing window focus clears pressed button feedback", async ({ page }) => {
  const play = page.getByRole("button", { name: "Play", exact: true });
  await play.hover();
  await page.mouse.down();
  await expect(play).toHaveClass(/\bpressed\b/u);
  await page.evaluate(() => {
    globalThis.dispatchEvent(new FocusEvent("blur"));
  });
  await expect(play).not.toHaveClass(/\bpressed\b/u);
  await page.mouse.move(0, 0);
  await page.mouse.up();
});

test("transport buttons keep their actions while Ctrl is held", async ({ page }) => {
  const play = page.getByRole("button", { name: "Play", exact: true });
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  const record = page.getByRole("button", { name: "Record", exact: true });
  const stop = page.getByRole("button", { name: "Stop Recording", exact: true });

  await expect(play).toBeVisible();
  await page.keyboard.down("Control");
  await expect(play).toBeVisible();
  await expect(record).toBeVisible();
  await play.click();
  await pause.click();
  await record.click();
  await stop.click();
  await expect(play).toBeVisible();
  await page.keyboard.up("Control");
});

test("transport keeps bar buttons fixed through playback and recording", async ({ page }) => {
  await writeStoredState(page, { preferences: { countIn: false } });
  await page.reload();
  const previous = page.getByRole("button", { name: "Previous bar", exact: true });
  const next = page.getByRole("button", { name: "Next bar", exact: true });
  const initial = [await previous.boundingBox(), await next.boundingBox()];
  const expectFixed = async (): Promise<void> => {
    expect([await previous.boundingBox(), await next.boundingBox()]).toEqual(initial);
  };
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeVisible();
  const playBox = await page.getByRole("button", { name: "Play", exact: true }).boundingBox();
  const recordBox = await page.getByRole("button", { name: "Record", exact: true }).boundingBox();
  expect(playBox?.width).toBe(recordBox?.width);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeHidden();
  await expectFixed();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expectFixed();
  await page.getByRole("button", { name: "Record", exact: true }).click();
  const stop = page.getByRole("button", { name: "Stop Recording", exact: true });
  await expect(stop).toBeFocused();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeHidden();
  await expectFixed();
  await stop.click();
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeVisible();
  await expectFixed();
});

test("dragging a note past the left edge ties it, with undo and persistence", async ({ page }) => {
  await gridClick(page, 0.02, 0.5);
  await expect(page.getByTestId("tie-over")).toHaveCount(0);
  const grid = requireValue((await page.getByTestId("note-grid").boundingBox()) ?? undefined);
  await page.mouse.move(grid.x + grid.width * 0.015, grid.y + grid.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(grid.x - 30, grid.y + grid.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("tie-over")).toHaveCount(1);
  let song = await saved(page);
  expect(song.channels[0]?.patterns[1]?.notes[0]?.continues).toBe(true);
  await command(page, "Undo");
  await expect(page.getByTestId("tie-over")).toHaveCount(0);
  await command(page, "Redo");
  await expect(page.getByTestId("tie-over")).toHaveCount(1);
  song = await saved(page);
  await page.reload();
  await expect(page.getByTestId("tie-over")).toHaveCount(1);
  expect((await saved(page)).channels[0]?.patterns[1]?.notes[0]?.continues).toBe(
    song.channels[0]?.patterns[1]?.notes[0]?.continues,
  );
});

test("drawing backwards beyond the bar creates a tied note", async ({ page }) => {
  const grid = requireValue((await page.getByTestId("note-grid").boundingBox()) ?? undefined);
  await page.mouse.move(grid.x + grid.width * 0.15, grid.y + grid.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(grid.x - 30, grid.y + grid.height * 0.5, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("tie-over")).toHaveCount(1);
  expect((await saved(page)).channels[0]?.patterns[1]?.notes[0]?.continues).toBe(true);
});

test("a tied note must cross past zero again after dragging right", async ({ page }) => {
  await gridClick(page, 0.02, 0.5);
  const grid = requireValue((await page.getByTestId("note-grid").boundingBox()) ?? undefined);
  const song = await saved(page);
  const step = grid.width / song.beatsPerBar / song.rhythm;
  const startX = grid.x + 2;
  const y = grid.y + grid.height * 0.5;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX - step * 2, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("tie-over")).toHaveCount(1);

  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX + step, y, { steps: 5 });
  await expect(page.getByTestId("tie-over")).toHaveCount(0);
  await page.mouse.move(startX, y, { steps: 5 });
  await expect(page.getByTestId("tie-over")).toHaveCount(0);
  await page.mouse.move(startX - step, y, { steps: 5 });
  await expect(page.getByTestId("tie-over")).toHaveCount(1);
  await page.mouse.up();
  expect((await saved(page)).channels[0]?.patterns[1]?.notes[0]?.continues).toBe(true);
});

test("bending ramps, holds, extends, and commits one undo step", async ({ page }) => {
  await gridClick(page);
  const before = await saved(page);
  const original = requireValue(
    requireValue(requireValue(before.channels[0]).patterns[1]).notes[0],
  );
  const box = requireValue((await page.getByTestId("note-grid").boundingBox()) ?? undefined);
  const x = box.x + box.width * 0.1;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Lock the vertical gesture before extending it horizontally.
  await page.mouse.move(x + 1, y - 40, { steps: 5 });
  await page.mouse.move(x + box.width * 0.2, y - 65, { steps: 12 });
  await page.mouse.up();
  const after = await saved(page);
  const bent = requireValue(requireValue(requireValue(after.channels[0]).patterns[1]).notes[0]);
  expect(bent.end).toBeGreaterThan(original.end);
  expect(bent.pins.some((pin) => pin.interval > 0)).toBe(true);
  expect(bent.pins[0]?.interval).toBe(0);
  expect(new Set(bent.pins.map((pin) => pin.time)).size).toBe(bent.pins.length);
  await command(page, "Undo");
  expect(requireValue(requireValue((await saved(page)).channels[0]).patterns[1]).notes).toEqual([
    original,
  ]);
  await command(page, "Redo");
  expect(requireValue(requireValue((await saved(page)).channels[0]).patterns[1]).notes).toEqual([
    bent,
  ]);
});

test("import pauses playback while choosing a file and resumes when cancelled", async ({
  page,
}) => {
  const play = page.getByRole("button", { name: "Play", exact: true });
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await play.click();
  await expect(pause).toBeVisible();
  // Firefox may cancel as soon as Playwright intercepts the picker.
  await page.getByLabel("Song file").evaluate((input) => {
    input.addEventListener(
      "cancel",
      (event) => {
        if (event.isTrusted) {
          event.stopImmediatePropagation();
        }
      },
      { capture: true },
    );
  });
  const choosing = page.waitForEvent("filechooser");
  await command(page, "Import Song");
  const chooser = await choosing;
  await expect(play).toBeVisible();
  await chooser.element().dispatchEvent("cancel");
  await expect(pause).toBeVisible();
});
