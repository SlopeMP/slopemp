import { createSignal, Index, Show } from "solid-js";
import type { JSX } from "solid-js";

import { CategoryBrowser } from "../category-browser";
import { FilterEditor, NumericControl, SelectControl } from "../editors";
import { effectFilterPoints, remapFilterParameter, setEffectFilterPoints } from "../filters";
import { Icon } from "../icons";
import { effectTooltip } from "../instrument-tooltips";
import {
  createEffect as createInstrumentEffect,
  EFFECT_GROUPS,
  EFFECT_PARAMETERS,
} from "../instruments";
import type { Effect, Envelope } from "../instruments";
import { ModalDialog } from "../modal-dialog";
import type { Channel } from "../model";
import { uniqueId } from "./types";
import type { EffectClipboardProps } from "./types";

const EffectPicker = (props: { readonly onChoose: (name: string) => void }): JSX.Element => {
  const [open, setOpen] = createSignal(false);
  const categories = Object.entries(EFFECT_GROUPS).map(([title, names]) => ({
    title,
    items: names.map((name) => ({
      label: name,
      render: (): JSX.Element => (
        <button
          type="button"
          class="control"
          onClick={() => {
            props.onChoose(name);
          }}
        >
          {name}
        </button>
      ),
    })),
  }));
  return (
    <>
      <button
        type="button"
        class="control"
        aria-label="Add Effect"
        title="Add another way to shape the sound"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Icon name="plus" />
      </button>
      <Show when={open()}>
        <ModalDialog
          label="Add Effect"
          onDismiss={() => {
            setOpen(false);
          }}
        >
          <div class="dialog-heading">
            <h2>Add Effect</h2>
            <button
              type="button"
              class="icon-button"
              aria-label="Close dialog"
              title="Return to the editor"
              onClick={() => {
                setOpen(false);
              }}
            >
              <Icon name="x" />
            </button>
          </div>
          <CategoryBrowser label="Effect categories" filterTabs categories={categories} />
          <div class="dialog-actions">
            <button
              type="button"
              class="control accent"
              onClick={() => {
                setOpen(false);
              }}
            >
              <Icon name="check" leading />
              Done
            </button>
          </div>
        </ModalDialog>
      </Show>
    </>
  );
};
export const remapFilterBindings = (
  owner: {
    effects: Effect[];
    envelopes?: Envelope[];
    patterns?: Channel["patterns"];
  },
  previousEffects: readonly Effect[],
): void => {
  if (!previousEffects.some((effect) => effect.type === "EQ")) {
    return;
  }
  const remap = (effectId: string, parameter: string): string | undefined => {
    const previous = previousEffects.find((effect) => effect.id === effectId);
    const next = owner.effects.find((effect) => effect.id === effectId);
    return previous && next ? remapFilterParameter(previous, next, parameter) : parameter;
  };
  if (owner.envelopes) {
    owner.envelopes.forEach((envelope: Envelope) => {
      const [prefix, effectId, parameter] = envelope.target.split(":");
      if (
        prefix !== "effect" ||
        effectId === undefined ||
        effectId === "" ||
        parameter === undefined ||
        parameter === ""
      ) {
        return;
      }
      const next = remap(effectId, parameter);
      if (next === undefined) {
        envelope.enabled = false;
        envelope.target = `effect:${effectId}:removed-${parameter}`;
      } else {
        envelope.target = `effect:${effectId}:${next}`;
      }
    });
  }
  if (owner.patterns) {
    Object.values(owner.patterns).forEach((pattern) => {
      pattern.lanes.forEach((lane) => {
        if (lane.effectId === undefined || lane.effectId === "") {
          return;
        }
        const next = remap(lane.effectId, lane.target);
        if (next === undefined) {
          lane.enabled = false;
          lane.target = `removed-${lane.target}`;
        } else {
          lane.target = next;
        }
      });
    });
  }
};
export const EffectChain = (
  props: EffectClipboardProps & {
    readonly effects: Effect[];
    readonly onEdit: (recipe: (effects: Effect[]) => void) => void;
    readonly onPreview: (recipe: ((effects: Effect[]) => void) | null) => void;
  },
): JSX.Element => {
  const [drag, setDrag] = createSignal<{ index: number; slot: number } | null>(null);
  let pointer: { id: number; index: number; startY: number; header: HTMLDivElement } | null = null;
  const move = (event: PointerEvent): void => {
    if (pointer?.id !== event.pointerId) {
      return;
    }
    if (!drag() && Math.abs(event.clientY - pointer.startY) < 5) {
      return;
    }
    const cards = Array.from(pointer.header.parentElement?.parentElement?.children ?? []);
    const slot = cards.findIndex((card) => {
      const bounds = card.getBoundingClientRect();
      return event.clientY < bounds.top + bounds.height / 2;
    });
    setDrag({ index: pointer.index, slot: slot === -1 ? cards.length : slot });
  };
  const finish = (event: PointerEvent, cancel = false): void => {
    if (pointer?.id !== event.pointerId) {
      return;
    }
    const current = drag();
    const { header } = pointer;
    pointer = null;
    setDrag(null);
    if (header.hasPointerCapture(event.pointerId)) {
      header.releasePointerCapture(event.pointerId);
    }
    if (!current || cancel) {
      return;
    }
    const destination = current.slot > current.index ? current.slot - 1 : current.slot;
    if (destination === current.index) {
      return;
    }
    props.onEdit((effects) => {
      const [effect] = effects.splice(current.index, 1);
      if (effect) {
        effects.splice(destination, 0, effect);
      }
    });
  };
  const update = (index: number, recipe: (effect: Effect) => void): void => {
    props.onEdit((effects) => {
      const effect = effects[index];
      if (effect) {
        recipe(effect);
      }
    });
  };
  return (
    <section class="effects-section" aria-label="Effects chain">
      <div class="section-heading">
        <h3>Effects</h3>
        <div class="effect-chain-actions">
          <button
            type="button"
            class="control"
            aria-label="Paste Effect"
            title="Append the copied effect to this chain"
            disabled={!props.copiedEffect}
            onClick={() => {
              const effect = props.copiedEffect;
              if (effect) {
                props.onEdit((effects) => {
                  effects.push({ ...structuredClone(effect), id: uniqueId() });
                });
              }
            }}
          >
            <Icon name="clipboard" />
          </button>
          <EffectPicker
            onChoose={(name) => {
              props.onEdit((effects) => {
                effects.push(createInstrumentEffect(name));
              });
            }}
          />
        </div>
      </div>
      {props.effects.length > 0 && (
        <div class="effects-flow">
          <Index each={props.effects}>
            {(effect, index) => (
              <section
                class="effect-card"
                classList={{
                  "effect-dragging": drag()?.index === index,
                  "effect-drop-before": drag()?.slot === index,
                  "effect-drop-after":
                    drag()?.slot === props.effects.length && index === props.effects.length - 1,
                }}
              >
                <div
                  class="effect-heading effect-drag-handle"
                  onPointerDown={(event) => {
                    if (
                      event.button !== 0 ||
                      (event.target instanceof Element && event.target.closest("button"))
                    ) {
                      return;
                    }
                    event.preventDefault();
                    pointer = {
                      id: event.pointerId,
                      index,
                      startY: event.clientY,
                      header: event.currentTarget,
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={move}
                  onPointerUp={(event) => {
                    finish(event);
                  }}
                  onPointerCancel={(event) => {
                    finish(event, true);
                  }}
                  onLostPointerCapture={(event) => {
                    finish(event, true);
                  }}
                >
                  <Icon name="grip-vertical" />
                  <h4>{effect().type}</h4>
                  <button
                    type="button"
                    class="icon-button toggle-button"
                    aria-label={`Bypass ${effect().type} ${index + 1}`}
                    title="Hear the sound with or without this effect"
                    aria-pressed={!effect().enabled}
                    onClick={() => {
                      update(index, (target) => {
                        target.enabled = !target.enabled;
                      });
                    }}
                  >
                    <Icon name={effect().enabled ? "volume" : "volume-off"} />
                  </button>
                  <button
                    type="button"
                    class="icon-button"
                    aria-label={`Copy ${effect().type}`}
                    title="Copy this effect to the clipboard"
                    onClick={() => {
                      props.onCopyEffect(effect());
                    }}
                  >
                    <Icon name="clipboard-copy" />
                  </button>
                  <button
                    type="button"
                    class="icon-button danger"
                    aria-label={`Remove ${effect().type}`}
                    title="Remove this effect from the sound"
                    onClick={() => {
                      props.onEdit((effects) => {
                        effects.splice(index, 1);
                      });
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
                {effect().type === "EQ" && (
                  <FilterEditor
                    points={effectFilterPoints(effect())}
                    onPreview={(points) => {
                      if (points === null) {
                        props.onPreview(null);
                        return;
                      }
                      props.onPreview((effects) => {
                        const target = effects[index];
                        if (target) {
                          setEffectFilterPoints(target, points);
                        }
                      });
                    }}
                    onChange={(points) => {
                      update(index, (target) => {
                        setEffectFilterPoints(target, points);
                      });
                    }}
                  />
                )}
                {effect().type !== "Monoize" && effect().type !== "EQ" && (
                  <Index each={EFFECT_PARAMETERS[effect().type] ?? []}>
                    {(parameter) => (
                      <>
                        {parameter().options ? (
                          <SelectControl
                            label={parameter().label}
                            tooltip={effectTooltip(effect().type, parameter().key)}
                            value={String(
                              effect().parameters[parameter().key] ??
                                parameter().options?.[parameter().value],
                            )}
                            options={parameter().options ?? []}
                            onChange={(value) => {
                              update(index, (target) => {
                                target.parameters[parameter().key] = value;
                              });
                            }}
                          />
                        ) : (
                          <NumericControl
                            label={parameter().label}
                            tooltip={effectTooltip(effect().type, parameter().key)}
                            value={Number(
                              effect().parameters[parameter().key] ?? parameter().value,
                            )}
                            min={parameter().min}
                            max={parameter().max}
                            step={parameter().step}
                            unit={
                              parameter().key === "time" &&
                              effect().parameters["timeBasis"] === "Beats"
                                ? "beats"
                                : parameter().unit
                            }
                            onPreview={(value) => {
                              if (value === null) {
                                props.onPreview(null);
                                return;
                              }
                              props.onPreview((effects) => {
                                const target = effects[index];
                                if (target) {
                                  target.parameters[parameter().key] = value;
                                }
                              });
                            }}
                            onChange={(value) => {
                              update(index, (target) => {
                                target.parameters[parameter().key] = value;
                              });
                            }}
                          />
                        )}
                      </>
                    )}
                  </Index>
                )}
                {["Auto Pan", "3D Panning"].includes(effect().type) && (
                  <SelectControl
                    label="Mode"
                    tooltip="How the effect treats the stereo image"
                    value={String(effect().parameters["mode"] ?? "Stereo")}
                    options={["Stereo", "Split Stereo", "Mono"]}
                    onChange={(value) => {
                      update(index, (target) => {
                        target.parameters["mode"] = value;
                      });
                    }}
                  />
                )}
              </section>
            )}
          </Index>
        </div>
      )}
    </section>
  );
};
