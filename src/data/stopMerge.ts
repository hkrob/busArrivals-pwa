import { metres } from './geo';
import { cmpStr } from './arrivals';
import { favStopOf, favRouteKeyOf, nameEn, stopIds, stopKey, stopKeys } from './models';
import type { FavRoute, FavStop, Stop } from './models';

/**
 * KMB lists many stands more than once: same name, same spot, each id serving different routes. Merging them gives one
 * stop whose arrivals come from all its ids. Only stops with the same English *and* Chinese name within WITHIN_M are
 * merged: stops across the road share names but are 15 to 30 m apart. (StopMerge.kt)
 */
export const WITHIN_M = 5.0;

/** The lowest id in each group becomes the stop's id; the others go in alt. Output keeps each group's first position. */
export function merge(stops: Stop[]): Stop[] {
  const position = new Map<string, number>();
  stops.forEach((s, i) => { const k = stopKey(s); if (!position.has(k)) position.set(k, i); });
  const groups = new Map<string, Stop[]>();
  for (const s of stops) {
    const k = `${s.co}\u0000${nameEn(s.name)}\u0000${s.name.tc}`;
    const g = groups.get(k);
    if (g) g.push(s); else groups.set(k, [s]);
  }
  const mergedByFirst = new Map<string, Stop>();
  const absorbed = new Set<string>();
  for (const same of groups.values()) {
    if (same.length === 1) continue;
    let left = same.slice().sort((a, b) => cmpStr(a.id, b.id));
    while (left.length > 0) {
      const head = left.shift()!;
      const near = left.filter((s) => metres({ lat: head.lat, lon: head.lon }, s) <= WITHIN_M);
      if (near.length === 0) continue;
      const nearSet = new Set(near);
      left = left.filter((s) => !nearSet.has(s));
      const all = [head, ...near];
      const alt = [...new Set([...(head.alt ?? []), ...near.flatMap(stopIds)])].filter((id) => id !== head.id);
      const merged: Stop = { ...head, alt };
      // Placed where the group's first member appears in the input.
      const first = all.reduce((a, b) => (position.get(stopKey(b))! < position.get(stopKey(a))! ? b : a));
      mergedByFirst.set(stopKey(first), merged);
      for (const s of all) absorbed.add(stopKey(s));
    }
  }
  if (absorbed.size === 0) return stops;
  const out: Stop[] = [];
  for (const s of stops) {
    const k = stopKey(s);
    const m = mergedByFirst.get(k);
    if (m) out.push(m);
    else if (!absorbed.has(k)) out.push(s);
  }
  return out;
}

/** "CO:id" for every id (main, alt and a shared stand's) -> the stop it belongs to. */
export function index(stops: Stop[]): Map<string, Stop> {
  const m = new Map<string, Stop>();
  for (const s of stops) for (const k of stopKeys(s)) if (!m.has(k)) m.set(k, s);
  return m;
}

/**
 * A KMB stop and a Citybus stop at the same stand (Aberdeen Street: KMB's pole and Citybus's are 9 m apart) shown as
 * one stop with both companies' buses. The pairs come with the joint-route table (tools/build_stops.py in the Android
 * repo): the same name, within 30 m, and buses at both heading the same way, so the stop across the road never pairs.
 * The Citybus stop is the one shown (its name has the road too); the KMB stop's ids go in [other]. Without the table
 * nothing changes. Run after merge(). (StandMerge in StopMerge.kt)
 */
export function mergeStands(stops: Stop[], stands: [string, string][]): Stop[] {
  if (stands.length === 0) return stops;
  const idx = index(stops);
  const shown = new Map<string, Stop>();
  const absorbed = new Set<string>();
  for (const p of stands) {
    if (!Array.isArray(p) || p.length !== 2) continue;
    // Through the index: KMB lists some stands twice, and the pair may name the id merge() folded away.
    const k = idx.get(`KMB:${p[0]}`);
    const c = idx.get(`CTB:${p[1]}`);
    if (!k || !c || k.co !== 'KMB' || c.co !== 'CTB' || k.other || c.other) continue;
    if (absorbed.has(stopKey(k)) || shown.has(stopKey(c))) continue;
    absorbed.add(stopKey(k));
    shown.set(stopKey(c), { ...c, other: { co: 'KMB', ids: stopIds(k), name: k.name } });
  }
  if (shown.size === 0) return stops;
  return stops.flatMap((s) => shown.get(stopKey(s)) ?? (absorbed.has(stopKey(s)) ? [] : [s]));
}

function distinctBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * Favourites saved under an id that's now merged into another stop, re-saved under that stop's id. Returns null
 * when nothing needs changing. Duplicates (two ids of one stop both saved) collapse to one.
 */
export function migrate(stops: FavStop[], routes: FavRoute[], find: (key: string) => Stop | undefined): [FavStop[], FavRoute[]] | null {
  const fix = (f: FavStop): FavStop => {
    const s = find(stopKey(f));
    // Only within a company. A stop shown under the other company's stop (mergeStands) keeps its own key: the pairs
    // come from a table that can go away, and the favourite must still find its stop when it does.
    return s && stopKey(s) !== stopKey(f) && s.co === f.co ? favStopOf(s) : f;
  };
  const newStops = distinctBy(stops.map(fix), stopKey);
  const newRoutes = distinctBy(routes.map((r) => { const s = fix(r.stop); return s === r.stop ? r : { ...r, stop: s }; }), favRouteKeyOf);
  const same = JSON.stringify(newStops) === JSON.stringify(stops) && JSON.stringify(newRoutes) === JSON.stringify(routes);
  return same ? null : [newStops, newRoutes];
}
