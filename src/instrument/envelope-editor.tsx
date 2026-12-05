import { createEffect, createMemo, createSignal, createUniqueId, Index } from "solid-js";
import type { JSX } from "solid-js";

import {
  NumericControl,
  PreviewRange,
  SelectControl,
  selectValueRef,
  SelectWrap,
  ToggleControl,
} from "../editors";
import { Icon } from "../icons";
import { envelopeTargets, envelopeTypes } from "../instrument-envelopes";
import { envelopeTooltips } from "../instrument-tooltips";
import { createEnvelope } from "../instruments";
import type {
  Envelope,
  EnvelopeNumericKey,
  EnvelopeStageTimeKey,
  Instrument,
  SFModulator,
} from "../instruments";

const EndpointControl = (props: {
  readonly label: string;
  readonly tooltip: string;
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
}): JSX.Element => {
  const id = createUniqueId();
  const [text, setText] = createSignal(String(props.value));
  const [draft, setDraft] = createSignal<number | null>(null);
  createEffect(() => {
    setText(String(props.value));
  });
  const commit = (): void => {
    const parsed = Number(text().replace("∞", "Infinity"));
    if (!Number.isNaN(parsed)) {
      props.onChange(parsed);
    } else {
      setText(String(props.value));
    }
  };
  return (
    <div class="setting-row" title={props.tooltip}>
      <label for={id} title={props.tooltip}>
        {props.label}
      </label>
      <div class="range-number">
        <PreviewRange
          aria-label={`${props.label} slider`}
          title={props.tooltip}
          min={props.min ?? -2}
          max={props.max ?? 2}
          step={0.01}
          value={Math.max(props.min ?? -2, Math.min(props.max ?? 2, props.value))}
          onPreview={(value) => {
            setDraft(value);
          }}
          onCommit={props.onChange}
        />
        <input
          class="control numeric"
          id={id}
          aria-label={props.label}
          title={props.tooltip}
          value={draft() ?? text()}
          onInput={(event) => {
            setText(event.target.value);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
            } else if (event.key === "Escape") {
              setText(String(props.value));
              event.currentTarget.value = String(props.value);
            }
          }}
        />
      </div>
    </div>
  );
};
const ModulatorSource = (props: {
  readonly label: string;
  readonly value: number;
  readonly onChange: (value: number) => void;
}): JSX.Element => {
  const index = createMemo(() => props.value & 127);
  const cc = createMemo(() => Boolean(props.value & 128));
  const general = createMemo(() => [
    {
      label: "None",
      value: "0",
    },
    {
      label: "Note velocity",
      value: "2",
    },
    {
      label: "Note key",
      value: "3",
    },
    {
      label: "Poly pressure",
      value: "10",
    },
    {
      label: "Channel pressure",
      value: "13",
    },
    {
      label: "Pitch wheel",
      value: "14",
    },
    {
      label: "Pitch wheel sensitivity",
      value: "16",
    },
  ]);
  return (
    <details>
      <summary title="Choose how playing changes the sound">
        <Icon name="chevron-right" />
        {props.label} · {props.value}
      </summary>
      <ToggleControl
        label={`${props.label} is MIDI CC`}
        tooltip="Let a performance control shape the sound"
        value={cc()}
        onChange={(next) => {
          props.onChange(next ? props.value | 128 : props.value & ~128);
        }}
      />
      {cc() ? (
        <NumericControl
          label={`${props.label} CC number`}
          tooltip="Choose the performance control that shapes the sound"
          value={index()}
          min={0}
          max={127}
          onChange={(next) => {
            props.onChange((props.value & ~127) | next);
          }}
        />
      ) : (
        <SelectControl
          label={`${props.label} controller`}
          tooltip="Choose which part of playing shapes the sound"
          value={String(index())}
          options={[
            ...(general().some((item) => item.value === String(index()))
              ? []
              : [
                  {
                    label: `Source ${index()}`,
                    value: String(index()),
                  },
                ]),
            ...general(),
          ]}
          onChange={(next) => {
            props.onChange((props.value & ~127) | Number(next));
          }}
        />
      )}
      <SelectControl
        label={`${props.label} curve`}
        tooltip="Shape how playing changes the sound"
        value={String(props.value >>> 10)}
        options={[
          {
            label: "Linear",
            value: "0",
          },
          {
            label: "Concave",
            value: "1",
          },
          {
            label: "Convex",
            value: "2",
          },
          {
            label: "Switch",
            value: "3",
          },
        ]}
        onChange={(next) => {
          props.onChange((props.value & 1023) | (Number(next) << 10));
        }}
      />
      <ToggleControl
        label={`${props.label} reversed direction`}
        tooltip="Reverse how playing changes the sound"
        value={Boolean(props.value & 256)}
        onChange={(next) => {
          props.onChange(next ? props.value | 256 : props.value & ~256);
        }}
      />
      <ToggleControl
        label={`${props.label} bipolar`}
        tooltip="Let playing move the sound in both directions"
        value={Boolean(props.value & 512)}
        onChange={(next) => {
          props.onChange(next ? props.value | 512 : props.value & ~512);
        }}
      />
      <NumericControl
        label={`${props.label} raw identity`}
        tooltip="Choose how playing shapes the sound"
        value={props.value}
        min={0}
        max={65_535}
        onChange={props.onChange}
      />
    </details>
  );
};

