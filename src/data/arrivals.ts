import { tr } from './tr';
import type { Eta, Ms, Names, RouteArrivals } from './models';

export type ArrivalSort = 'Next' | 'Route';
export const ARRIVAL_SORTS: ArrivalSort[] = ['Next', 'Route'];
export const sortLabel = (s: ArrivalSort) => (s === 'Next' ? tr('Next bus', '最快到站') : tr('Route', '路線'));

/** A time this far in the past is a bus that has gone, not a late one. */
export const GONE_MS = 60_000;

export const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cmpNum = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);
const blank = (n: Names) => n.en.trim() === '' && n.tc.trim() === '';

/** A route number split for sorting: letters before the number ("N", "NA"), the number, then the rest ("A", "X"). */
export interface RouteKey { prefix: string; number: number; suffix: string }
export function routeKey(route: string): RouteKey {
  const s = route.toUpperCase();
  let i = 0;
  while (i < s.length && s[i] >= 'A' && s[i] <= 'Z') i++;
  let j = i;
  while (j < s.length && s[j] >= '0' && s[j] <= '9') j++;
  const n = j > i ? parseInt(s.substring(i, j), 10) : Number.MAX_SAFE_INTEGER;
  return { prefix: s.substring(0, i), number: Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER, suffix: s.substring(j) };
}
export function compareRouteKeys(a: RouteKey, b: RouteKey): number {
  if (a.prefix !== b.prefix) {
    if (a.prefix === '') return -1;
    if (b.prefix === '') return 1;
    return cmpStr(a.prefix, b.prefix);
  }
  return cmpNum(a.number, b.number) || cmpStr(a.suffix, b.suffix);
}
/** "1" < "2" < "10" < "10A" < "N10": numbers numerically, prefixes after plain numbers. */
export const compareRoutes = (a: string, b: string) => compareRouteKeys(routeKey(a), routeKey(b));

/** Turns raw ETA records into one row per route and direction. (Arrivals.kt) */
export function group(etas: Eta[], now: Ms): RouteArrivals[] {
  const groups = new Map<string, Eta[]>();
  for (const e of etas) {
    const k = `${e.co}\u0000${e.route}\u0000${e.dir}\u0000${e.serviceType}`;
    const g = groups.get(k);
    if (g) g.push(e); else groups.set(k, [e]);
  }
  const rows: RouteArrivals[] = [...groups.values()].map((list) => {
    const sorted = list.slice().sort((a, b) => a.seq - b.seq);
    const first = sorted[0];
    const times = [...new Set(sorted.map((e) => e.eta).filter((t): t is number => t !== null && t > now - GONE_MS))].sort((a, b) => a - b);
    return {
      co: first.co,
      route: first.route,
      dir: first.dir,
      serviceType: first.serviceType,
      dest: sorted.find((e) => !blank(e.dest))?.dest ?? first.dest,
      times,
      // With times, a note from a row that has one: Citybus also lists KMB's departures on a joint route, as rows with
      // no time and "KMB Cycle", which isn't about any bus shown.
      remark: (times.length > 0 ? sorted.find((e) => e.eta !== null && !blank(e.remark)) : sorted.find((e) => !blank(e.remark)))?.remark ?? { en: '', tc: '' },
    };
  });
  // KMB repeats the same buses under every service-type variant of a route (route 110 comes back four times with
  // identical times). One row per route and direction is what people expect; the main variant (lowest type) stays.
  const seen = new Set<string>();
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => a.r.serviceType - b.r.serviceType || a.i - b.i)
    .map(({ r }) => r)
    .filter((r) => {
      const k = JSON.stringify([r.co, r.route, r.dir, r.times, r.times.length === 0 ? [r.remark.en, r.remark.tc] : null]);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

const next = (r: RouteArrivals) => r.times[0] ?? null;
const byRoute = (a: RouteArrivals, b: RouteArrivals) => compareRoutes(a.route, b.route);
/** Kotlin's compareValues: null sorts first. */
const cmpNullable = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : cmpNum(a, b));

export function sortRows(rows: RouteArrivals[], by: ArrivalSort): RouteArrivals[] {
  const out = rows.slice();
  if (by === 'Next') {
    // Soonest first; routes with no time to give go last, in route order.
    out.sort((a, b) => {
      const na = next(a), nb = next(b);
      return cmpNum(na === null ? 1 : 0, nb === null ? 1 : 0) || cmpNullable(na, nb) || byRoute(a, b);
    });
  } else {
    out.sort((a, b) => byRoute(a, b) || cmpNullable(next(a), next(b)));
  }
  return out;
}

/** Whole minutes until [t], never negative: a bus due now (or just past) reads 0. */
export const minutes = (t: Ms, now: Ms) => Math.max(0, Math.trunc((t - now) / 60_000));

/** "Due", "1 min", "12 min". */
export function label(t: Ms, now: Ms): string {
  const m = minutes(t, now);
  return m === 0 ? tr('Due', '即將到站') : `${m}` + tr(' min', ' 分鐘');
}
