import { createMemo } from "solid-js";
import type { JSX } from "solid-js";

import { CategoryBrowser } from "../category-browser";
import type { CategoryItem } from "../category-browser";
import { Icon } from "../icons";
import { envelopeTargets } from "../instrument-envelopes";
import { createInstrument, INSTRUMENT_TYPES } from "../instruments";
import type { Instrument } from "../instruments";
import { ModalDialog } from "../modal-dialog";
import { PRESET_GROUPS, presetInstrument } from "../presets";
import { randomInstrument, randomPreset } from "../random-instruments";
import type { AssetView } from "../resource-identity";

export const TypeDialog = (props: {
  readonly instrument: Instrument;
  readonly assets: readonly AssetView[];
  readonly onClose: () => void;
  readonly onChoose: (instrument: Instrument) => void;
  readonly onCopy: () => void;
  readonly onPaste: () => void;
}): JSX.Element => {
  const choose = (type: string, preset?: string): void => {
    const next =
      preset !== undefined && preset !== ""
        ? presetInstrument(preset, props.instrument)
        : createInstrument(type);
    if (preset === undefined || preset === "") {
      next.attack = props.instrument.attack;
      next.release = props.instrument.release;
      next.transition = props.instrument.transition;
      next.chords = props.instrument.chords;
      next.arpeggioSpeed = props.instrument.arpeggioSpeed;
      next.fastTwoNote = props.instrument.fastTwoNote;
      next.effects = structuredClone(props.instrument.effects);
      next.envelopes = structuredClone(props.instrument.envelopes);
      if (
        next.chords === "custom interval" &&
        !["chip wave", "FM (n-op)", "harmonics", "Custom chip wave"].includes(type)
      ) {
        next.chords = "simultaneous";
      }
      const valid = new Set(envelopeTargets(next).map((target) => target.value));
      next.envelopes.forEach((envelope) => {
        if (!valid.has(envelope.target)) {
          envelope.enabled = false;
        }
      });
    }
    next.volume = props.instrument.volume;
    if (type === props.instrument.type && (preset === undefined || preset === "")) {
      Object.assign(next, structuredClone(props.instrument), {
        preset: "",
      });
    }
    next.presetEffects = props.instrument.presetEffects;
    props.onChoose(next);
  };
  const editActions = [
    {
      label: "Copy Instrument",
      title: "Keep this sound to use elsewhere",
      run: (): void => {
        props.onCopy();
      },
    },
    {
      label: "Paste Instrument",
      title: "Replace this sound with the copied instrument",
      run: (): void => {
        props.onPaste();
      },
    },
    {
      label: "Random Preset",
      title: "Try a randomly chosen preset sound",
      run: (): void => {
        props.onChoose(randomPreset(props.instrument, props.assets));
      },
    },
    {
      label: "Random Generated",
      title: "Create a new random sound",
      run: (): void => {
        props.onChoose(randomInstrument(props.instrument, Math.random, props.assets));
      },
    },
  ] as const;
  const instrumentItems = (
    names: readonly string[],
    select: (name: string) => void,
  ): CategoryItem[] =>
    names.map((name) => ({
      label: name,
      render: (): JSX.Element => (
        <button
          type="button"
          class="control"
          title="Use this instrument sound"
          onClick={() => {
            select(name);
          }}
        >
          {name}
        </button>
      ),
    }));
  const groups = createMemo(() => [
    {
      title: "Edit",
      items: editActions.map((action) => ({
        label: action.label,
        render: (): JSX.Element => (
          <button type="button" class="control" title={action.title} onClick={action.run}>
            {action.label}
          </button>
        ),
      })),
    },
    {
      title: "Custom Instruments",
      items: instrumentItems(INSTRUMENT_TYPES, choose),
    },
    ...Object.entries(PRESET_GROUPS).map(([title, names]) => ({
      title,
      items: instrumentItems(names, (name) => {
        choose("chip wave", name);
      }),
    })),
    ...props.assets
      .filter((resource) => resource.type === "soundfont")
      .map((resource) => ({
        title: resource.name,
        items: (resource.presets ?? []).map((preset) => ({
          label: preset.name,
          render: (): JSX.Element => (
            <button
              type="button"
              class="control"
              title="Use this preset sound"
              onClick={() => {
                const next = createInstrument("SoundFont");
                next.volume = props.instrument.volume;
                next.presetEffects = props.instrument.presetEffects;
                next.resourceId = resource.id;
                next.bank = preset.bank;
                next.program = preset.program;
                next.preset = preset.name;
                props.onChoose(next);
              }}
            >
              {preset.name}
            </button>
          ),
        })),
      })),
  ]);
  return (
    <ModalDialog label="Choose instrument type" onDismiss={props.onClose}>
      <div class="dialog-heading">
        <h2>Choose Instrument</h2>
        <button
          type="button"
          class="icon-button"
          aria-label="Close instrument dialog"
          title="Return to the instrument editor"
          onClick={props.onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <CategoryBrowser label="Instrument categories" filterTabs categories={groups()} />
    </ModalDialog>
  );
};
