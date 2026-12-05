import type { EditPath } from "@slopemp/song";
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import type { Accessor, JSX } from "solid-js";

import type { AssetLoads } from "../asset-loads";
import { AssetPanel } from "../asset-panel";
import { renderMp3, renderWav } from "../audio-export";
import { focusDialogSearch } from "../category-browser";
import { NumericInput, SelectWrap, Setting } from "../editors";
import * as formats from "../formats";
import { HelpDialogContent } from "../help-dialog";
import { Icon } from "../icons";
import { exportMidi } from "../midi";
import { ModalDialog } from "../modal-dialog";
import { clamp } from "../model";
import type { Resource, Song, SongRecipe } from "../model";
import type { MultiplayerState } from "../multiplayer";
import { MultiplayerDialog } from "../multiplayer-dialog";
import * as ops from "../operations";
import type { Preferences } from "../preferences";
import { PreferencesDialogContent } from "../preferences-dialog";
import { resourceCacheKey } from "../resource-identity";
import type { AssetLoadResult, AssetView } from "../resource-identity";
import * as storage from "../storage";
import { SettingsNumber } from "./settings-number";

export type Dialog =
  | "assets"
  | "beats-per-bar"
  | "channel-settings"
  | "copy-url"
  | "custom-scale"
  | "export"
  | "favorites"
  | "help"
  | "multiplayer"
  | "preferences"
  | "sideways"
  | null;

