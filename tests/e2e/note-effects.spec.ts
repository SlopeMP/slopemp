import { expect, test } from "@playwright/test";

import { createNote, createSong, required } from "../../src/model";
import { closedNotePath } from "../../src/note-effects";
import { encodeSong } from "../../src/storage";

test("placing and clicking a ribbon produces one effect per edit", async ({ page }) => {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto("./");
  const grid = page.getByTestId("note-grid");
  const box = required((await grid.boundingBox()) ?? undefined);
  await grid.hover({ position: { x: box.width * 0.1, y: box.height / 2 } });
  await page.mouse.down();
  const place = grid.getByTestId("note-effect-place");
  await expect(place).toHaveCount(1);
  const note = grid.getByTestId("note");
  const path = required((await note.getAttribute("d")) ?? undefined);
  const expansion = place.locator("path.note-effect-expand");
  await expect(place.locator("> *")).toHaveCount(1);
  await expect(place.locator("circle")).toHaveCount(0);
  await expect(expansion).toHaveAttribute("d", closedNotePath(path));
  await expect(expansion).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(expansion).toHaveCSS("stroke", "rgb(255, 255, 255)");
  await expect(expansion).toHaveCSS("stroke-linejoin", "miter");
  await expect(expansion).toHaveCSS("animation-name", "note-effect-expand");
  await page.mouse.up();
  await page.clock.runFor(260);
  await expect(place).toHaveCount(0);
  const ribbon = required((await note.boundingBox()) ?? undefined);
  await page.mouse.click(ribbon.x + ribbon.width / 2, ribbon.y + ribbon.height / 2);
  const remove = grid.getByTestId("note-effect-remove");
  await expect(remove.locator("path")).toHaveAttribute("d", path);
  await expect(note).toHaveCount(0);
  await page.clock.runFor(220);
  await expect(remove).toHaveCount(0);
});

test("transposing notes and changing key skip edit effects", async ({ page }) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  required(channel.patterns[1]).notes = [createNote(1, 3, 48)];
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const note = grid.getByTestId("note");
  const original = required((await note.getAttribute("d")) ?? undefined);
  const effects = grid.getByTestId("note-effects-transient").locator("> *");
  for (const [up, down] of [
    ["Equal", "Minus"],
    ["Shift+Equal", "Shift+Minus"],
  ] as const) {
    await page.keyboard.press(up);
    await expect(note).not.toHaveAttribute("d", original);
    await expect(effects).toHaveCount(0);
    await page.keyboard.press(down);
    await expect(note).toHaveAttribute("d", original);
    await expect(effects).toHaveCount(0);
  }
  await page.getByRole("combobox", { name: "Key", exact: true }).selectOption("5");
  await expect(note).not.toHaveAttribute("d", original);
  await expect(effects).toHaveCount(0);
});

test("removing a bent ribbon thins both ends around their original pitches", async ({ page }) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  const note = createNote(1, 3, 48);
  required(note.pins[1]).interval = 4;
  required(channel.patterns[1]).notes = [note];
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const original = grid.getByTestId("note");
  const box = required((await original.boundingBox()) ?? undefined);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const removal = grid.getByTestId("note-effect-remove");
  const ribbon = removal.locator("path");
  await expect(removal.locator("> *")).toHaveCount(1);
  const readEnds = async (): Promise<number[]> => {
    const path = required((await ribbon.getAttribute("d")) ?? undefined);
    const points = path.match(/-?[\d.]+/gu)?.map(Number) ?? [];
    // The first two points straddle the head, and the next two straddle the tail.
    return [1, 3, 7, 9].map((index) => required(points[index]));
  };
  const [headBottom, headTop, tailTop, tailBottom] = await readEnds();
  await page.clock.runFor(160);
  const [thinHeadBottom, thinHeadTop, thinTailTop, thinTailBottom] = await readEnds();
  expect(thinHeadBottom).toBeLessThan(required(headBottom));
  expect(thinHeadTop).toBeGreaterThan(required(headTop));
  expect(thinTailBottom).toBeLessThan(required(tailBottom));
  expect(thinTailTop).toBeGreaterThan(required(tailTop));
  expect(required(thinHeadBottom) + required(thinHeadTop)).toBeCloseTo(
    required(headBottom) + required(headTop),
  );
  expect(required(thinTailBottom) + required(thinTailTop)).toBeCloseTo(
    required(tailBottom) + required(tailTop),
  );
  await expect(ribbon).toHaveCSS("transform", "none");
});

test("right-drag produces removal silhouettes before the gesture commits", async ({ page }) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  required(channel.patterns[1]).notes = [createNote(1, 2, 48), createNote(3, 4, 48)];
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const notes = grid.getByTestId("note");
  const box = required((await grid.boundingBox()) ?? undefined);
  const ribbon = required((await notes.first().boundingBox()) ?? undefined);
  const y = ribbon.y + ribbon.height / 2;
  await page.mouse.move(box.x + 8, y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(box.x + (box.width / song.beatsPerBar) * 4.25, y);
  await expect(grid.getByTestId("note-effect-remove")).toHaveCount(2);
  await expect(notes).toHaveCount(0);
  await page.mouse.up({ button: "right" });
  await expect(grid.getByTestId("note-effect-remove")).toHaveCount(0);
});

