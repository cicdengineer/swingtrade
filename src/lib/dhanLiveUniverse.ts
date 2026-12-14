import "server-only";
import { dhanLiveFeed } from "./dhanLiveFeed";
import { readStoredPriceSecurityIds } from "./localDatabase";

const state = globalThis as typeof globalThis & {
  __dhanUniverseRefresh?: Promise<void>;
  __dhanUniverseUpdatedAt?: number;
};

export function ensureDhanLiveUniverse(): Promise<void> {
  if (state.__dhanUniverseRefresh) return state.__dhanUniverseRefresh;
  if (Date.now() - (state.__dhanUniverseUpdatedAt ?? 0) < 60_000) return Promise.resolve();
  state.__dhanUniverseRefresh = (async () => {
    const ids = await readStoredPriceSecurityIds();
    if (ids.length) dhanLiveFeed.subscribe(ids);
    state.__dhanUniverseUpdatedAt = Date.now();
  })().finally(() => { state.__dhanUniverseRefresh = undefined; });
  return state.__dhanUniverseRefresh;
}
