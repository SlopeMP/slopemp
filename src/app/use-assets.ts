import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

import { loadAsset } from "../asset-cache";
import { saveAssetFavorites } from "../asset-favorites";
import { AssetLoads } from "../asset-loads";
import { installAudioResourceAlias, removeAudioResource } from "../audio";
import type { Resource } from "../model";
import { assetView, resourceCacheKey } from "../resource-identity";
import type { AssetLoadResult, AssetLoadState, AssetView } from "../resource-identity";

type AssetController = {
  assets: Accessor<AssetView[]>;
  favorites: Accessor<Resource[]>;
  resourceLoads: AssetLoads;
  changeFavorites: (next: Resource[]) => Promise<void>;
  notifyAssets: (message: string) => void;
  installLoadedAssets: (loaded: ReadonlyMap<string, AssetLoadResult>) => void;
};
export const createAssetController = (options: {
  readonly resources: Accessor<readonly Resource[]>;
  readonly initialFavorites: Resource[];
  readonly assetDialogOpen: Accessor<boolean>;
  readonly notify: (message: string) => void;
  readonly setAssetDialogMessage: (message: string) => void;
}): AssetController => {
  const [favorites, setFavorites] = createSignal(options.initialFavorites);
  const [assetStates, setAssetStates] = createSignal(new Map<string, AssetLoadState>());
  const assets = createMemo(() =>
    options
      .resources()
      .map((resource) => assetView(resource, assetStates().get(resourceCacheKey(resource)))),
  );
  const resourceLoads = new AssetLoads();
  let wantedResources = new Map<string, string>();
  const activeResources = new Map<string, string>();
  const notifyAssets = (message: string): void => {
    if (options.assetDialogOpen()) {
      options.setAssetDialogMessage(message);
    } else {
      options.notify(message);
    }
  };
  const changeFavorites = async (next: Resource[]): Promise<void> => {
    setFavorites(next);
    options.setAssetDialogMessage("");
    const saved = await saveAssetFavorites(next);
    if (!saved && favorites() === next) {
      notifyAssets("Could not save asset favorites to browser storage.");
    }
  };
  const installLoadedAssets = (loaded: ReadonlyMap<string, AssetLoadResult>): void => {
    if (loaded.size === 0) {
      return;
    }
    setAssetStates((previous) => {
      const next = new Map(previous);
      for (const [key, result] of loaded) {
        next.set(key, { status: "ready", result });
      }
      return next;
    });
  };
  const updateAssetState = (key: string, state: AssetLoadState): void => {
    setAssetStates((previous) => new Map(previous).set(key, state));
  };
  const activateAsset = (id: string, key: string): void => {
    installAudioResourceAlias(key, id);
    activeResources.set(id, key);
  };
  const loadSongAsset = async (
    resource: Resource,
    key: string,
    signal: AbortSignal,
  ): Promise<void> => {
    updateAssetState(key, { status: "loading" });
    try {
      const result = await loadAsset(key, resource.url, signal);
      if (signal.aborted) {
        return;
      }
      if (wantedResources.get(resource.id) === key) {
        activateAsset(resource.id, key);
      }
      updateAssetState(key, { status: "ready", result });
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      const message = String(error);
      updateAssetState(key, { status: "error", error: message });
      if (wantedResources.get(resource.id) === key) {
        options.notify(message);
      }
    }
  };
  createEffect(
    on(options.resources, (entries) => {
      wantedResources = new Map(
        entries.map((resource) => [resource.id, resourceCacheKey(resource)]),
      );
      const wantedKeys = new Set(wantedResources.values());
      resourceLoads.retain(wantedKeys);
      for (const [id, key] of activeResources) {
        if (wantedResources.get(id) !== key) {
          removeAudioResource(id);
          activeResources.delete(id);
        }
      }
      const states = new Map(assetStates());
      for (const key of states.keys()) {
        if (!wantedKeys.has(key)) {
          removeAudioResource(key);
          states.delete(key);
        }
      }
      setAssetStates(states);
      for (const resource of entries) {
        const key = resourceCacheKey(resource);
        if (activeResources.has(resource.id)) {
          continue;
        }
        if (assetStates().get(key)?.status === "ready") {
          activateAsset(resource.id, key);
        } else if (!assetStates().has(key)) {
          resourceLoads.start(key, async (signal) => {
            await loadSongAsset(resource, key, signal);
          });
        }
      }
    }),
  );
  onCleanup(() => {
    resourceLoads.retain(new Set());
    for (const id of activeResources.keys()) {
      removeAudioResource(id);
    }
    for (const key of assetStates().keys()) {
      removeAudioResource(key);
    }
  });
  return { assets, favorites, resourceLoads, changeFavorites, notifyAssets, installLoadedAssets };
};