test("reduced-motion playback fades a full silhouette over the note and clears on pause", async ({
  page,
}) => {
  const song = createSong();
  const channel = required(song.channels[0]);
  channel.cells[0] = 1;
  channel.cells[1] = 1;
  const note = createNote(0, song.beatsPerBar, 48);
  for (const pin of note.pins) {
    pin.volume = 1;
  }
  required(channel.patterns[1]).notes = [note];
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const transient = grid.getByTestId("note-effects-transient");
  await transient.evaluate((layer) => {
    let hits = 0;
    if (layer instanceof SVGElement) {
      layer.dataset["playHits"] = "0";
    }
    new MutationObserver((records) => {
      for (const record of records) {
        for (const added of record.addedNodes) {
          if (added instanceof SVGElement && added.dataset["testid"] === "note-effect-play-hit") {
            hits++;
            if (layer instanceof SVGElement) {
              layer.dataset["playHits"] = String(hits);
              layer.dataset["hitChildren"] = Array.from(
                added.children,
                (child) => child.localName,
              ).join(" ");
              const path = added.querySelector("path.note-effect-expand");
              if (path) {
                const style = getComputedStyle(path);
                layer.dataset["hitStyle"] = [
                  style.fill,
                  style.stroke,
                  style.strokeLinejoin,
                  style.animationName,
                ].join(" / ");
                layer.dataset["hitPath"] = path.getAttribute("d") ?? "";
              }
            }
          }
        }
      }
    }).observe(layer, { childList: true });
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(async () => Number((await transient.getAttribute("data-play-hits")) ?? "0"))
    .toBeGreaterThanOrEqual(1);
  const runtime = grid.getByTestId("note-effect-slide-runtime");
  const runtimePath = required((await runtime.getAttribute("d")) ?? undefined);
  await expect(transient).toHaveAttribute("data-hit-children", "path");
  await expect(transient).toHaveAttribute(
    "data-hit-style",
    "rgb(255, 255, 255) / rgb(255, 255, 255) / miter / none",
  );
  await expect(transient).toHaveAttribute("data-hit-path", closedNotePath(runtimePath));
  await expect(grid.locator(".note-effect-slide-ribbon")).toHaveCount(0);
  await expect(runtime).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(runtime).toHaveCSS("stroke", "none");
  await expect(grid.locator(".note-effect-slide-halo")).toHaveCount(0);
  const notePath = grid.getByTestId("note");
  const fullPath = required(
    (await notePath.evaluate((path) => path.previousElementSibling?.getAttribute("d"))) ??
      undefined,
  );
  expect(runtimePath).toBe(fullPath);
  const opacity = async (): Promise<number> => Number(await runtime.getAttribute("opacity"));
  const firstOpacity = await opacity();
  expect(firstOpacity).toBeGreaterThan(0);
  await expect.poll(opacity).toBeLessThan(firstOpacity - 0.05);
  await expect(grid.getByTestId("note-effect-slide-spark")).toHaveCount(1);
  await expect(grid.getByTestId("note-effects-slide").locator("line")).toHaveCount(0);
  const hitsBeforeSwitch = Number((await transient.getAttribute("data-play-hits")) ?? "0");
  await page.getByTestId("cell-0-1").click();
  await expect(runtime).toHaveCount(1);
  const hitsAfterSwitch = Number((await transient.getAttribute("data-play-hits")) ?? "0");
  expect(hitsAfterSwitch).toBe(hitsBeforeSwitch);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(grid.getByTestId("note-effects-slide").locator("g")).toHaveCount(0);
  await expect(grid.getByTestId("note-effect-play-hit")).toHaveCount(0);
});

test("beat-zero attacks retrigger across different patterns, reused patterns and loop wraps", async ({
  page,
}) => {
  const song = createSong();
  song.beatsPerBar = 2;
  song.tempo = 180;
  song.loopEnd = 3;
  const channel = required(song.channels[0]);
  channel.cells.splice(0, 3, 1, 2, 2);
  required(channel.patterns[1]).notes = [createNote(0, 0.25, 48)];
  required(channel.patterns[2]).notes = [createNote(0, 0.25, 52)];
  await page.goto(`./#${encodeSong(song)}`);
  const grid = page.getByTestId("note-grid");
  const transient = grid.getByTestId("note-effects-transient");
  await transient.evaluate((layer) => {
    if (!(layer instanceof SVGElement)) {
      return;
    }
    const attacks: string[] = [];
    new MutationObserver((records, observer) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && node.classList.contains("note-effect-play-hit")) {
            attacks.push(node.firstElementChild?.getAttribute("d") ?? "");
          }
        }
      }
      layer.dataset["attacks"] = attacks.join("\n");
      if (attacks.length >= 4) {
        observer.disconnect();
      }
    }).observe(layer, { childList: true });
  });
  const firstPath = closedNotePath(
    required((await grid.getByTestId("note").getAttribute("d")) ?? undefined),
  );
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const readAttacks = async (): Promise<string[]> =>
    (await transient.getAttribute("data-attacks"))?.split("\n") ?? [];
  await expect.poll(async () => (await readAttacks()).length).toBeGreaterThanOrEqual(4);
  const [intro, changedPattern, reusedPattern, wrapped] = await readAttacks();
  expect(intro).toBe(firstPath);
  expect(changedPattern).toBeTruthy();
  expect(changedPattern).not.toBe(firstPath);
  expect(reusedPattern).toBe(changedPattern);
  expect(wrapped).toBe(firstPath);
});