// Each envelope expands independently with Speed, A, B and type-specific stage controls.
// Expansion is view state only; new envelopes start expanded and targets use stable identities.
const envelopeNumber = (envelope: Envelope, key: EnvelopeNumericKey, fallback: number): number => {
  const value = envelope[key];
  return typeof value === "number" ? value : fallback;
};
const envelopeLaw = (envelope: Envelope): string =>
  typeof envelope.law === "string" ? envelope.law : "generic";
const changeEnvelopeLaw = (envelope: Envelope, law: string): void => {
  const oldLaw = envelopeLaw(envelope);
  if (oldLaw === law) {
    return;
  }
  const stageTimeKeys: readonly EnvelopeStageTimeKey[] = [
    "delay",
    "attack",
    "hold",
    "decay",
    "release",
  ];
  for (const key of stageTimeKeys) {
    let seconds = envelopeNumber(envelope, key, 0);
    if (oldLaw !== "generic") {
      seconds = seconds <= -32_768 ? 0 : 2 ** (seconds / 1200);
    }
    if (law === "generic") {
      envelope[key] = seconds;
    } else {
      envelope[key] =
        seconds <= 0 ? -32_768 : Math.max(-32_768, Math.min(8000, 1200 * Math.log2(seconds)));
    }
  }
  const nativeSustain = envelopeNumber(envelope, "sustain", 0.7);
  const level = ((): number => {
    if (oldLaw === "SF2 volume") {
      return 10 ** (-nativeSustain / 200);
    }
    if (oldLaw === "SF2 modulation") {
      return 1 - nativeSustain / 1000;
    }
    return nativeSustain;
  })();
  if (law === "SF2 volume") {
    envelope.sustain = level <= 0 ? 1440 : Math.max(0, Math.min(1440, -200 * Math.log10(level)));
  } else if (law === "SF2 modulation") {
    envelope.sustain = Math.max(0, Math.min(1000, (1 - level) * 1000));
  } else {
    envelope.sustain = Math.max(0, Math.min(1, level));
  }
  envelope.law = law;
};
const envelopeGeneratorLabels = [
  "Delay",
  "Attack",
  "Hold",
  "Decay",
  "Sustain",
  "Release",
  "Key to hold",
  "Key to decay",
];
const EnvelopeModulators = (props: {
  readonly envelope: Envelope;
  readonly onChange: (recipe: (envelope: Envelope) => void) => void;
}): JSX.Element => {
  const modulators = createMemo(() => props.envelope.sf2Modulators ?? []);
  const base = createMemo(() => (envelopeLaw(props.envelope) === "SF2 volume" ? 33 : 25));
  const destinations = createMemo(() =>
    envelopeGeneratorLabels.map((label, index) => ({ value: String(base() + index), label })),
  );
  const edit = (index: number, recipe: (modulator: SFModulator) => void): void => {
    props.onChange((target) => {
      const item = target.sf2Modulators?.[index];
      if (item) {
        recipe(item);
      }
    });
  };
  return (
    <details>
      <summary title="Adjust how playing changes the note movement">
        <Icon name="chevron-right" />
        Envelope modulators ({modulators().length})
      </summary>
      <button
        title="Add a response to playing"
        type="button"
        class="control wide"
        onClick={() => {
          props.onChange((target) => {
            target.sf2Modulators ??= [];
            target.sf2Modulators.push({
              source: 3,
              destination: base() + 1,
              amount: 0,
              amountSource: 0,
              transform: 0,
            });
          });
        }}
      >
        <Icon name="plus" leading />
        Add envelope modulator
      </button>
      <Index each={Object.entries(modulators())}>
        {(modulatorEntry) => {
          const index = createMemo(() => Number(modulatorEntry()[0]));
          return (
            <section class="effect-card">
              <header class="effect-heading">
                <h4>Envelope modulator {index() + 1}</h4>
                <button
                  type="button"
                  class="icon-button danger"
                  aria-label={`Remove envelope modulator ${index() + 1}`}
                  title="Remove this response to playing"
                  onClick={() => {
                    props.onChange((target) => {
                      target.sf2Modulators?.splice(index(), 1);
                    });
                  }}
                >
                  <Icon name="trash" />
                </button>
              </header>
              <ModulatorSource
                label="Source"
                value={modulatorEntry()[1].source}
                onChange={(value) => {
                  edit(index(), (target) => {
                    target.source = value;
                  });
                }}
              />
              <SelectControl
                label="Destination"
                tooltip="Choose what the playing changes"
                value={String(modulatorEntry()[1].destination)}
                options={[
                  ...destinations(),
                  ...(destinations().some(
                    (option) => option.value === String(modulatorEntry()[1].destination),
                  )
                    ? []
                    : [
                        {
                          value: String(modulatorEntry()[1].destination),
                          label: `Generator ${modulatorEntry()[1].destination}`,
                        },
                      ]),
                ]}
                onChange={(value) => {
                  edit(index(), (target) => {
                    target.destination = Number(value);
                  });
                }}
              />
              <NumericControl
                label="Amount"
                tooltip="Strength and direction of the change"
                value={modulatorEntry()[1].amount}
                min={-32_768}
                max={32_767}
                step={1}
                onChange={(value) => {
                  edit(index(), (target) => {
                    target.amount = value;
                  });
                }}
              />
              <ModulatorSource
                label="Amount source"
                value={modulatorEntry()[1].amountSource}
                onChange={(value) => {
                  edit(index(), (target) => {
                    target.amountSource = value;
                  });
                }}
              />
              <SelectControl
                label="Transform"
                tooltip="Shape the response to playing"
                value={String(modulatorEntry()[1].transform)}
                options={[
                  {
                    value: "0",
                    label: "Linear",
                  },
                  {
                    value: "2",
                    label: "Absolute value",
                  },
                ]}
                onChange={(value) => {
                  edit(index(), (target) => {
                    target.transform = Number(value);
                  });
                }}
              />
            </section>
          );
        }}
      </Index>
    </details>
  );
};
const stagedEnvelopeControls: ReadonlyArray<{
  readonly label: string;
  readonly key: EnvelopeStageTimeKey | "sustain";
}> = [
  { label: "Delay", key: "delay" },
  { label: "Attack", key: "attack" },
  { label: "Hold", key: "hold" },
  { label: "Decay", key: "decay" },
  { label: "Sustain", key: "sustain" },
  { label: "Release", key: "release" },
];
export const EnvelopeParameters = (props: {
  readonly envelope: Envelope;
  readonly onChange: (recipe: (envelope: Envelope) => void) => void;
}): JSX.Element => {
  const law = createMemo(() => envelopeLaw(props.envelope));
  const native = createMemo(() => law() !== "generic");
  const numeric = (
    label: string,
    key: EnvelopeNumericKey,
    min: number,
    max: number,
    step = 0.01,
    unit = "",
    fallback = 0,
  ): JSX.Element => (
    <NumericControl
      {...{
        label,
        min,
        max,
        step,
        unit,
      }}
      tooltip={envelopeTooltips[key] ?? "Shape the note movement"}
      value={envelopeNumber(props.envelope, key, fallback)}
      onChange={(value) => {
        props.onChange((target) => {
          target[key] = value;
        });
      }}
    />
  );
  return (
    <div class="envelope-details">
      <EndpointControl
        label="Speed"
        tooltip="Speed of the note movement"
        value={props.envelope.speed}
        min={0}
        max={20}
        onChange={(value) => {
          props.onChange((target) => {
            target.speed = Math.max(0, value);
          });
        }}
      />
      <SelectControl
        label="Time basis"
        tooltip="Follow elapsed time or the song beat"
        value={props.envelope.timeBasis}
        options={["seconds", "beats"]}
        onChange={(value) => {
          props.onChange((target) => {
            target.timeBasis = value;
          });
        }}
      />
      <EndpointControl
        label="A"
        tooltip="First level of the movement"
        value={props.envelope.a}
        onChange={(value) => {
          props.onChange((target) => {
            target.a = value;
          });
        }}
      />
      <EndpointControl
        label="B"
        tooltip="Second level of the movement"
        value={props.envelope.b}
        onChange={(value) => {
          props.onChange((target) => {
            target.b = value;
          });
        }}
      />
      {["Sine", "Square", "Triangle"].includes(props.envelope.type) && (
        <>
          {numeric("Phase", "phase", 0, 360, 1, "°")}
          {numeric("Duty / shape", "duty", 0.01, 0.99)}
          <SelectControl
            label="Clock"
            tooltip="Restart the movement per note or follow the song"
            value={
              typeof props.envelope.clock === "string" ? props.envelope.clock : "song synchronized"
            }
            options={["elapsed time", "song synchronized"]}
            onChange={(value) => {
              props.onChange((target) => {
                target.clock = value;
              });
            }}
          />
        </>
      )}
      {["Flare", "Swell", "Decay", "Twang"].includes(props.envelope.type) &&
        numeric("Curve / shape", "curve", 0.01, 10, 0.01, "", 1)}
      {props.envelope.type === "Staged / SF2" && (
        <>
          <SelectControl
            label="Envelope law"
            tooltip="Choose how the note rises and fades"
            value={law()}
            options={["generic", "SF2 volume", "SF2 modulation"]}
            onChange={(value) => {
              props.onChange((target) => {
                changeEnvelopeLaw(target, value);
              });
            }}
          />
          {
            <Index each={stagedEnvelopeControls}>
              {(stage) => {
                const sustain = createMemo(() => stage().key === "sustain");
                const limits = createMemo((): readonly [number, string] => {
                  if (!sustain()) {
                    return native() ? [8000, "timecents"] : [20, "s"];
                  }
                  if (law() === "SF2 volume") {
                    return [1440, "centibels"];
                  }
                  if (law() === "SF2 modulation") {
                    return [1000, "0.1% decrease"];
                  }
                  return [1, "level"];
                });
                return (
                  <section class="stage-controls">
                    <h4>{stage().label}</h4>
                    {numeric(
                      stage().label,
                      stage().key,
                      native() && !sustain() ? -32_768 : 0,
                      limits()[0],
                      native() ? 1 : 0.01,
                      limits()[1],
                      native() && !sustain() ? -32_768 : 0,
                    )}
                  </section>
                );
              }}
            </Index>
          }
          {numeric("Initial level", "initialLevel", 0, 1, 0.01, "", 0)}
          {numeric("Terminal level", "terminalLevel", 0, 1, 0.01, "", 0)}
          {numeric("Key to hold", "keyToHold", -1200, 1200, 1, "timecents/key")}
          {numeric("Key to decay", "keyToDecay", -1200, 1200, 1, "timecents/key")}
          {native() ? (
            <EnvelopeModulators envelope={props.envelope} onChange={props.onChange} />
          ) : null}
        </>
      )}
    </div>
  );
};
export const EnvelopeEditor = (props: {
  readonly instrument: Instrument;
  readonly onEdit: (recipe: (envelopes: Envelope[]) => void) => void;
}): JSX.Element => {
  const [expanded, setExpanded] = createSignal<string[]>([]);
  const update = (index: number, recipe: (envelope: Envelope) => void): void => {
    props.onEdit((envelopes) => {
      const envelope = envelopes[index];
      if (envelope) {
        recipe(envelope);
      }
    });
  };
  const targets = createMemo(() => envelopeTargets(props.instrument));
  return (
    <section class="envelopes" aria-label="Envelopes">
      <div class="section-heading">
        <h3>Envelopes</h3>
        <button
          type="button"
          class="control"
          aria-label="Add envelope"
          title="Add movement over each note"
          onClick={() => {
            const envelope = createEnvelope();
            setExpanded((previous) => [...previous, envelope.id]);
            props.onEdit((envelopes) => {
              envelopes.push(envelope);
            });
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <Index each={props.instrument.envelopes}>
        {(envelope, index) => {
          const open = createMemo(() => expanded().includes(envelope().id));
          const missing = createMemo(
            () => !targets().some((target) => target.value === envelope().target),
          );
          return (
            <section class="envelope-section effect-card">
              <div class="envelope-heading">
                <button
                  type="button"
                  class="icon-button"
                  aria-expanded={open()}
                  aria-label={`${open() ? "Collapse" : "Expand"} envelope ${index + 1}`}
                  title={
                    open() ? "Hide the note movement settings" : "Show the note movement settings"
                  }
                  onClick={() => {
                    setExpanded(
                      open()
                        ? expanded().filter((id) => id !== envelope().id)
                        : [...expanded(), envelope().id],
                    );
                  }}
                >
                  <Icon name={open() ? "chevron-down" : "chevron-right"} />
                </button>
                <SelectWrap>
                  <select
                    class="control"
                    aria-label={`Envelope ${index + 1} target`}
                    title="Choose what changes over each note"
                    ref={selectValueRef(() => envelope().target, targets)}
                    onChange={(event) => {
                      const { value } = event.currentTarget;
                      update(index, (target) => {
                        target.target = value;
                        target.enabled = true;
                      });
                    }}
                  >
                    {missing() ? <option value={envelope().target}>None</option> : null}
                    <Index each={targets()}>
                      {(target) => <option value={target().value}>{target().label}</option>}
                    </Index>
                  </select>
                </SelectWrap>
                <SelectWrap>
                  <select
                    class="control"
                    aria-label={`Envelope ${index + 1} type`}
                    title="Shape the movement over each note"
                    value={envelope().type}
                    onChange={(event) => {
                      update(index, (target) => {
                        target.type = event.target.value;
                      });
                    }}
                  >
                    <Index each={envelopeTypes}>{(type) => <option>{type()}</option>}</Index>
                  </select>
                </SelectWrap>
                <button
                  type="button"
                  class="icon-button danger"
                  aria-label={`Delete envelope ${index + 1}`}
                  title="Remove this movement from the sound"
                  onClick={() => {
                    props.onEdit((envelopes) => {
                      envelopes.splice(index, 1);
                    });
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
              {open() ? (
                <EnvelopeParameters
                  envelope={envelope()}
                  onChange={(recipe) => {
                    update(index, recipe);
                  }}
                />
              ) : null}
            </section>
          );
        }}
      </Index>
    </section>
  );
};
