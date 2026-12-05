import { createEffect, createMemo, createSignal, Index } from "solid-js";
import type { JSX } from "solid-js";

import { getAudioResourceInfo } from "../audio";
import {
  NumericControl,
  SelectControl,
  selectValueRef,
  SelectWrap,
  ToggleControl,
} from "../editors";
import { Icon } from "../icons";
import { CHIP_WAVES } from "../instruments";
import type { Instrument } from "../instruments";
import type { AssetView } from "../resource-identity";
import { resourceCacheKey } from "../resource-identity";
import type { InstrumentRecipe } from "./types";

type SampleLoopKey = "loopEnd" | "loopStart" | "sampleStart";
const SampleLoopGraph = (props: {
  readonly waveform: number[];
  readonly frames: number;
  readonly start: number;
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly onChange: (key: SampleLoopKey, value: number) => void;
}): JSX.Element => {
  const [draft, setDraft] = createSignal<{
    key: SampleLoopKey;
    value: number;
  } | null>(null);
  let gesture: SampleLoopKey | null = null;
  const handles = createMemo(
    (): Array<{ key: SampleLoopKey; value: number; label: string; color: string }> => [
      {
        key: "sampleStart",
        value: props.start,
        label: "Start",
        color: "var(--amber-accent)",
      },
      {
        key: "loopStart",
        value: props.loopStart,
        label: "Loop start",
        color: "var(--graph-stroke)",
      },
      {
        key: "loopEnd",
        value: props.loopEnd,
        label: "Loop end",
        color: "#a1c2df",
      },
    ],
  );
  const move = (
    event: PointerEvent & {
      currentTarget: SVGSVGElement;
    },
  ): void => {
    if (gesture === null) {
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    let value = Math.round(
      Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * props.frames,
    );
    if (gesture === "loopStart") {
      value = Math.min(props.loopEnd - 1, value);
    } else if (gesture === "loopEnd") {
      value = Math.max(props.loopStart + 1, value);
    } else {
      value = Math.min(props.frames - 1, value);
    }
    setDraft({
      key: gesture,
      value,
    });
  };
  return (
    <svg
      class="mini-graph"
      role="application"
      aria-label="Sample waveform and loop handles"
      viewBox="0 0 320 100"
      preserveAspectRatio="none"
      style={{
        height: "100px",
        "touch-action": "none",
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const box = event.currentTarget.getBoundingClientRect();
        const frame = ((event.clientX - box.left) / box.width) * props.frames;
        gesture =
          [...handles()].sort((a, b) => Math.abs(a.value - frame) - Math.abs(b.value - frame))[0]
            ?.key ?? "sampleStart";
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={() => {
        const currentDraft = draft();
        if (currentDraft) {
          props.onChange(currentDraft.key, currentDraft.value);
        }
        gesture = null;
        setDraft(null);
      }}
      onPointerCancel={() => {
        gesture = null;
        setDraft(null);
      }}
    >
      <title>Choose the sample start and repeating section</title>
      <rect
        x={(props.loopStart / props.frames) * 320}
        width={((props.loopEnd - props.loopStart) / props.frames) * 320}
        y={0}
        height={100}
        fill="var(--graph-fill)"
      />
      <line x1={0} x2={320} y1={50} y2={50} stroke="var(--graph-grid)" />
      <polyline
        points={props.waveform
          .map(
            (value, index) =>
              `${(index / Math.max(1, props.waveform.length - 1)) * 320},${50 - value * 40}`,
          )
          .join(" ")}
        fill="none"
        stroke="var(--graph-stroke)"
      />
      <Index each={handles()}>
        {(handle) => {
          const value = createMemo(() =>
            draft()?.key === handle().key ? (draft()?.value ?? handle().value) : handle().value,
          );
          const x = createMemo(() => (value() / props.frames) * 320);
          return (
            <g>
              <line x1={x()} x2={x()} y1={0} y2={100} stroke={handle().color} stroke-width={2} />
              <text
                x={Math.max(4, Math.min(280, x() + 3))}
                y={
                  {
                    sampleStart: 14,
                    loopStart: 28,
                    loopEnd: 42,
                  }[handle().key]
                }
                fill={handle().color}
                font-size="9"
              >
                {handle().label}
              </text>
            </g>
          );
        }}
      </Index>
    </svg>
  );
};
export const SoundFontEditor = (props: {
  readonly instrument: Instrument;
  readonly assets: readonly AssetView[];
  readonly onEdit: InstrumentRecipe;
  readonly onAddAssets: () => void;
}): JSX.Element => {
  const [file, setFile] = createSignal(props.instrument.resourceId);
  createEffect(() => {
    setFile(props.instrument.resourceId);
  });
  const fonts = createMemo(() => props.assets.filter((resource) => resource.type === "soundfont"));
  const resource = createMemo(() => fonts().find((entry) => entry.id === file()));
  const presets = createMemo(() => resource()?.presets ?? []);
  const unresolved = createMemo(() => resource()?.status !== "ready");
  return (
    <>
      <SelectControl
        label="SoundFont"
        tooltip="Choose a collection of instrument sounds"
        value={file()}
        options={[
          ...(resource()
            ? []
            : [
                {
                  value: file(),
                  label: file() ? "Unresolved SoundFont" : "Choose SoundFont",
                },
              ]),
          ...fonts().map((entry) => ({
            value: entry.id,
            label: `${entry.name}${entry.status === "ready" ? "" : " (unresolved)"}`,
          })),
          {
            value: "add",
            label: "Add Assets",
          },
        ]}
        onChange={(value) => {
          if (value === "add") {
            props.onAddAssets();
          } else {
            setFile(value);
          }
        }}
      />
      <SelectControl
        label="Instrument"
        tooltip="Choose the instrument sound from this collection"
        value={
          file() === props.instrument.resourceId
            ? `${props.instrument.bank}:${props.instrument.program}`
            : ""
        }
        options={[
          {
            value: "",
            label: "Choose preset",
          },
          ...presets().map((preset) => ({
            label: preset.name,
            value: `${preset.bank}:${preset.program}`,
          })),
        ]}
        disabled={unresolved()}
        onChange={(value) => {
          const preset = presets().find((item) => `${item.bank}:${item.program}` === value);
          if (preset && resource()) {
            props.onEdit((target) => {
              target.resourceId = resource()?.id ?? file();
              target.bank = preset.bank;
              target.program = preset.program;
              target.name = preset.name;
            });
          }
        }}
      />
      <ToggleControl
        label="Preset effects"
        tooltip="Include the preset's chorus and reverb"
        value={props.instrument.presetEffects}
        onChange={(value) => {
          props.onEdit((target) => {
            target.presetEffects = value;
          });
        }}
      />
    </>
  );
};
export const ChipSampleEditor = (props: {
  readonly instrument: Instrument;
  readonly assets: readonly AssetView[];
  readonly onEdit: InstrumentRecipe;
  readonly onAddAssets: () => void;
}): JSX.Element => {
  const [advanced, setAdvanced] = createSignal(false);
  const samples = createMemo(() => props.assets.filter((entry) => entry.type === "audio"));
  const resource = createMemo(() =>
    samples().find((entry) => entry.id === props.instrument.resourceId),
  );
  const sample = createMemo(() => Boolean(props.instrument.resourceId));
  const waveValue = (): string =>
    sample() ? `sample:${props.instrument.resourceId}` : props.instrument.wave;
  const audioInfo = createMemo(() => {
    const asset = resource();
    return asset?.status === "ready" ? getAudioResourceInfo(resourceCacheKey(asset)) : undefined;
  });
  const frames = createMemo(() => audioInfo()?.frames ?? resource()?.frames ?? 44_100);
  const start = createMemo(() => props.instrument.sampleStart ?? resource()?.start ?? 0);
  const loopStart = createMemo(() => props.instrument.loopStart ?? resource()?.loopStart ?? 0);
  const loopEnd = createMemo(() => props.instrument.loopEnd ?? resource()?.loopEnd ?? frames());
  return (
    <>
      <div class="setting-row">
        <span title="Choose the character of the sound">Wave</span>
        <SelectWrap>
          <select
            class="control"
            aria-label="Wave"
            title="Choose the character of the sound"
            ref={selectValueRef(waveValue, samples)}
            onChange={(event) => {
              const select = event.currentTarget;
              const { value } = select;
              if (value === "add") {
                select.value = waveValue();
                props.onAddAssets();
              } else if (value.startsWith("sample:")) {
                const selected = samples().find((entry) => entry.id === value.slice(7));
                if (selected?.status !== "ready") {
                  select.value = waveValue();
                  return;
                }
                props.onEdit((target) => {
                  target.resourceId = selected.id;
                  target.rootKey = selected.rootKey ?? 60;
                  target.sampleStart = selected.start ?? 0;
                  target.loopStart = selected.loopStart ?? 0;
                  target.loopEnd = selected.loopEnd ?? selected.frames ?? frames();
                  target.loopMode = selected.mode ?? "Loop";
                  target.backwards = selected.backwards ?? false;
                });
              } else {
                props.onEdit((target) => {
                  target.resourceId = "";
                  target.wave = value;
                });
              }
            }}
          >
            <optgroup label="Factory waves">
              <Index each={CHIP_WAVES}>{(wave) => <option>{wave()}</option>}</Index>
            </optgroup>
            <optgroup label="Samples">
              {sample() && !resource() ? (
                <option value={`sample:${props.instrument.resourceId}`}>Unresolved sample</option>
              ) : null}
              <Index each={samples()}>
                {(entry) => (
                  <option value={`sample:${entry().id}`} disabled={entry().status !== "ready"}>
                    {entry().name}
                    {entry().status === "ready" ? "" : " (unresolved)"}
                  </option>
                )}
              </Index>
            </optgroup>
            <option value="add">Add Assets</option>
          </select>
        </SelectWrap>
      </div>
      {sample() ? (
        <>
          <button
            type="button"
            class="control wide toggle-button"
            aria-pressed={advanced()}
            title="Adjust the sample start and repeating section"
            onClick={() => {
              setAdvanced(!advanced());
            }}
          >
            <Icon name="repeat" leading />
            Advanced Loop Controls
          </button>
          {advanced() ? (
            <section class="sample-controls">
              <h4>{resource()?.name ?? "Missing sample"}</h4>
              <SampleLoopGraph
                frames={frames()}
                waveform={audioInfo()?.waveform ?? []}
                start={start()}
                loopStart={loopStart()}
                loopEnd={loopEnd()}
                onChange={(key, value) => {
                  props.onEdit((target) => {
                    target[key] = value;
                  });
                }}
              />
              <NumericControl
                label="Root MIDI key"
                tooltip="Set the sample's original pitch"
                value={props.instrument.rootKey ?? resource()?.rootKey ?? 60}
                min={0}
                max={127}
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.rootKey = value;
                  });
                }}
              />
              <NumericControl
                label="Start frame"
                tooltip="Choose where sample playback starts"
                value={start()}
                min={0}
                max={Math.max(0, frames() - 1)}
                unit="frames"
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.sampleStart = value;
                  });
                }}
              />
              <NumericControl
                label="Loop start"
                tooltip="Choose where the repeating section starts"
                value={loopStart()}
                min={0}
                max={Math.max(0, loopEnd() - 1)}
                unit="frames"
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.loopStart = value;
                  });
                }}
              />
              <NumericControl
                label="Loop end"
                tooltip="Choose where the repeating section ends"
                value={loopEnd()}
                min={loopStart() + 1}
                max={frames()}
                unit="frames"
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.loopEnd = value;
                  });
                }}
              />
              <SelectControl
                label="Playback mode"
                tooltip="Choose how the sample repeats"
                value={
                  typeof props.instrument.loopMode === "string"
                    ? props.instrument.loopMode
                    : (resource()?.mode ?? "Loop")
                }
                options={["Loop", "Ping-Pong", "Play Once", "Play Loop Once"]}
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.loopMode = value;
                  });
                }}
              />
              <ToggleControl
                label="Backwards"
                tooltip="Play the sample in reverse"
                value={props.instrument.backwards ?? resource()?.backwards ?? false}
                onChange={(value) => {
                  props.onEdit((target) => {
                    target.backwards = value;
                  });
                }}
              />
            </section>
          ) : null}
        </>
      ) : null}
    </>
  );
};
