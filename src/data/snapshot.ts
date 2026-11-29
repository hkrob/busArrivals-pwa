import type { Stop } from './models';

/**
 * The whole stop list, prebuilt once a day by a GitHub Action in the Android repo (tools/build_stops.py) and served
 * from R2. One ~320 KB download instead of the ~3,300 requests a browser would otherwise make for Citybus.
 * (StopSnapshot.kt)
 */
export interface StopSnapshot {
  version: number;
  builtAt: number;
  kmb: Stop[];
  ctb: { stops: Stop[]; routes: Record<string, string[]> };
}

export const SNAPSHOT_URL = 'https://hkbus.robcloud.org/stops-v1.json.gz';
export const SNAPSHOT_VERSION = 1;
/** Older than this and the daily job has stopped running: build in the browser instead. */
export const SNAPSHOT_MAX_AGE_MS = 3 * 24 * 3600_000;

/** The file is served as application/gzip with no Content-Encoding, so the browser hands over the raw gzip. */
export async function gunzip(gz: ArrayBuffer | Uint8Array): Promise<string> {
  const stream = new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

/** Null for anything that isn't a plausible, current snapshot. */
export async function parseSnapshot(gz: ArrayBuffer | Uint8Array, now: number): Promise<StopSnapshot | null> {
  let s: StopSnapshot;
  try {
    s = JSON.parse(await gunzip(gz)) as StopSnapshot;
  } catch {
    return null;
  }
  const ok = s && s.version === SNAPSHOT_VERSION && typeof s.builtAt === 'number' &&
    now - s.builtAt >= -3600_000 && now - s.builtAt <= SNAPSHOT_MAX_AGE_MS &&
    Array.isArray(s.kmb) && s.kmb.length >= 1000 && s.ctb && Array.isArray(s.ctb.stops) && s.ctb.stops.length >= 500 &&
    s.ctb.routes && typeof s.ctb.routes === 'object' &&
    s.kmb.every((x) => x.co === 'KMB') && s.ctb.stops.every((x) => x.co === 'CTB');
  return ok ? s : null;
}
