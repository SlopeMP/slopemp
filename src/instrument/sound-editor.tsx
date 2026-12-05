import { createMemo, Index } from "solid-js";
import type { JSX } from "solid-js";

import { DrawingEditor, NumericControl, SelectControl } from "../editors";
import { Icon } from "../icons";
import { envelopeTypes } from "../instrument-envelopes";
import { soundTooltips } from "../instrument-tooltips";
import type { Instrument } from "../instruments";
import type { AssetView } from "../resource-identity";
import { noises } from "../synth/noise";
import { EnvelopeParameters } from "./envelope-editor";
import { FMEditor } from "./fm-editor";
import { ChipSampleEditor, SoundFontEditor } from "./sample-editors";
import type { InstrumentPreview } from "./types";

export const SoundEditor = (props: {
  readonly instrument: Instrument;
  readonly assets: readonly AssetView[];
  readonly onEdit: (recipe: (instrument: Instrument) => void) => void;
  readonly onPreview: InstrumentPreview;
  readonly onAddAssets: () => void;
}): JSX.Element => {
  const type = createMemo(() => props.instrument.type);
  const numeric = (
    label: string,
    key: "dynamism" | "phaseRandomness" | "pulseWidth" | "shape" | "spread" | "sustain",
    min = 0,
    max = 1,
  ): JSX.Element => (
    <NumericControl
      label={label}
      tooltip={soundTooltips[key] ?? "Shape the instrument tone"}
      value={props.instrument[key] * 100}
      min={min * 100}
      max={max * 100}
      unit="%"
      onPreview={(value) => {
        props.onPreview(
          value === null
            ? null
            : (target): void => {
                target[key] = value / 100;
              },
        );
      }}
      onChange={(value) => {
        props.onEdit((target) => {
          target[key] = value / 100;
        });
      }}
    />
  );
  return (
    <>
      {type() === "chip wave" && (
        <ChipSampleEditor
          instrument={props.instrument}
          assets={props.assets}
          onEdit={props.onEdit}
          onAddAssets={props.onAddAssets}
        />
      )}
      {type() === "basic noise" && (
        <SelectControl
          label="Noise"
          tooltip="Choose the character of the noise"
          value={props.instrument.noise}
          options={noises.map((noise) => noise.name)}
          onChange={(value) => {
            props.onEdit((target) => {
              target.noise = value;
            });
          }}
        />
      )}
      {type() === "Custom chip wave" && (
        <DrawingEditor
          onPreview={(values) => {
            props.onPreview(
              values
                ? (target): void => {
                    target.customWave = values;
                  }
                : null,
            );
          }}
          label="Custom chip wave"
          tooltip="Draw the character of the tone"
          values={props.instrument.customWave}
          min={-24}
          max={24}
          integer
          mode="wave"
          onChange={(values) => {
            props.onEdit((target) => {
              target.customWave = values;
            });
          }}
        />
      )}
      {type() === "FM (n-op)" && (
        <FMEditor instrument={props.instrument} onEdit={props.onEdit} onPreview={props.onPreview} />
      )}
      {["harmonics", "picked string"].includes(type()) && (
        <DrawingEditor
          onPreview={(values) => {
            props.onPreview(
              values
                ? (target): void => {
                    target.harmonics = values;
                  }
                : null,
            );
          }}
          label="Harmonics"
          tooltip="Shape the balance of overtones"
          values={props.instrument.harmonics}
          onChange={(values) => {
            props.onEdit((target) => {
              target.harmonics = values;
            });
          }}
        />
      )}
      {type() === "spectrum" && (
        <DrawingEditor
          onPreview={(values) => {
            props.onPreview(
              values
                ? (target): void => {
                    target.spectrum = values;
                  }
                : null,
            );
          }}
          label="Spectrum"
          tooltip="Shape the balance of low and high tones"
          values={props.instrument.spectrum}
          mode="curve"
          onChange={(values) => {
            props.onEdit((target) => {
              target.spectrum = values;
            });
          }}
        />
      )}
      {type() === "drumset" && (
        <div class="drumset-editor">
          <Index each={props.instrument.drums.toReversed()}>
            {(drum, rowIndex) => {
              const index = createMemo(() => props.instrument.drums.length - 1 - rowIndex);
              return (
                <section class="drum-row">
                  <SelectControl
                    label={`Drum ${index() + 1} Envelope`}
                    tooltip="Shape how this drum hit changes over time"
                    value={drum().envelope.type}
                    options={envelopeTypes}
                    onChange={(value) => {
                      props.onEdit((target) => {
                        const row = target.drums[index()];
                        if (row) {
                          row.envelope.type = value;
                        }
                      });
                    }}
                  />
                  <details class="drum-envelope-details">
                    <summary title="Adjust how this drum hit changes over time">
                      <Icon name="chevron-right" />
                      <span>Drum {index() + 1}</span> · Envelope settings
                    </summary>
                    <EnvelopeParameters
                      envelope={drum().envelope}
                      onChange={(recipe) => {
                        props.onEdit((target) => {
                          const row = target.drums[index()];
                          if (row) {
                            recipe(row.envelope);
                          }
                        });
                      }}
                    />
                  </details>
                  <DrawingEditor
                    onPreview={(values) => {
                      props.onPreview(
                        values
                          ? (target): void => {
                              const row = target.drums[index()];
                              if (row) {
                                row.spectrum = values;
                              }
                            }
                          : null,
                      );
                    }}
                    label={`Drum ${index() + 1} Spectrum`}
                    tooltip="Shape the balance of tones in this drum hit"
                    values={drum().spectrum}
                    mode="curve"
                    onChange={(values) => {
                      props.onEdit((target) => {
                        const row = target.drums[index()];
                        if (row) {
                          row.spectrum = values;
                        }
                      });
                    }}
                  />
                </section>
              );
            }}
          </Index>
        </div>
      )}
      {type() === "supersaw" && (
        <>
          {numeric("Dynamism", "dynamism")}
          {numeric("Spread", "spread")}
          {numeric("Saw↔Pulse", "shape")}
        </>
      )}
      {["supersaw", "pulse width"].includes(type()) && (
        <NumericControl
          label="Pulse Width"
          value={props.instrument.pulseWidth * 100}
          min={4.4}
          max={50}
          step={0.1}
          unit="%"
          tooltip="Make the tone thinner or fuller"
          onPreview={(value) => {
            props.onPreview(
              value === null
                ? null
                : (target): void => {
                    target.pulseWidth = value / 100;
                  },
            );
          }}
          onChange={(value) => {
            props.onEdit((target) => {
              target.pulseWidth = value / 100;
            });
          }}
        />
      )}
      {type() === "picked string" && numeric("Sustain", "sustain")}
      {type() === "SoundFont" && (
        <SoundFontEditor
          instrument={props.instrument}
          assets={props.assets}
          onEdit={props.onEdit}
          onAddAssets={props.onAddAssets}
        />
      )}
    </>
  );
};
