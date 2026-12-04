import type { Map as MLMap } from "maplibre-gl";

/** Shared camera bus: moving one map moves every other map in the set. */
export type MapSync = { maps: Set<MLMap>; lock: boolean };
export function createMapSync(): MapSync {
  return { maps: new Set(), lock: false };
}
