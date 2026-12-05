import { createMemo, createSignal, Index, Show } from "solid-js";
import type { JSX } from "solid-js";

import { FadeEditor, NumericControl, SelectControl, ToggleControl } from "./editors";
import { Icon } from "./icons";
import { EffectChain, remapFilterBindings } from "./instrument/effect-chain";
import { EnvelopeEditor } from "./instrument/envelope-editor";
import { SoundEditor } from "./instrument/sound-editor";
import { TypeDialog } from "./instrument/type-dialog";
import type { InstrumentPanelProps, InstrumentPreview } from "./instrument/types";
import { createInstrument, MAX_INSTRUMENT_VOLUME } from "./instruments";
import type { Instrument } from "./instruments";

const TrackName = (props: Pick<InstrumentPanelProps, "channel" | "onEdit">): JSX.Element => {
  const [editing, setEditing] = createSignal(false);
  let label: HTMLButtonElement | null = null;
  let originalName = "";
  const finish = (value?: string): void => {
    if (!editing()) {
      return;
    }
    setEditing(false);
    const name = value?.trim() ?? "";
    if (value !== originalName && name !== "" && name !== originalName) {
      props.onEdit((channel) => {
        channel.name = name;
      });
    }
  };
  return (
    <Show
      when={editing()}
      fallback={
        <button
          ref={(element) => {
            label = element;
          }}
          type="button"
          class="track-name"
          aria-label={`Rename track: ${props.channel.name || "Unnamed track"}`}
          title="Rename track"
          on:keydown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.stopPropagation();
            }
          }}
          onClick={() => {
            originalName = props.channel.name;
            setEditing(true);
          }}
        >
          {props.channel.name || "Unnamed track"}
        </button>
      }
    >
      <input
        ref={(element) => {
          queueMicrotask(() => {
            element.focus();
          });
        }}
        type="text"
        class="track-name-input"
        aria-label="Track name"
        value={originalName}
        onBlur={(event) => {
          finish(event.currentTarget.value);
        }}
        on:keydown={(event) => {
          if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          finish(event.key === "Enter" ? event.currentTarget.value : undefined);
          label?.focus();
        }}
      />
    </Show>
  );
};

