import type { EditorLockScope } from "@slopemp/song/protocol";
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

import type { BrowserHistory } from "../browser-history";
import type { Channel } from "../model";
import { MultiplayerClient } from "../multiplayer";
import type { MultiplayerEvent, MultiplayerState } from "../multiplayer";

type MultiplayerController = {
  client: MultiplayerClient;
  state: Accessor<MultiplayerState>;
  editorLocked: Accessor<boolean>;
  trackLocked: Accessor<boolean>;
  drawingScope: Accessor<EditorLockScope | undefined>;
  acquireDrawingLock: () => Promise<(() => void) | null>;
  connect: (address: string, password: string) => void;
  disconnect: () => void;
};
export const createMultiplayerController = (options: {
  readonly history: BrowserHistory;
  readonly channel: Accessor<Channel>;
  readonly bar: Accessor<number>;
  readonly revision: Accessor<number>;
  readonly selectedInstrumentIndex: Accessor<number>;
  readonly notify: (message: string) => void;
  readonly onJoined: () => void;
  readonly onReconciled: () => void;
  readonly onInterruptRecording: () => void;
}): MultiplayerController => {
  let joined = false;
  let receiveMultiplayer: ((state: MultiplayerState, event: MultiplayerEvent) => void) | null =
    null;
  const multiplayerClient = new MultiplayerClient((state, event) => {
    receiveMultiplayer?.(state, event);
  });
  const [multiplayer, setMultiplayer] = createSignal(multiplayerClient.state);
  receiveMultiplayer = (state, event): void => {
    setMultiplayer(state);
    if (state.status === "reconnecting" || state.recovering) {
      options.history.suspendPreview();
      options.onInterruptRecording();
    }
    if (event.type === "accepted" || event.type === "snapshot") {
      for (const id of event.rejected) {
        options.history.settle(id, false);
      }
    }
    if (state.song && state.editorId !== null && !joined) {
      joined = true;
      options.history.beginCollaboration(state.song, {
        editable: () => multiplayer().status === "connected" && !multiplayer().recovering,
        submit: (transaction, lock) => multiplayerClient.submit(transaction, lock),
        onError: options.notify,
      });
      options.onJoined();
    } else if (joined && state.status === "offline") {
      joined = false;
      options.history.endCollaboration(state.song ?? options.history.committedSong);
    } else if (joined && state.song) {
      if (event.type === "accepted") {
        const local = event.editorId === state.editorId;
        if (local) {
          options.history.settle(event.id, true);
        }
        options.history.reconcile(state.song, local ? [] : [event.transaction]);
      } else if (event.type === "snapshot") {
        for (const receipt of event.receipts) {
          options.history.settle(receipt.id, true);
        }
        options.history.reconcile(
          state.song,
          event.changes
            ?.filter(({ editorId }) => editorId !== state.editorId)
            .map(({ transaction }) => transaction) ?? null,
        );
        if (event.changes === null && state.error !== null) {
          options.notify(state.error);
        }
      } else {
        return;
      }
      options.onReconciled();
      options.history.saveCollaborativeSong();
    }
  };
  const editorLocked = createMemo(() => {
    const state = multiplayer();
    return state.status === "reconnecting" || state.status === "connecting" || state.recovering;
  });
  const trackLocked = createMemo(() =>
    multiplayer().locks.some(
      ({ editorId, scope }) =>
        editorId !== multiplayer().editorId &&
        scope.channelId === options.channel().id &&
        scope.editor === undefined,
    ),
  );
  const [drawingScope, setDrawingScope] = createSignal<EditorLockScope>();
  const [requestingDrawingLock, setRequestingDrawingLock] = createSignal(false);
  const acquireDrawingLock = async (): Promise<(() => void) | null> => {
    if (multiplayer().status === "offline") {
      return () => {
        // Offline drawings have no server lock to release.
      };
    }
    const target = options.channel().instruments[options.selectedInstrumentIndex()];
    if (!target || drawingScope() || requestingDrawingLock() || editorLocked()) {
      return null;
    }
    const scope = { channelId: options.channel().id, editor: `instrument:${target.id}` };
    setRequestingDrawingLock(true);
    const granted = await multiplayerClient.acquireLock(scope);
    setRequestingDrawingLock(false);
    if (!granted) {
      options.notify("This instrument is locked by another editor.");
      return null;
    }
    if (
      editorLocked() ||
      options.channel().id !== scope.channelId ||
      options.channel().instruments[options.selectedInstrumentIndex()]?.id !== target.id
    ) {
      multiplayerClient.releaseLock(scope);
      return null;
    }
    setDrawingScope(scope);
    return () => {
      setDrawingScope(undefined);
      multiplayerClient.releaseLock(scope);
    };
  };
  const connect = (address: string, password: string): void => {
    multiplayerClient.connect(address, password);
  };
  createEffect(() => {
    if (multiplayer().status === "connected") {
      options.revision();
      const track = options.history.committedSong.channels.find(
        (entry) => entry.id === options.channel().id,
      );
      if (track) {
        multiplayerClient.setSelection({
          channelId: track.id,
          bar: options.bar(),
          pattern: track.cells[options.bar()] ?? 0,
        });
      }
    }
  });
  onCleanup(() => {
    multiplayerClient.disconnect();
  });
  return {
    client: multiplayerClient,
    state: multiplayer,
    editorLocked,
    trackLocked,
    drawingScope,
    acquireDrawingLock,
    connect,
    disconnect: (): void => {
      multiplayerClient.disconnect();
    },
  };
};
