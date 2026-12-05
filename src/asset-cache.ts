import { loadAudioResource } from "./audio";
import { createIndexedStore } from "./indexed-storage";
import { isSupportedAssetUrl } from "./model";
import type { AssetLoadResult } from "./resource-identity";
import { assetType } from "./resource-identity";
import { loadSoundFont } from "./soundfont-loader";

const cache = createIndexedStore("slopemp-assets", "assets");
const downloadFailed = "Asset download did not finish. Use Retry to download it again.";
const pending = new Map<string, Promise<AssetLoadResult>>();

const accessCache = async <Result>(access: () => Promise<Result>): Promise<Result> => {
  try {
    return await access();
  } catch (error) {
    throw new Error(`Asset cache error: ${String(error)}`, { cause: error });
  }
};

const download = async (url: string, retry: boolean, signal: AbortSignal): Promise<Blob> => {
  const response = await fetch(url, {
    signal,
    cache: retry ? "reload" : "default",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) {
    throw new Error(`Could not download asset (${response.status}).`);
  }
  return await response.blob();
};

const loadAssetData = async (
  id: string,
  source: string,
  retry: boolean,
  signal: AbortSignal,
): Promise<AssetLoadResult> => {
  if (!isSupportedAssetUrl(source)) {
    throw new Error("Unsupported asset URL.");
  }
  const address = new URL(source, typeof document === "undefined" ? undefined : document.baseURI);
  address.hash = "";
  const url = address.href;
  const decode = async (blob: Blob): Promise<AssetLoadResult> => {
    const read = async (): Promise<ArrayBuffer> => await blob.arrayBuffer();
    const result =
      assetType(source) === "soundfont"
        ? await loadSoundFont(id, read, signal)
        : await loadAudioResource(id, await read(), signal);
    signal.throwIfAborted();
    return result;
  };
  const readOrDownload = async (): Promise<AssetLoadResult> => {
    signal.throwIfAborted();
    if (!retry) {
      const cached = await accessCache(async () => await cache.read(url));
      signal.throwIfAborted();
      if (cached instanceof Blob) {
        return await decode(cached);
      }
      if (cached !== undefined) {
        throw new Error(cached === downloadFailed ? downloadFailed : "Invalid cached asset data.");
      }
    }
    const { blob, result } = await download(url, retry, signal)
      .then(async (bytes) => ({ blob: bytes, result: await decode(bytes) }))
      .catch(async (error: unknown): Promise<never> => {
        signal.throwIfAborted();
        // Record failures after they happen so a page exit cannot strand a reservation.
        await cache.write(url, downloadFailed).catch((): undefined => undefined);
        throw error;
      });
    // Playback can use the decoded asset even if storage is full.
    await cache.write(url, blob).catch((): undefined => undefined);
    signal.throwIfAborted();
    return result;
  };

  // Keep the lookup and the download together so simultaneous loads of the same
  // URL share a single cache fill, even across tabs when Web Locks are available.
  if (globalThis.isSecureContext && typeof navigator !== "undefined" && "locks" in navigator) {
    return await navigator.locks.request(`slopemp-asset:${url}`, { signal }, readOrDownload);
  }
  const previous = pending.get(url);
  const loading = (async (): Promise<AssetLoadResult> => {
    if (previous !== undefined) {
      await Promise.allSettled([previous]);
    }
    return await readOrDownload();
  })();
  pending.set(url, loading);
  try {
    return await loading;
  } finally {
    if (pending.get(url) === loading) {
      pending.delete(url);
    }
  }
};

export const loadAsset = async (
  id: string,
  url: string,
  signal: AbortSignal,
  retry = false,
): Promise<AssetLoadResult> => {
  return await loadAssetData(id, url, retry, signal);
};
