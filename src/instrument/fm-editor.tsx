import { createEffect, createMemo, createSignal, Index, on } from "solid-js";
import type { JSX } from "solid-js";

import {
  DrawingEditor,
  NumericControl,
  SelectControl,
  SelectWrap,
  ToggleControl,
} from "../editors";
import { Icon } from "../icons";
import { operatorTooltips } from "../instrument-tooltips";
import { createFMOperator, FM_WAVES, validFMGraph } from "../instruments";
import type { FMOperator, Instrument } from "../instruments";
import type { InstrumentPreview, InstrumentRecipe } from "./types";

type FMNumericKey =
  | "amplitude"
  | "coarse"
  | "fine"
  | "offset"
  | "pan"
  | "phase"
  | "pulseWidth"
  | "ratio"
  | "stereoDetune"
  | "stereoPhase";
const fmNumericControls: ReadonlyArray<
  readonly [string, FMNumericKey, number, number, number, string, number]
> = [
  ["Amplitude", "amplitude", 0, 100, 1, "%", 100],
  ["Ratio", "ratio", 0, 100, 0.01, "", 1],
  ["Offset", "offset", -20_000, 20_000, 0.1, "Hz", 1],
  ["Coarse", "coarse", -48, 48, 1, "semitones", 1],
  ["Fine", "fine", -100, 100, 1, "cents", 1],
  ["Phase", "phase", 0, 360, 1, "°", 1],
  ["Pan", "pan", -100, 100, 1, "%", 100],
  ["Stereo phase", "stereoPhase", -180, 180, 1, "°", 1],
  ["Stereo detune", "stereoDetune", -100, 100, 1, "cents", 1],
];
const FMOperatorEditor = (props: {
  readonly operator: FMOperator;
  readonly index: number;
  readonly lastCarrier: boolean;
  readonly onEdit: InstrumentRecipe;
  readonly onPreview: InstrumentPreview;
}): JSX.Element => {
  const edit = (recipe: (operator: FMOperator) => void): void => {
    props.onEdit((target) => {
      const row = target.operators.find((item) => item.id === props.operator.id);
      if (row) {
        recipe(row);
      }
    });
  };
  const numeric = ([
    label,
    key,
    min,
    max,
    step,
    unit,
    scale,
  ]: (typeof fmNumericControls)[number]): JSX.Element => (
    <NumericControl
      label={label}
      tooltip={operatorTooltips[key] ?? "Shape this voice"}
      value={props.operator[key] * scale}
      min={min}
      max={max}
      step={step}
      unit={unit}
      onPreview={(value) => {
        props.onPreview(
          value === null
            ? null
            : (target): void => {
                const row = target.operators.find((item) => item.id === props.operator.id);
                if (row) {
                  row[key] = value / scale;
                }
              },
        );
      }}
      onChange={(value) => {
        edit((row) => {
          row[key] = value / scale;
        });
      }}
    />
  );
  return (
    <section class="operator-row effect-card" aria-label={`Operator ${props.index + 1}`}>
      <div class="section-heading">
        <h4>Operator {props.index + 1}</h4>
        <label class="fm-carrier-toggle" title="Add this voice to the sound you hear">
          <span>Carrier</span>
          <input
            type="checkbox"
            class="switch"
            role="switch"
            aria-label={`Operator ${props.index + 1} carrier`}
            title="Add this voice to the sound you hear"
            checked={props.operator.carrier}
            aria-checked={props.operator.carrier}
            disabled={props.lastCarrier}
            onInput={(event) => {
              edit((row) => {
                row.carrier = event.target.checked;
              });
            }}
          />
        </label>
      </div>
      <div class="fm-wave-controls">
        <SelectControl
          label="Wave"
          tooltip="Choose the character of this voice"
          value={props.operator.wave}
          options={FM_WAVES}
          onChange={(value) => {
            edit((row) => {
              row.wave = value;
            });
          }}
        />
        {props.operator.wave === "pulse width" &&
          numeric(["Pulse Width", "pulseWidth", 1, 99, 0.1, "%", 100])}
        {props.operator.wave === "Custom" && (
          <DrawingEditor
            onPreview={(values) => {
              props.onPreview(
                values
                  ? (target): void => {
                      const row = target.operators.find((item) => item.id === props.operator.id);
                      if (row) {
                        row.customWave = values;
                      }
                    }
                  : null,
              );
            }}
            label={`Operator ${props.index + 1} Custom wave`}
            tooltip="Draw the character of this voice"
            values={props.operator.customWave}
            min={-24}
            max={24}
            integer
            mode="wave"
            onChange={(values) => {
              edit((row) => {
                row.customWave = values;
              });
            }}
          />
        )}
      </div>
      <div class="fm-operator-controls">{fmNumericControls.map(numeric)}</div>
      <ToggleControl
        label="Invert"
        tooltip="Change how this voice combines with the others"
        value={props.operator.invert}
        onChange={(value) => {
          edit((row) => {
            row.invert = value;
          });
        }}
      />
    </section>
  );
};
const fmNodeColor = (id: string, source: string, selected: string): string => {
  if (source === id) {
    return "#78511f";
  }
  if (selected === id) {
    return "#23434b";
  }
  return "#16212e";
};
export const FMEditor = (props: {
  readonly instrument: Instrument;
  readonly onEdit: (recipe: (instrument: Instrument) => void) => void;
  readonly onPreview: InstrumentPreview;
}): JSX.Element => {
  const [mode, setMode] = createSignal("Algorithm");
  const [selected, setSelected] = createSignal(props.instrument.operators[0]?.id ?? "");
  const [source, setSource] = createSignal("");
  const [status, setStatus] = createSignal("");
  const operators = createMemo(() => props.instrument.operators);
  createEffect(
    on(
      () => props.instrument.id,
      (): void => {
        setSource("");
        setStatus("");
        setSelected(operators()[0]?.id ?? "");
      },
    ),
  );
  createEffect((): void => {
    const currentOperators = operators();
    if (!currentOperators.some((operator) => operator.id === selected())) {
      setSelected(currentOperators[0]?.id ?? "");
    }
    if (source() !== "" && !currentOperators.some((operator) => operator.id === source())) {
      setSource("");
    }
  });
  const edges = createMemo(() =>
    mode() === "Feedback" ? props.instrument.feedback : props.instrument.connections,
  );
  const nodeX = (index: number): number => 24 + (index * 272) / Math.max(1, operators().length - 1);
  const addEdge = (destination: string): void => {
    if (!source()) {
      setSource(destination);
      setSelected(destination);
      return;
    }
    const key = mode() === "Feedback" ? "feedback" : "connections";
    const existing = props.instrument[key].findIndex(
      (edge) => edge.from === source() && edge.to === destination,
    );
    const next =
      existing !== -1
        ? props.instrument[key].filter((_, index) => index !== existing)
        : [
            ...props.instrument[key],
            {
              from: source(),
              to: destination,
            },
          ];
    if (key === "connections" && !validFMGraph(props.instrument.operators, next)) {
      setStatus("A modulation connection cannot form a cycle. Use Feedback for return routes.");
      setSource("");
      return;
    }
    setStatus("");
    props.onEdit((target) => {
      target[key] = next;
    });
    setSelected(destination);
    setSource("");
  };
  return (
    <section class="fm-editor">
      <div class="section-heading">
        <h3 title="Connect voices to change the tone">FM Routing</h3>
        <SelectWrap>
          <select
            class="control"
            aria-label="FM routing mode"
            title="Choose which voice connections to edit"
            value={mode()}
            onChange={(event) => {
              setMode(event.target.value);
              setSource("");
            }}
          >
            <option>Algorithm</option>
            <option>Feedback</option>
          </select>
        </SelectWrap>
      </div>
      <svg
        class="mini-graph fm-routing"
        viewBox="0 0 320 120"
        aria-label="FM routing canvas"
        style={{
          height: "120px",
        }}
      >
        <title>Connect voices to change the tone</title>
        <defs>
          <marker
            id={`arrow-${props.instrument.id}`}
            markerWidth="6"
            markerHeight="6"
            refX="5"
            refY="3"
            orient="auto"
          >
            <path d="M0 0 L6 3 L0 6" fill="var(--fm-route)" />
          </marker>
        </defs>
        <Index each={edges()}>
          {(edge, index) => {
            const from = createMemo(() =>
              operators().findIndex((operator) => operator.id === edge().from),
            );
            const to = createMemo(() =>
              operators().findIndex((operator) => operator.id === edge().to),
            );
            const x1 = createMemo(() => nodeX(from()));
            const x2 = createMemo(() => nodeX(to()));
            return (
              <path
                d={
                  from() === to()
                    ? `M${x1() - 8} 48 C${x1() - 40} 0 ${x1() + 40} 0 ${x1() + 8} 48`
                    : `M${x1()} 48 Q${(x1() + x2()) / 2} ${10 + (index % 3) * 10} ${x2()} 48`
                }
                stroke="var(--fm-route)"
                stroke-width={1.5}
                fill="none"
                marker-end={`url(#arrow-${props.instrument.id})`}
              />
            );
          }}
        </Index>
        <Index each={operators()}>
          {(operator, index) => (
            <g>
              <foreignObject x={nodeX(index) - 15} y={47} width={30} height={30}>
                <button
                  type="button"
                  class="fm-node"
                  aria-label={`Operator ${index + 1}${operator().carrier ? " carrier" : " modulator"}`}
                  title="Connect voices to change the tone"
                  onClick={() => {
                    addEdge(operator().id);
                  }}
                />
              </foreignObject>
              <circle
                cx={nodeX(index)}
                cy={62}
                r={15}
                fill={fmNodeColor(operator().id, source(), selected())}
                stroke={operator().carrier ? "var(--graph-stroke)" : "var(--fm-route)"}
                stroke-width={operator().carrier ? 3 : 1}
                pointer-events="none"
              />
              <text
                pointer-events="none"
                x={nodeX(index)}
                y={66}
                fill="var(--ink)"
                text-anchor="middle"
                font-size="12"
              >
                {index + 1}
              </text>
              {operator().carrier ? (
                <>
                  <line
                    x1={nodeX(index)}
                    x2={nodeX(index)}
                    y1={78}
                    y2={99}
                    stroke="var(--graph-stroke)"
                  />
                  <text
                    x={nodeX(index)}
                    y={113}
                    fill="var(--graph-stroke)"
                    text-anchor="middle"
                    font-size="9"
                  >
                    OUT
                  </text>
                </>
              ) : null}
            </g>
          )}
        </Index>
      </svg>
      {status() ? <output>{status()}</output> : null}
      <div class="button-row">
        <button
          title="Add another voice to shape the tone"
          type="button"
          class="control"
          disabled={operators().length >= 10}
          onClick={() => {
            const operator = {
              ...createFMOperator(),
              amplitude: 0,
              carrier: false,
            };
            props.onEdit((target) => {
              target.operators.push(operator);
            });
            setSelected(operator.id);
          }}
        >
          <Icon name="plus" leading />
          Add operator
        </button>
        <button
          title="Remove the selected voice from the sound"
          type="button"
          class="control danger"
          disabled={operators().length <= 1}
          onClick={() => {
            const id = operators().some((operator) => operator.id === selected())
              ? selected()
              : operators().at(-1)?.id;
            props.onEdit((target) => {
              target.operators = target.operators.filter((operator) => operator.id !== id);
              target.connections = target.connections.filter(
                (edge) => edge.from !== id && edge.to !== id,
              );
              target.feedback = target.feedback.filter(
                (edge) => edge.from !== id && edge.to !== id,
              );
              if (!target.operators.some((operator) => operator.carrier) && target.operators[0]) {
                target.operators[0].carrier = true;
              }
              target.envelopes.forEach((envelope) => {
                if (id !== undefined && id !== "" && envelope.target.includes(id)) {
                  envelope.enabled = false;
                }
              });
            });
            setSelected(operators().findLast((operator) => operator.id !== id)?.id ?? "");
            setSource("");
          }}
        >
          <Icon name="minus" leading />
          Remove operator
        </button>
      </div>
      <Index each={operators()}>
        {(operator, index) => (
          <FMOperatorEditor
            operator={operator()}
            index={index}
            lastCarrier={
              operator().carrier ? operators().filter((item) => item.carrier).length === 1 : false
            }
            onEdit={props.onEdit}
            onPreview={props.onPreview}
          />
        )}
      </Index>
      <NumericControl
        label="Phase Randomness"
        tooltip="Vary the tone at each note start"
        value={props.instrument.phaseRandomness * 100}
        min={0}
        max={100}
        unit="%"
        onPreview={(value) => {
          props.onPreview(
            value === null
              ? null
              : (target): void => {
                  target.phaseRandomness = value / 100;
                },
          );
        }}
        onChange={(value) => {
          props.onEdit((target) => {
            target.phaseRandomness = value / 100;
          });
        }}
      />
      <NumericControl
        label="Feedback Volume"
        tooltip="Add grit and complexity to the tone"
        value={props.instrument.feedbackVolume * 100}
        min={0}
        max={100}
        unit="%"
        onChange={(value) => {
          props.onEdit((target) => {
            target.feedbackVolume = value / 100;
          });
        }}
      />
    </section>
  );
};
