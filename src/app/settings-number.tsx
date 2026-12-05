import type { JSX } from "solid-js";

import { NumericInput, Setting } from "../editors";
import type { Song, SongRecipe } from "../model";

export const numberHelp = {
  "Beats per bar": "Set the length of each bar in beats",
  "Song length": "Set the number of bars in the song",
  Tracks: "Set how many instrument tracks the song has",
  Automations: "Set how many tracks change settings during playback",
  "Max patterns": "Set how many patterns each track can use",
};

export const SettingsNumber = (props: {
  label: keyof typeof numberHelp;
  value: number;
  min: number;
  apply: (song: Song, value: number) => void;
  max?: number;
  disabled: boolean;
  onEdit: (recipe: SongRecipe) => void;
}): JSX.Element => (
  <Setting label={props.label} tooltip={numberHelp[props.label]}>
    <NumericInput
      class="control numeric"
      aria-label={props.label}
      value={props.value}
      min={props.min}
      max={props.max}
      disabled={props.disabled}
      onCommit={(value) => {
        props.onEdit((song) => {
          props.apply(
            song,
            Math.max(props.min, Math.min(props.max ?? Number.MAX_SAFE_INTEGER, Math.round(value))),
          );
        });
      }}
    />
  </Setting>
);
