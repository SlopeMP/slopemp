import { createEffect, on, onCleanup, onMount } from "solid-js";
import type { JSX } from "solid-js";

import { focusDialogSearch } from "./category-browser";

export type ModalDialogProps = {
  readonly label: string;
  readonly class?: string;
  readonly focusKey?: unknown;
  readonly onDismiss: () => void;
  readonly initialFocus?: (dialog: HTMLDialogElement) => void;
  readonly restoreFocus?: () => void;
  readonly onKeyDown?: (event: KeyboardEvent, dialog: HTMLDialogElement) => void;
  readonly children: JSX.Element;
};

const openDialogs: HTMLDialogElement[] = [];
const focusableElements = (dialog: HTMLDialogElement): HTMLElement[] =>
  Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.getClientRects().length > 0);

export const ModalDialog = (props: ModalDialogProps): JSX.Element => {
  let dialog: HTMLDialogElement | null = null;
  onMount(() => {
    if (!dialog) {
      return;
    }
    const current = dialog;
    const previous = document.activeElement;
    openDialogs.push(current);
    const key = (event: KeyboardEvent): void => {
      if (openDialogs.at(-1) !== current) {
        return;
      }
      props.onKeyDown?.(event, current);
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        props.onDismiss();
      } else if (event.key === "Tab" && !event.defaultPrevented) {
        const controls = focusableElements(current);
        const [first] = controls;
        const last = controls.at(-1);
        const outside = !controls.includes(
          document.activeElement instanceof HTMLElement ? document.activeElement : current,
        );
        if (event.shiftKey && (outside || document.activeElement === first)) {
          event.preventDefault();
          (last ?? current).focus();
        } else if (!event.shiftKey && (outside || document.activeElement === last)) {
          event.preventDefault();
          (first ?? current).focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    onCleanup(() => {
      document.removeEventListener("keydown", key);
      const index = openDialogs.indexOf(current);
      if (index !== -1) {
        openDialogs.splice(index, 1);
      }
      if (props.restoreFocus) {
        props.restoreFocus();
      } else if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    });
  });
  createEffect(
    on(
      () => props.focusKey,
      () => {
        if (!dialog) {
          return;
        }
        if (props.initialFocus) {
          props.initialFocus(dialog);
        } else if (!focusDialogSearch(dialog)) {
          (
            dialog.querySelector<HTMLElement>("[autofocus]") ??
            focusableElements(dialog)[0] ??
            dialog
          ).focus();
        }
      },
    ),
  );
  return (
    <div
      class="modal-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          props.onDismiss();
        }
      }}
    >
      <dialog
        open
        ref={(element) => {
          dialog = element;
        }}
        class={props.class === undefined || props.class === "" ? "dialog" : `dialog ${props.class}`}
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
      >
        {props.children}
      </dialog>
    </div>
  );
};
