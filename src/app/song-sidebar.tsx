import type { JSX } from "solid-js";

import { NumericInput, PreviewRange, SelectWrap, Setting } from "../editors";
import { Icon } from "../icons";
import type { IconName } from "../icons";
import { clamp, scales } from "../model";
import type { Song, SongRecipe } from "../model";
import * as ops from "../operations";
import { SettingsNumber } from "./settings-number";
import { editItems, fileItems } from "./use-commands";

const pitchNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const fileIcon: IconName = "file";
const editIcon: IconName = "pencil";

export const SongSidebar = (props: {
  playing: boolean;
  disabled: boolean;
  playControl: { label: string; title: string; icon: IconName };
  recording: string;
  position: { bar: number; beat: number };
  canUndo: boolean;
  canRedo: boolean;
  song: Song;
  committedSong: Song;
  stopButtonRef: (element: HTMLButtonElement) => void;
  togglePlay: () => void;
  stopRecording: () => void;
  startRecording: () => Promise<void>;
  seek: (bar: number) => void;
  command: (name: string) => void;
  open: (dialog: "custom-scale" | "help" | "preferences") => void;
  edit: (recipe: SongRecipe) => void;
  onPreviewTempo: (value: number | null) => void;
  onCommitTempo: () => void;
}): JSX.Element => (
  <div class="main-settings">
    <div class={`transport ${props.playing || props.disabled ? "transport-active" : ""}`}>
      {!props.disabled ? (
        <button
          type="button"
          class="control accent play-button"
          aria-label={props.playControl.label}
          title={props.playControl.title}
          aria-pressed={props.playing}
          onClick={props.togglePlay}
        >
          <Icon name={props.playControl.icon} />
        </button>
      ) : null}
      {!props.playing || props.disabled ? (
        <button
          type="button"
          ref={(element) => {
            props.stopButtonRef(element);
          }}
          class="control danger"
          classList={{ "transport-stop": props.disabled }}
          aria-label={props.disabled ? "Stop Recording" : "Record"}
          title={props.disabled ? "Finish recording notes" : "Record notes into the song"}
          aria-pressed={props.disabled}
          onClick={() => {
            if (props.disabled) {
              props.stopRecording();
            } else {
              void props.startRecording();
            }
          }}
        >
          <Icon name={props.disabled ? "player-stop" : "player-record"} />
        </button>
      ) : null}
      <button
        type="button"
        class="control small"
        aria-label="Previous bar"
        title="Move playback back one bar"
        disabled={props.disabled}
        onClick={() => {
          props.seek(props.position.bar - 1);
        }}
      >
        <Icon name="player-skip-back" />
      </button>
      <button
        type="button"
        class="control small"
        aria-label="Next bar"
        title="Move playback forward one bar"
        disabled={props.disabled}
        onClick={() => {
          props.seek(props.position.bar + 1);
        }}
      >
        <Icon name="player-skip-forward" />
      </button>
    </div>
    {props.disabled ? (
      <output class="recording-status">
        <Icon name="player-record" />
        {props.recording === "count-in" ? "Count-in" : "Recording"}
      </output>
    ) : null}
    <div class="speaker sr-only" aria-label="Playback position">
      <span>
        {props.position.bar + 1}:{Math.floor(props.position.beat) + 1}
      </span>
    </div>
    <div class="menu-row">
      {[
        {
          label: "File",
          icon: fileIcon,
          items: fileItems(),
        },
        {
          label: "Edit",
          icon: editIcon,
          items: editItems,
        },
      ].map(({ label, icon, items }) => (
        <SelectWrap class="action-menu">
          <Icon name={icon} leading />
          <select
            class="control"
            aria-label={`${label} menu`}
            title={
              label === "File" ? "Save, share, or open songs" : "Change notes, patterns, and tracks"
            }
            disabled={props.disabled}
            onChange={(event) => {
              const menu = event.currentTarget;
              const { value } = menu;
              menu.value = "";
              props.command(value);
            }}
          >
            <option value="" disabled selected>
              {label}
            </option>
            {items.map((item) => (
              <option
                value={item}
                disabled={((): boolean => {
                  if (item === "Undo") {
                    return !props.canUndo;
                  } else {
                    if (item === "Redo") {
                      return !props.canRedo;
                    } else {
                      return false;
                    }
                  }
                })()}
              >
                {item}
              </option>
            ))}
          </select>
        </SelectWrap>
      ))}
    </div>
    <button
      type="button"
      class="control wide"
      title="Set playback, recording, and editor preferences"
      disabled={props.disabled}
      onClick={() => {
        props.open("preferences");
      }}
    >
      <Icon name="settings" leading />
      Preferences
    </button>
    <button
      type="button"
      class="control wide"
      title="Show how to edit and play the song"
      disabled={props.disabled}
      onClick={() => {
        props.open("help");
      }}
    >
      <Icon name="help" leading />
      Help
    </button>
    <section class="song-settings">
      <fieldset class="settings-group" aria-label="Scale and key">
        <Setting label="Scale" tooltip="Choose the notes shown in the editor">
          <SelectWrap>
            <select
              class="control"
              aria-label="Scale"
              disabled={props.disabled}
              value={props.song.scale}
              onChange={(event) => {
                const { value } = event.currentTarget;
                if (value === "snap") {
                  props.command("Snap Notes To Scale");
                } else if (value === "Custom") {
                  props.open("custom-scale");
                } else {
                  props.edit((s) => {
                    s.scale = value;
                  });
                }
                event.currentTarget.value = props.committedSong.scale;
              }}
            >
              {Object.keys(scales)
                .concat("Custom")
                .map((name) => (
                  <option>{name}</option>
                ))}
              <option value="snap">Edit: Snap Notes To Scale</option>
            </select>
          </SelectWrap>
        </Setting>
        {props.song.scale === "Custom" && (
          <button
            type="button"
            class="control wide"
            title="Choose the notes in the scale"
            disabled={props.disabled}
            onClick={() => {
              props.open("custom-scale");
            }}
          >
            <Icon name="music" leading />
            Edit Custom Scale
          </button>
        )}
        <Setting label="Key" tooltip="Choose the scale's root note">
          <SelectWrap>
            <select
              class="control"
              aria-label="Key"
              disabled={props.disabled}
              value={props.song.key}
              onChange={(event) => {
                const { value } = event.currentTarget;
                if (value === "detect") {
                  props.command("Detect Key");
                } else {
                  props.edit((s) => {
                    ops.setKey(s, Number(value));
                  });
                }
                event.currentTarget.value = String(props.committedSong.key);
              }}
            >
              {pitchNames
                .map((_, i) => 11 - i)
                .map((n) => (
                  <option value={n}>{pitchNames[n]}</option>
                ))}
              <option value="detect">Edit: Detect Key</option>
            </select>
          </SelectWrap>
        </Setting>
      </fieldset>
      <fieldset class="settings-group" aria-label="Timing">
        <Setting label="Tempo" tooltip="Set the song speed">
          <span class="tempo-controls">
            <PreviewRange
              class="tempo-slider"
              aria-label="Coarse tempo"
              min={1}
              max={300}
              step={1}
              value={props.song.tempo}
              disabled={props.disabled}
              onPreview={(value) => {
                if (value === null) {
                  props.onPreviewTempo(null);
                } else {
                  props.onPreviewTempo(value);
                }
              }}
              onCommit={() => {
                props.onCommitTempo();
              }}
            />
            <NumericInput
              class="control numeric"
              aria-label="Tempo"
              min={1}
              max={300}
              value={props.song.tempo}
              disabled={props.disabled}
              onCommit={(value) => {
                props.edit((s) => {
                  s.tempo = clamp(Math.round(value), 1, 300);
                });
              }}
            />
          </span>
        </Setting>
        <Setting label="Rhythm" tooltip="Set the spacing for drawing notes">
          <SelectWrap>
            <select
              class="control"
              aria-label="Rhythm"
              disabled={props.disabled}
              value={props.song.rhythm}
              onChange={(event) => {
                const { value } = event.currentTarget;
                if (value === "snap") {
                  props.command("Snap Notes To Rhythm");
                } else {
                  const rhythm = Number(value);
                  if (
                    rhythm === 3 ||
                    rhythm === 4 ||
                    rhythm === 6 ||
                    rhythm === 8 ||
                    rhythm === 24
                  ) {
                    props.edit((s) => {
                      s.rhythm = rhythm;
                    });
                  }
                }
                event.currentTarget.value = String(props.committedSong.rhythm);
              }}
            >
              {[3, 4, 6, 8, 24].map((n) => (
                <option value={n}>{n === 24 ? "freehand" : `/${n}`}</option>
              ))}
              <option value="snap">Edit: Snap Notes To Rhythm</option>
            </select>
          </SelectWrap>
        </Setting>
        {
          <SettingsNumber
            disabled={props.disabled}
            onEdit={props.edit}
            label={"Beats per bar"}
            value={props.song.beatsPerBar}
            min={1}
            apply={ops.setBeatsPerBar}
            max={64}
          />
        }
      </fieldset>
      <fieldset class="settings-group" aria-label="Arrangement">
        {
          <SettingsNumber
            disabled={props.disabled}
            onEdit={props.edit}
            label={"Song length"}
            value={props.song.barCount}
            min={1}
            apply={ops.setSongLength}
          />
        }
        {
          <SettingsNumber
            disabled={props.disabled}
            onEdit={props.edit}
            label={"Tracks"}
            value={props.song.channels.filter((t) => t.kind === "track").length}
            min={1}
            apply={(s, n) => {
              ops.setChannelCount(s, "track", n);
            }}
          />
        }
        {
          <SettingsNumber
            disabled={props.disabled}
            onEdit={props.edit}
            label={"Automations"}
            value={props.song.channels.filter((t) => t.kind === "automation").length}
            min={0}
            apply={(s, n) => {
              ops.setChannelCount(s, "automation", n);
            }}
          />
        }
        {
          <SettingsNumber
            disabled={props.disabled}
            onEdit={props.edit}
            label={"Max patterns"}
            value={props.song.patternCount}
            min={1}
            apply={ops.setPatternCount}
          />
        }
      </fieldset>
    </section>
  </div>
);
