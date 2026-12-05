import { expect, test } from "@playwright/test";

import { createNote, createSong, required } from "../../src/model";
import { encodeSong } from "../../src/storage";

test("the cursor matches chord placement on a bend and copied expression", async ({ page }) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  const note = createNote(0, 2, 48);
  note.pins = [
    { time: 0, interval: 0, volume: 3 },
    { time: 2, interval: 4, volume: 1 },
  ];
  required(channel.patterns[1]).notes = [note];
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const box = await grid.boundingBox();
  if (!box) {
    throw new Error("Missing note grid");
  }
  await page.mouse.move(box.x + box.width / song.beatsPerBar, box.y + box.height * 0.25);
  const hover = page.locator(".note-hover");
  const chordPreview = await hover.getAttribute("d");
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId("note")).toHaveCount(2);
  await expect(page.getByTestId("note").last()).toHaveAttribute(
    "d",
    required(chordPreview ?? undefined),
  );

  await page.mouse.move(box.x + (box.width * 3.25) / song.beatsPerBar, box.y + box.height * 0.5);
  const insertionPreview = await hover.getAttribute("d");
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId("note")).toHaveCount(3);
  await expect(page.getByTestId("note").last()).toHaveAttribute(
    "d",
    required(insertionPreview ?? undefined),
  );
});

test("a right drag erases crossed pitches and commits one undo step", async ({ page }) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  const chord = createNote(1, 2, 48);
  chord.pitches.push(52);
  required(channel.patterns[1]).notes = [chord, createNote(3, 4, 48), createNote(5, 6, 48)];
  await page.goto(`./#${encodeSong(song)}`);

  const grid = page.getByTestId("note-grid");
  const notes = grid.getByTestId("note");
  await expect(notes).toHaveCount(4);
  const box = required((await grid.boundingBox()) ?? undefined);
  const firstPitch = required((await notes.first().boundingBox()) ?? undefined);
  const y = firstPitch.y + firstPitch.height / 2;
  const x = (beat: number): number => box.x + (beat / song.beatsPerBar) * box.width;
  const survivingPitch = (await notes.nth(1).getAttribute("d")) ?? "";

  await page.mouse.move(x(0.5), y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x(2.5), y);
  await expect(notes).toHaveCount(3);
  await page.mouse.move(x(6.5), y);
  await expect(notes).toHaveCount(1);
  await expect(notes.first()).toHaveAttribute("d", survivingPitch);
  await page.mouse.up({ button: "right" });

  const edit = page.getByRole("combobox", { name: "Edit menu", exact: true });
  await edit.selectOption("Undo");
  await expect(notes).toHaveCount(4);
  await edit.selectOption("Redo");
  await expect(notes).toHaveCount(1);
});
