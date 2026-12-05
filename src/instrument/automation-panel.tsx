import { createMemo, createSignal, Index } from "solid-js";
import type { JSX } from "solid-js";

import { GraphControl, NumericInput, SelectControl, selectValueRef, SelectWrap } from "../editors";
import { filterParameters } from "../filters";
import { Icon } from "../icons";
import { EFFECT_PARAMETERS } from "../instruments";
import type { Effect } from "../instruments";
import type { AutomationLane, AutomationPoint, Channel, Song } from "../model";
import { EffectChain, remapFilterBindings } from "./effect-chain";
import { uniqueId } from "./types";
import type { AutomationPanelProps, ChannelPreview } from "./types";

const laneDefinitions = (
  kind: Channel["target"]["kind"],
  effects: readonly Effect[],
): Array<{
  label: string;
  value: string;
  min: number;
  max: number;
  unit: string;
  base: number;
  effectId?: string;
}> => {
  const definitions: Array<{
    label: string;
    value: string;
    min: number;
    max: number;
    unit: string;
    base: number;
    effectId?: string;
  }> = [];
  if (kind === "song") {
    definitions.push(
      {
        label: "Song: Volume",
        value: "volume",
        min: 0,
        max: 100,
        unit: "%",
        base: 100,
      },
      {
        label: "Song: Tempo",
        value: "tempo",
        min: 1,
        max: 300,
        unit: "BPM",
        base: 150,
      },
      {
        label: "Transport: Next Bar",
        value: "nextBar",
        min: 0,
        max: 1,
        unit: "event",
        base: 1,
      },
    );
  }
  effects.forEach((effect, index) => {
    if (effect.type === "Monoize") {
      return;
    }
    for (const parameter of effect.type === "EQ"
      ? filterParameters(effect)
      : (EFFECT_PARAMETERS[effect.type] ?? [])) {
      if (!parameter.options) {
        definitions.push({
          label: `${index + 1}. ${effect.type}: ${parameter.label}`,
          value: `effect:${effect.id}:${parameter.key}`,
          min: parameter.min,
          max: parameter.max,
          unit: parameter.unit,
          base: Number(effect.parameters[parameter.key] ?? parameter.value),
          effectId: effect.id,
        });
      }
    }
  });
  return definitions;
};
const AutomationGraph = (props: {
  readonly label: string;
  readonly points: AutomationPoint[];
  readonly beats: number;
  readonly min: number;
  readonly max: number;
  readonly interpolation: string;
  readonly onChange: (points: AutomationPoint[]) => void;
  readonly onPreview: (points: AutomationPoint[] | null) => void;
}): JSX.Element => {
  const [draft, setDraft] = createSignal<AutomationPoint[] | null>(null);
  let active: {
    points: AutomationPoint[];
    index: number;
  } | null = null;
  const shown = createMemo(() => draft() ?? props.points);
  const x = (time: number): number => (time / props.beats) * 320;
  const y = (value: number): number =>
    90 - ((value - props.min) / (props.max - props.min || 1)) * 80;
  const move = (
    event: PointerEvent & {
      currentTarget: HTMLButtonElement;
    },
  ): void => {
    const gesture = active;
    if (!gesture) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const time =
      Math.round(
        Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * props.beats * 24,
      ) / 24;
    const value =
      props.max -
      Math.max(0, Math.min(1, (((event.clientY - rect.top) / rect.height) * 100 - 10) / 80)) *
        (props.max - props.min);
    gesture.points[gesture.index] = {
      time,
      value,
    };
    setDraft([...gesture.points]);
    props.onPreview([...gesture.points]);
  };
  const sorted = createMemo(() => [...shown()].sort((a, b) => a.time - b.time));
  return (
    <GraphControl
      class="mini-graph automation-graph"
      aria-label={props.label}
      title="Draw how the setting changes through the bar"
      viewBox="0 0 320 100"
      style={{
        "touch-action": "none",
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const rect = event.currentTarget.getBoundingClientRect();
        const at = ((event.clientX - rect.left) / rect.width) * 320;
        const nearest = props.points.findIndex((point) => Math.abs(x(point.time) - at) < 10);
        const next = props.points.map((point) => ({ ...point }));
        const index =
          nearest !== -1
            ? nearest
            : next.push({
                time: 0,
                value: props.min,
              }) - 1;
        active = {
          points: next,
          index,
        };
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={() => {
        if (active) {
          const result = [...active.points].sort((a, b) => a.time - b.time);
          props.onChange(result.filter((point, index) => result[index + 1]?.time !== point.time));
        }
        active = null;
        setDraft(null);
      }}
      onPointerCancel={() => {
        active = null;
        setDraft(null);
        props.onPreview(null);
      }}
    >
      {Array.from(
        {
          length: props.beats + 1,
        },
        (_, index) => (
          <line x1={x(index)} x2={x(index)} y1={0} y2={100} stroke="var(--graph-grid)" />
        ),
      )}
      <Index each={[10, 50, 90]}>
        {(position) => (
          <line x1={0} x2={320} y1={position()} y2={position()} stroke="var(--graph-grid)" />
        )}
      </Index>
      <path
        d={sorted()
          .map((point, index) => {
            let prefix = "M";
            if (index > 0) {
              prefix = props.interpolation === "hold" ? `H${x(point.time)} L` : "L";
            }
            return `${prefix}${x(point.time)} ${y(point.value)}`;
          })
          .join(" ")}
        stroke="var(--note-color, var(--graph-stroke))"
        stroke-width={2}
        fill="none"
      />
      <Index each={Object.entries(shown())}>
        {(pointEntry) => (
          <circle
            cx={x(pointEntry()[1].time)}
            cy={y(pointEntry()[1].value)}
            r={4}
            fill="var(--channel-secondary, var(--amber-accent))"
          />
        )}
      </Index>
    </GraphControl>
  );
};
const AutomationEditor = (props: {
  readonly channel: Channel;
  readonly song: Song;
  readonly bar: number;
  readonly onEdit: (recipe: (channel: Channel) => void) => void;
  readonly onPreview: ChannelPreview;
}): JSX.Element => {
  const number = createMemo(() => props.channel.cells[props.bar] ?? 0);
  const pattern = createMemo(() => props.channel.patterns[number()]);
  const kind = createMemo(() => props.channel.target.kind);
  const effects = createMemo(() => props.channel.effects);
  const definitions = createMemo(() => laneDefinitions(kind(), effects()));
  const update = (index: number, recipe: (lane: AutomationLane) => void): void => {
    props.onEdit((target) => {
      const lane = target.patterns[number()]?.lanes[index];
      if (lane) {
        recipe(lane);
      }
    });
  };
  const add = (): void => {
    const [definition] = definitions();
    if (!definition) {
      return;
    }
    props.onEdit((target) => {
      let cell = target.cells[props.bar] ?? 0;
      if (cell === 0) {
        const free = Object.entries(target.patterns).find(
          ([candidate, candidatePattern]) =>
            !target.cells.includes(Number(candidate)) &&
            candidatePattern.notes.length === 0 &&
            candidatePattern.lanes.length === 0,
        );
        cell = free
          ? Number(free[0])
          : Math.max(0, ...Object.keys(target.patterns).map(Number)) + 1;
        target.cells[props.bar] = cell;
        target.patterns[cell] ??= {
          notes: [],
          lanes: [],
        };
      }
      const lane: AutomationLane = {
        id: uniqueId(),
        target: definition.value.split(":").at(-1) ?? definition.value,
        points: [
          {
            time: 0,
            value: definition.base,
          },
          {
            time: props.song.beatsPerBar,
            value: definition.base,
          },
        ],
        interpolation: "linear",
        enabled: true,
      };
      if (definition.effectId !== undefined && definition.effectId !== "") {
        lane.effectId = definition.effectId;
      }
      target.patterns[cell]?.lanes.push(lane);
    });
  };
  return (
    <section class="automation-lanes" aria-label="Automation lanes">
      <div class="section-heading">
        <h3>ENVELOPES</h3>
        <button
          type="button"
          class="control"
          aria-label="Add automation lane"
          title="Add a change over this bar"
          disabled={definitions().length === 0}
          onClick={add}
        >
          <Icon name="plus" leading />
          Add lane
        </button>
      </div>
      <Index each={pattern()?.lanes}>
        {(lane, index) => {
          const key = createMemo(() =>
            lane().effectId !== undefined && lane().effectId !== ""
              ? `effect:${lane().effectId}:${lane().target}`
              : lane().target,
          );
          const definition = createMemo(() => definitions().find((item) => item.value === key()));
          const selectedTarget = createMemo(() =>
            lane().enabled ? (definition()?.value ?? "") : "",
          );
          const min = createMemo(
            () => definition()?.min ?? Math.min(0, ...lane().points.map((point) => point.value)),
          );
          const max = createMemo(
            () => definition()?.max ?? Math.max(1, ...lane().points.map((point) => point.value)),
          );
          return (
            <section class="effect-card automation-lane" aria-label="Automation lane">
              <div class="effect-heading">
                <SelectWrap>
                  <select
                    class="control"
                    aria-label="Target"
                    title="Choose what this lane changes over the bar"
                    ref={selectValueRef(selectedTarget, definitions)}
                    disabled={definitions().length === 0}
                    onChange={(event) => {
                      const next = definitions().find(
                        (item) => item.value === event.currentTarget.value,
                      );
                      if (next) {
                        update(index, (target) => {
                          target.target = next.value.split(":").at(-1) ?? next.value;
                          if (next.effectId !== undefined && next.effectId !== "") {
                            target.effectId = next.effectId;
                          } else {
                            delete target.effectId;
                          }
                          target.enabled = true;
                          if (next.value === "nextBar") {
                            target.interpolation = "hold";
                          }
                          for (const point of target.points) {
                            point.value = Math.max(next.min, Math.min(next.max, point.value));
                          }
                        });
                      }
                    }}
                  >
                    {selectedTarget() === "" && <option value="" disabled aria-hidden="true" />}
                    <Index each={definitions()}>
                      {(item) => <option value={item().value}>{item().label}</option>}
                    </Index>
                  </select>
                </SelectWrap>
                <button
                  type="button"
                  class="icon-button danger"
                  aria-label={`Remove ${lane().target} lane`}
                  title="Remove this change from the bar"
                  onClick={() => {
                    props.onEdit((target) => {
                      target.patterns[number()]?.lanes.splice(index, 1);
                    });
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
              <SelectControl
                label="Interpolation"
                tooltip="Jump between values or change smoothly"
                value={lane().interpolation}
                options={lane().target === "nextBar" ? ["hold"] : ["hold", "linear"]}
                onChange={(value) => {
                  update(index, (target) => {
                    target.interpolation = value === "hold" ? "hold" : "linear";
                  });
                }}
              />
              <AutomationGraph
                label={`${definition()?.label ?? lane().target} automation graph`}
                points={lane().points}
                beats={props.song.beatsPerBar}
                min={min()}
                max={max()}
                interpolation={lane().interpolation}
                onPreview={(points) => {
                  props.onPreview(
                    points
                      ? (target): void => {
                          const selectedLane = target.patterns[number()]?.lanes[index];
                          if (selectedLane) {
                            selectedLane.points = points;
                          }
                        }
                      : null,
                  );
                }}
                onChange={(points) => {
                  update(index, (target) => {
                    target.points = points;
                  });
                }}
              />
              <div class="automation-points">
                <Index each={Object.entries(lane().points)}>
                  {(pointEntry) => {
                    const pointIndex = createMemo(() => Number(pointEntry()[0]));
                    return (
                      <div class="automation-point">
                        <NumericInput
                          class="control numeric"
                          aria-label={`Point ${pointIndex() + 1} beat`}
                          title="Beat where this change happens"
                          min={0}
                          max={props.song.beatsPerBar}
                          step={1 / 24}
                          value={pointEntry()[1].time}
                          onCommit={(value) => {
                            if (Number.isFinite(value)) {
                              update(index, (target) => {
                                const item = target.points[pointIndex()];
                                if (item) {
                                  item.time = Math.max(0, Math.min(props.song.beatsPerBar, value));
                                }
                                target.points.sort((a, b) => a.time - b.time);
                              });
                            }
                          }}
                        />
                        <NumericInput
                          class="control numeric"
                          aria-label={`Point ${pointIndex() + 1} value`}
                          title="Setting reached at this point"
                          min={min()}
                          max={max()}
                          step={0.01}
                          value={pointEntry()[1].value}
                          onCommit={(value) => {
                            if (Number.isFinite(value)) {
                              update(index, (target) => {
                                const item = target.points[pointIndex()];
                                if (item) {
                                  item.value = Math.max(min(), Math.min(max(), value));
                                }
                              });
                            }
                          }}
                        />
                        <span class="unit">{definition()?.unit}</span>
                        <button
                          type="button"
                          class="icon-button danger"
                          aria-label={`Remove point ${pointIndex() + 1}`}
                          title="Remove this point from the movement"
                          onClick={() => {
                            update(index, (target) => {
                              target.points.splice(pointIndex(), 1);
                            });
                          }}
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    );
                  }}
                </Index>
              </div>
            </section>
          );
        }}
      </Index>
    </section>
  );
};

// Automations process instrument, channel or Song output through independent effect chains
// without modifying instrument properties or Quick Effects.
export const AutomationPanel = (props: AutomationPanelProps): JSX.Element => {
  const tracks = createMemo(() => props.song.channels.filter((row) => row.kind === "track"));
  const selected = createMemo(() =>
    tracks().find((row) => row.id === props.channel.target.channelId),
  );
  const edit = props.onEdit;
  const preview = props.onPreview;
  return (
    <section class="instrument-panel" aria-label="Automation Settings">
      <h2>AUTOMATION SETTINGS</h2>
      <SelectControl
        label="Target"
        tooltip="Choose which sound the automation affects"
        value={props.channel.target.kind}
        options={[
          {
            value: "instrument",
            label: "Instrument",
          },
          {
            value: "channel",
            label: "Channel",
          },
          {
            value: "song",
            label: "Song",
          },
        ]}
        onChange={(value) => {
          edit((target) => {
            if (value === "song") {
              target.target = {
                kind: "song",
              };
            } else if (value === "channel") {
              target.target = {
                kind: "channel",
                channelId: tracks()[0]?.id ?? "",
              };
            } else {
              target.target = {
                kind: "instrument",
                channelId: tracks()[0]?.id ?? "",
                instrumentId: tracks()[0]?.instruments[0]?.id ?? "",
              };
            }
            Object.values(target.patterns).forEach((pattern) => {
              pattern.lanes.forEach((lane) => {
                if (value !== "song" && (lane.effectId === undefined || lane.effectId === "")) {
                  lane.enabled = false;
                }
              });
            });
          });
        }}
      />
      {props.channel.target.kind !== "song" && (
        <SelectControl
          label="Track"
          tooltip="Choose the track affected by automation"
          value={props.channel.target.channelId ?? ""}
          options={[
            ...(selected()
              ? []
              : [
                  {
                    value: props.channel.target.channelId ?? "",
                    label: "Disconnected target",
                  },
                ]),
            ...tracks().map((row) => ({
              value: row.id,
              label: row.name,
            })),
          ]}
          onChange={(value) => {
            edit((target) => {
              target.target.channelId = value;
              if (target.target.kind === "instrument") {
                target.target.instrumentId =
                  tracks().find((row) => row.id === value)?.instruments[0]?.id ?? "";
              }
            });
          }}
        />
      )}
      {props.channel.target.kind === "instrument" && selected() ? (
        <SelectControl
          label="Instrument"
          tooltip="Choose the instrument affected by automation"
          value={props.channel.target.instrumentId ?? ""}
          options={(selected()?.instruments ?? []).map((instrument, index) => ({
            value: instrument.id,
            label: `${index + 1}. ${instrument.preset || instrument.type}`,
          }))}
          onChange={(value) => {
            edit((target) => {
              target.target.instrumentId = value;
            });
          }}
        />
      ) : null}
      <EffectChain
        effects={props.channel.effects}
        copiedEffect={props.copiedEffect}
        onCopyEffect={props.onCopyEffect}
        onPreview={(effects) => {
          preview(
            effects
              ? (target): void => {
                  const before = target.effects.map((effect) => ({ ...effect }));
                  effects(target.effects);
                  remapFilterBindings(target, before);
                }
              : null,
          );
        }}
        onEdit={(effects) => {
          edit((target) => {
            const before = target.effects.map((effect) => ({ ...effect }));
            effects(target.effects);
            remapFilterBindings(target, before);
            const ids = new Set(target.effects.map((effect) => effect.id));
            Object.values(target.patterns).forEach((pattern) => {
              pattern.lanes.forEach((lane) => {
                if (
                  lane.effectId !== undefined &&
                  lane.effectId !== "" &&
                  !ids.has(lane.effectId)
                ) {
                  lane.enabled = false;
                }
              });
            });
          });
        }}
      />
      <AutomationEditor
        channel={props.channel}
        song={props.song}
        bar={props.bar}
        onEdit={edit}
        onPreview={preview}
      />
    </section>
  );
};