// Always expose detailed controls for presets and custom sounds. Type opens grouped tabs;
// choosing a type/preset commits one edit, while browsing or cancelling preserves the sound.
const InstrumentControls = (
  props: InstrumentPanelProps & {
    readonly instrument: Instrument;
  },
): JSX.Element => {
  const [typeOpen, setTypeOpen] = createSignal(false);
  const index = (): number => props.selectedInstrument;
  const instrument = (): Instrument => props.instrument;
  const edit = (recipe: (instrument: Instrument) => void, keepPreset = false): void => {
    props.onEdit((channel) => {
      const target = channel.instruments[index()];
      if (!target) {
        return;
      }
      recipe(target);
      if (!keepPreset) {
        target.preset = "";
      }
    });
  };
  const preview = (recipe: Parameters<InstrumentPreview>[0], keepPreset = false): void => {
    props.onPreviewInstrument(
      index(),
      recipe
        ? (target): void => {
            recipe(target);
            if (!keepPreset) {
              target.preset = "";
            }
          }
        : null,
    );
  };
  const replace = (next: Instrument): void => {
    next.id = instrument().id;
    edit((target) => {
      Object.assign(target, next);
    }, true);
  };
  return (
    <section class="instrument-panel" aria-label="Instrument Settings">
      <Show when={props.channel.id} keyed>
        {(id) => (
          <TrackName
            channel={props.channel}
            onEdit={(recipe) => {
              props.onEdit((channel) => {
                if (channel.id === id) {
                  recipe(channel);
                }
              });
            }}
          />
        )}
      </Show>
      <div class="number-bar" aria-label="Instruments">
        <Index each={props.channel.instruments}>
          {(_, number) => (
            <button
              type="button"
              class="control toggle-button"
              aria-label={`Instrument ${number + 1}`}
              title="Choose the instrument to edit"
              aria-pressed={number === index()}
              onClick={() => {
                props.onSelectInstrument(number);
              }}
            >
              {number + 1}
            </button>
          )}
        </Index>
        <button
          type="button"
          class="control"
          aria-label="Remove instrument"
          title="Remove this instrument from the track"
          disabled={props.channel.instruments.length <= 1}
          onClick={() => {
            props.onEdit((channel) => {
              channel.instruments.splice(index(), 1);
            });
            props.onSelectInstrument(Math.max(0, index() - 1));
          }}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          class="control"
          aria-label="Add instrument"
          title="Add another instrument to this track"
          disabled={props.channel.instruments.length >= 4}
          onClick={() => {
            const nextIndex = props.channel.instruments.length;
            props.onEdit((channel) => {
              channel.instruments.push(createInstrument());
            });
            props.onSelectInstrument(nextIndex);
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
      <fieldset class="settings-group instrument-identity" aria-label="Instrument controls">
        <NumericControl
          label="Volume"
          tooltip="Volume of this instrument in the mix"
          value={Math.round(instrument().volume * 100)}
          min={0}
          max={MAX_INSTRUMENT_VOLUME * 100}
          unit="%"
          onPreview={(value) => {
            preview(
              value === null
                ? null
                : (target): void => {
                    target.volume = value / 100;
                  },
              true,
            );
          }}
          onChange={(value) => {
            edit((target) => {
              target.volume = value / 100;
            }, true);
          }}
        />
        <div class="setting-row">
          <span title="Choose the instrument sound">Type</span>
          <button
            type="button"
            class="control type-button"
            title="Choose the instrument sound"
            onClick={() => {
              setTypeOpen(true);
              props.onDialogChange(true);
            }}
          >
            {instrument().preset || instrument().type}
          </button>
        </div>
        {instrument().type !== "drumset" && (
          <FadeEditor
            onPreview={(values) => {
              preview(
                values
                  ? (target): void => {
                      Object.assign(target, values);
                    }
                  : null,
              );
            }}
            attack={instrument().attack}
            release={instrument().release}
            onChange={(attack, release) => {
              edit((target) => {
                target.attack = attack;
                target.release = release;
              });
            }}
          />
        )}
        <SelectControl
          label="Transition"
          tooltip="How consecutive notes connect"
          value={instrument().transition}
          options={["normal", "interrupt", "continue", "slide", "slide in pattern"]}
          onChange={(value) => {
            edit((target) => {
              target.transition = value;
            });
          }}
        />
        <SelectControl
          label="Chords"
          tooltip="Play chord notes together or in sequence"
          value={instrument().chords}
          options={[
            "simultaneous",
            "strum",
            "arpeggio",
            ...(["chip wave", "FM (n-op)", "harmonics", "Custom chip wave"].includes(
              instrument().type,
            )
              ? ["custom interval"]
              : []),
          ]}
          onChange={(value) => {
            edit((target) => {
              target.chords = value;
            });
          }}
        />
        {instrument().chords === "arpeggio" && (
          <>
            <NumericControl
              label="Arpeggio Speed"
              tooltip="Speed of the repeating chord notes"
              value={instrument().arpeggioSpeed}
              min={0}
              max={8}
              step={0.05}
              unit="×"
              onChange={(value) => {
                edit((target) => {
                  target.arpeggioSpeed = value;
                });
              }}
            />
            <ToggleControl
              label="Fast Two-Note"
              tooltip="Play two-note arpeggios twice as fast"
              value={instrument().fastTwoNote}
              onChange={(value) => {
                edit((target) => {
                  target.fastTwoNote = value;
                });
              }}
            />
          </>
        )}
      </fieldset>
      <SoundEditor
        instrument={instrument()}
        assets={props.assets}
        onEdit={edit}
        onPreview={preview}
        onAddAssets={props.onAddAssets}
      />
      <EffectChain
        effects={instrument().effects}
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
            const ids = new Set(target.effects.map((effect) => effect.id));
            target.envelopes.forEach((envelope) => {
              if (
                envelope.target.startsWith("effect:") &&
                !ids.has(envelope.target.split(":")[1] ?? "")
              ) {
                envelope.enabled = false;
              }
            });
            remapFilterBindings(target, before);
          });
        }}
      />
      <EnvelopeEditor
        instrument={instrument()}
        onEdit={(recipe) => {
          edit((target) => {
            recipe(target.envelopes);
          });
        }}
      />
      {typeOpen() ? (
        <TypeDialog
          instrument={instrument()}
          assets={props.assets}
          onClose={() => {
            setTypeOpen(false);
            props.onDialogChange(false);
          }}
          onChoose={(next) => {
            replace(next);
            setTypeOpen(false);
            props.onDialogChange(false);
          }}
          onCopy={() => {
            props.onCopyInstrument();
            setTypeOpen(false);
            props.onDialogChange(false);
          }}
          onPaste={() => {
            props.onPasteInstrument();
            setTypeOpen(false);
            props.onDialogChange(false);
          }}
        />
      ) : null}
    </section>
  );
};
export const InstrumentPanel = (props: InstrumentPanelProps): JSX.Element => {
  // Keep the controls' selection readable while Index disposes them on an automation row.
  const selection = createMemo(() => {
    const { channel } = props;
    const index = Math.min(props.selectedInstrument, channel.instruments.length - 1);
    const instrument = channel.instruments[index];
    return instrument ? [{ channel, index, instrument }] : [];
  });
  return (
    <Index
      each={selection()}
      fallback={
        <section class="instrument-panel">
          <p>No instrument selected.</p>
        </section>
      }
    >
      {(selected) => (
        <InstrumentControls
          {...props}
          channel={selected().channel}
          selectedInstrument={selected().index}
          instrument={selected().instrument}
        />
      )}
    </Index>
  );
};