const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const Actions = ({
  onOkay,
  onCancel,
}: {
  readonly onOkay: () => void;
  readonly onCancel: () => void;
}): JSX.Element => {
  return (
    <div class="dialog-actions">
      <button
        type="button"
        data-confirm
        class="control accent"
        title="Apply these changes"
        onClick={onOkay}
      >
        <Icon name="check" leading />
        Okay
      </button>
      <button type="button" class="control" title="Discard these changes" onClick={onCancel}>
        <Icon name="x" leading />
        Cancel
      </button>
    </div>
  );
};
type AppDialogsProps = {
  dialog: Dialog;
  song: Accessor<Song>;
  prefs: Accessor<Preferences>;
  activeScale: Accessor<number[]>;
  muted: Accessor<Set<string>>;
  octave: Accessor<number>;
  disabled: Accessor<boolean>;
  multiplayer: Accessor<MultiplayerState>;
  startMultiplayer: (address: string, password: string) => void;
  disconnectMultiplayer: () => void;
  assets: Accessor<AssetView[]>;
  favorites: Accessor<Resource[]>;
  assetDialogOpen: Accessor<boolean>;
  assetDialogMessage: Accessor<string>;
  changeFavorites: (value: Resource[]) => Promise<void>;
  notifyAssets: (message: string) => void;
  installLoadedAssets: (loaded: ReadonlyMap<string, AssetLoadResult>) => void;
  resourceLoads: AssetLoads;
  copyUrl: Accessor<string>;
  edit: (recipe: SongRecipe, reads?: EditPath[]) => void;
  pref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  close: () => void;
  finishExport: (resumePlayback: boolean) => void;
  dismissDialog: () => void;
  showAssetDialog: (view: "assets" | "favorites") => void;
  setStatus: (message: string) => void;
  detachEngineForExport: () => Promise<void>;
  focusEditor: () => void;
};
export const AppDialogs = (props: AppDialogsProps): JSX.Element => {
  const {
    song,
    prefs,
    activeScale,
    muted,
    octave,
    disabled,
    multiplayer,
    startMultiplayer,
    disconnectMultiplayer,
    assets,
    favorites,
    assetDialogOpen,
    assetDialogMessage,
    changeFavorites,
    notifyAssets,
    installLoadedAssets,
    resourceLoads,
    copyUrl,
    edit,
    pref,
    close,
    finishExport,
    dismissDialog,
    showAssetDialog,
    setStatus,
    detachEngineForExport,
  } = props;
  const dialog = (): Dialog => props.dialog;
  const [customMask, setCustomMask] = createSignal<number[]>(song().customScale);
  const [beatsMode, setBeatsMode] = createSignal<ops.BeatsPerBarMode>("cut");
  const [offset, setOffset] = createSignal(0);
  const [strategy, setStrategy] = createSignal(prefs().sidewaysStrategy);
  const [fileName, setFileName] = createSignal("Song");
  const [format, setFormat] = createSignal(prefs().exportFormat);
  const [intro, setIntro] = createSignal(false);
  const [outro, setOutro] = createSignal(false);
  const [loopCount, setLoopCount] = createSignal(1);
  const [rendering, setRendering] = createSignal(false);
  let renderToken = 0;
  let exportAbort: AbortController | null = null;
  const [progress, setProgress] = createSignal(0);
  const [exporting, setExporting] = createSignal(false);

  const dialogTitle: Record<Exclude<Dialog, null>, string> = {
    "beats-per-bar": "Change Beats per Bar",
    "channel-settings": "Channel Settings",
    preferences: "Preferences",
    help: "Help",
    multiplayer: "Multiplayer",
    "custom-scale": "Edit Custom Scale",
    sideways: "Move All Notes Sideways",
    export: "Export Options",
    assets: "Add Assets",
    favorites: "View Favorites",
    "copy-url": "Copy Song URL",
  };

  createEffect(
    on(
      () => props.dialog,
      (next) => {
        if (next === "beats-per-bar") {
          setBeatsMode("cut");
        }
        if (next === "custom-scale") {
          setCustomMask(song().scale === "Custom" ? song().customScale : activeScale());
        }
        if (next === "sideways") {
          setOffset(0);
        }
        if (next === "export") {
          setFileName("Song");
          setIntro(song().loopStart > 0);
          setOutro(song().loopEnd < song().barCount);
        }
        if (next === null) {
          renderToken++;
          exportAbort?.abort();
          setRendering(false);
          setExporting(false);
        }
      },
    ),
  );
  onCleanup(() => {
    renderToken++;
    exportAbort?.abort();
  });
  const exportFile = async (): Promise<void> => {
    const options = {
      intro: intro(),
      outro: outro(),
      loopCount: loopCount(),
      muted: muted(),
      threadCount: prefs().audioThreads,
    };
    const fileType = format();
    const name = `${formats.sanitizeFilename(fileName())}.${fileType}`;
    const token = ++renderToken;
    setExporting(true);
    try {
      const destination = await formats.chooseExportFile(name);
      if (token !== renderToken) {
        return;
      }
      pref("exportFormat", fileType);
      let blob: Blob | null = null;
      if (fileType === "wav" || fileType === "mp3") {
        setProgress(0);
        setRendering(true);
        await Promise.all(
          song().resources.flatMap((resource) => {
            const promise = resourceLoads.get(resourceCacheKey(resource));
            return promise ? [promise] : [];
          }),
        );
        if (token !== renderToken) {
          return;
        }
        // Release the paused playback pool so export owns the thread budget.
        await detachEngineForExport();
        if (token !== renderToken) {
          return;
        }
        exportAbort = new AbortController();
        blob = await (fileType === "mp3" ? renderMp3 : renderWav)(song(), {
          ...options,
          signal: exportAbort.signal,
          onProgress: (value) => {
            setProgress(value);
          },
        });
        if (token !== renderToken) {
          return;
        }
      } else if (fileType === "mid") {
        blob = new Blob([exportMidi(song(), options)], { type: "audio/midi" });
      } else {
        blob = new Blob([storage.serializeSongBytes(formats.expandSequence(song(), options))], {
          type: "application/octet-stream",
        });
      }
      if (destination) {
        const writable = await destination.createWritable();
        if (token !== renderToken) {
          await writable.abort();
          return;
        }
        await writable.write(blob);
        if (token !== renderToken) {
          await writable.abort();
          return;
        }
        await writable.close();
      } else {
        formats.downloadFile(name, blob);
      }
      if (token === renderToken) {
        // The browser does not report when its download prompt closes.
        finishExport(Boolean(destination));
      }
    } catch (error) {
      if (token !== renderToken) {
        return;
      }
      setRendering(false);
      setExporting(false);
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setStatus(`Export failed: ${String(error)}`);
      }
    }
  };

  return (
    <Show when={dialog()}>
      {(currentDialog) => (
        <ModalDialog
          label={dialogTitle[currentDialog()]}
          class={`${currentDialog() === "preferences" || currentDialog() === "help" ? "categorized-dialog" : ""} ${currentDialog() === "preferences" ? "preferences-dialog" : ""}`}
          focusKey={currentDialog()}
          onDismiss={dismissDialog}
          initialFocus={(element) => {
            if (focusDialogSearch(element)) {
              return;
            }
            const input = element.querySelector<HTMLElement>(
              currentDialog() === "beats-per-bar"
                ? 'input[name="beats"]'
                : "input:not([type=checkbox]):not([type=range]),button",
            );
            (input ?? element).focus();
            if (input instanceof HTMLInputElement) {
              input.select();
            }
          }}
          restoreFocus={() => {
            requestAnimationFrame(() => {
              props.focusEditor();
            });
          }}
          onKeyDown={(event, element) => {
            if (
              event.key === "Enter" &&
              !(event.target instanceof HTMLButtonElement) &&
              !(event.target instanceof HTMLSelectElement) &&
              ["sideways", "custom-scale"].includes(currentDialog())
            ) {
              event.preventDefault();
              element.querySelector<HTMLButtonElement>("[data-confirm]")?.click();
            }
          }}
        >
          <header>
            <h2>{dialogTitle[dialog() ?? "help"]}</h2>
            <button
              type="button"
              class="control small"
              aria-label="Close dialog"
              title={dialog() === "favorites" ? "Return to Add Assets" : "Return to the editor"}
              onClick={dismissDialog}
            >
              <Icon name="x" />
            </button>
          </header>
          {dialog() === "multiplayer" && (
            <MultiplayerDialog
              state={multiplayer()}
              connect={startMultiplayer}
              disconnect={disconnectMultiplayer}
            />
          )}
          {dialog() === "channel-settings" && (
            <>
              {
                <SettingsNumber
                  disabled={disabled()}
                  onEdit={edit}
                  label={"Tracks"}
                  value={song().channels.filter((t) => t.kind === "track").length}
                  min={1}
                  apply={(s, n) => {
                    ops.setChannelCount(s, "track", n);
                  }}
                />
              }
              {
                <SettingsNumber
                  disabled={disabled()}
                  onEdit={edit}
                  label={"Automations"}
                  value={song().channels.filter((t) => t.kind === "automation").length}
                  min={0}
                  apply={(s, n) => {
                    ops.setChannelCount(s, "automation", n);
                  }}
                />
              }
              {
                <SettingsNumber
                  disabled={disabled()}
                  onEdit={edit}
                  label={"Max patterns"}
                  value={song().patternCount}
                  min={1}
                  apply={ops.setPatternCount}
                />
              }
            </>
          )}
          {dialog() === "preferences" && (
            <PreferencesDialogContent
              prefs={prefs()}
              song={song()}
              octave={octave()}
              onChange={pref}
            />
          )}
          {dialog() === "help" && <HelpDialogContent />}
          {dialog() === "custom-scale" && (
            <>
              <div class="scale-toggles">
                {noteNames.map((name, i) => (
                  <label
                    title={
                      i === 0 ? "Keep the root note in the scale" : "Include this note in the scale"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={customMask().includes(i)}
                      disabled={i === 0}
                      onChange={(e) => {
                        setCustomMask((previous) =>
                          e.target.checked
                            ? [...previous, i].sort((a, b) => a - b)
                            : previous.filter((p) => p !== i),
                        );
                      }}
                    />
                    {name}
                  </label>
                ))}
              </div>
              <Actions
                onOkay={() => {
                  edit((s) => {
                    s.customScale = [...customMask()];
                    s.scale = "Custom";
                  });
                  close();
                }}
                onCancel={close}
              />
            </>
          )}
          {dialog() === "beats-per-bar" && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const beats = Number(new FormData(event.currentTarget).get("beats"));
                edit((s) => {
                  ops.setBeatsPerBar(s, beats, beatsMode());
                });
                close();
              }}
            >
              <Setting label="Beats per bar" tooltip="Set the new length of each bar">
                <input
                  class="control numeric"
                  name="beats"
                  type="number"
                  aria-label="Beats per bar"
                  min={1}
                  max={64}
                  value={song().beatsPerBar}
                  required
                />
              </Setting>
              <Setting label="Mode" tooltip="Choose how to fit the song into the new bars">
                <SelectWrap>
                  <select
                    class="control"
                    aria-label="Mode"
                    value={beatsMode()}
                    onChange={(event) => {
                      const mode = event.currentTarget.value;
                      if (mode === "cut" || mode === "stretch" || mode === "overflow") {
                        setBeatsMode(mode);
                      }
                    }}
                  >
                    <option value="cut">Cut</option>
                    <option value="stretch">Stretch</option>
                    <option value="overflow">Overflow</option>
                  </select>
                </SelectWrap>
              </Setting>
              <p>
                {
                  {
                    cut: "Add empty space to longer bars or trim anything past the end of shorter bars.",
                    stretch:
                      "Scale note and automation timing and adjust the tempo to keep each bar close to its original duration.",
                    overflow:
                      "Split or combine bars while keeping notes at the same beats. Loop edges snap outward to bar lines, and the final bar may gain empty beats.",
                  }[beatsMode()]
                }
              </p>
              <div class="dialog-actions">
                <button type="submit" class="control accent">
                  <Icon name="check" leading />
                  Okay
                </button>
                <button type="button" class="control" onClick={close}>
                  <Icon name="x" leading />
                  Cancel
                </button>
              </div>
            </form>
          )}
          {dialog() === "sideways" && (
            <>
              <Setting label="Beat offset" tooltip="Move notes earlier or later">
                <NumericInput
                  class="control numeric"
                  aria-label="Beat offset"
                  min={-song().beatsPerBar}
                  max={song().beatsPerBar}
                  step={1 / 24}
                  value={offset()}
                  onCommit={(value) => {
                    setOffset(clamp(value, -song().beatsPerBar, song().beatsPerBar));
                  }}
                />
              </Setting>
              <Setting label="Strategy" tooltip="Choose where notes go past a bar edge">
                <SelectWrap>
                  <select
                    class="control"
                    aria-label="Strategy"
                    value={strategy()}
                    onChange={(e) => {
                      setStrategy(e.target.value);
                    }}
                  >
                    <option value="overflow">Overflow notes across bars</option>
                    <option value="wrap">Wrap notes around within bars</option>
                  </select>
                </SelectWrap>
              </Setting>
              <Actions
                onOkay={() => {
                  edit((s) => {
                    ops.moveAllNotes(s, offset(), strategy() === "wrap");
                  });
                  pref("sidewaysStrategy", strategy());
                  close();
                }}
                onCancel={close}
              />
            </>
          )}
          {dialog() === "export" && (
            <>
              <fieldset disabled={exporting()}>
                <Setting label="File name" tooltip="Name the exported song">
                  <input
                    class="control"
                    aria-label="File name"
                    maxLength={250}
                    value={fileName()}
                    onInput={(e) => {
                      setFileName(e.target.value);
                    }}
                  />
                </Setting>
                <div class="export-scope">
                  <label title="Include the bars before the loop">
                    <input
                      type="checkbox"
                      checked={intro()}
                      disabled={song().loopStart === 0}
                      onChange={(e) => {
                        setIntro(e.target.checked);
                      }}
                    />
                    Intro
                  </label>
                  <label title="Set how many times the loop repeats in the export">
                    Loop Count{" "}
                    <NumericInput
                      class="control numeric"
                      aria-label="Loop Count"
                      min={1}
                      max={4}
                      value={loopCount()}
                      onCommit={(value) => {
                        setLoopCount(clamp(value, 1, 4));
                      }}
                    />
                  </label>
                  <label title="Include the bars after the loop">
                    <input
                      type="checkbox"
                      checked={outro()}
                      disabled={song().loopEnd === song().barCount}
                      onChange={(e) => {
                        setOutro(e.target.checked);
                      }}
                    />
                    Outro
                  </label>
                </div>
                <Setting label="File Type" tooltip="Choose an audio file or an editable song">
                  <SelectWrap>
                    <select
                      class="control"
                      aria-label="File Type"
                      value={format()}
                      onChange={(e) => {
                        setFormat(e.target.value);
                      }}
                    >
                      <option value="wav">.wav</option>
                      <option value="mp3">.mp3</option>
                      <option value="mid">.mid</option>
                      <option value="slopemp">.slopemp (editable song)</option>
                    </select>
                  </SelectWrap>
                </Setting>
              </fieldset>
              {rendering() ? (
                <progress aria-label="Audio generation" value={progress()} max={1} />
              ) : null}
              <div class="dialog-actions">
                <button
                  type="button"
                  class="control accent"
                  title="Save the song in the chosen format"
                  disabled={exporting()}
                  onClick={() => void exportFile()}
                >
                  <Icon name="file-export" leading />
                  Export
                </button>
                <button type="button" class="control" title="Return to the editor" onClick={close}>
                  <Icon name="x" leading />
                  Cancel
                </button>
              </div>
            </>
          )}
          {assetDialogOpen() && (
            <AssetPanel
              song={song()}
              assets={assets()}
              favorites={favorites()}
              showFavorites={dialog() === "favorites"}
              onViewFavorites={() => {
                showAssetDialog("favorites");
              }}
              onViewAssets={() => {
                showAssetDialog("assets");
              }}
              onFavoritesChange={(value) => void changeFavorites(value)}
              onStatus={notifyAssets}
              onChange={(value, loaded) => {
                installLoadedAssets(loaded);
                edit((s) => {
                  s.resources = value;
                });
                close();
              }}
            />
          )}
          {assetDialogOpen() && assetDialogMessage() && <p role="alert">{assetDialogMessage()}</p>}
          {dialog() === "copy-url" && (
            <>
              <input
                class="control wide"
                aria-label="Song URL"
                title="Copy this link to save or share the song"
                readOnly
                value={copyUrl()}
                onFocus={(e) => {
                  e.target.select();
                }}
              />
              <div class="dialog-actions">
                <button type="button" class="control" title="Return to the editor" onClick={close}>
                  <Icon name="x" leading />
                  Close
                </button>
              </div>
            </>
          )}
        </ModalDialog>
      )}
    </Show>
  );
};
