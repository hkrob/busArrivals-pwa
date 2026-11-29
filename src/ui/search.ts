import { compareRouteKeys, routeKey, cmpStr } from '../data/arrivals';
import type { RouteKey } from '../data/arrivals';
import { metres } from '../data/geo';
import type { Company, LatLon, RouteInfo, Stop } from '../data/models';
import { nameEn, stopCos } from '../data/models';

/** The Routes tab's search (RoutesScreen.kt). */
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;

/** Routes matching the search: route number starting with [query], then by number, company, direction. */
export function filterRoutes(all: RouteInfo[], query: string, co: Company | null): RouteInfo[] {
  const q = query.trim();
  if ([...q].some((c) => !LETTER_OR_DIGIT.test(c)) || q.length > 6) return [];
  const keys = new Map<string, RouteKey>();
  const key = (r: RouteInfo) => { let k = keys.get(r.route); if (!k) keys.set(r.route, (k = routeKey(r.route))); return k; };
  const ql = q.toLowerCase();
  const coOrder = (c: Company) => (c === 'KMB' ? 0 : 1);
  return all
    .filter((r) => co === null || r.co === co)
    .filter((r) => q === '' || r.route.toLowerCase().startsWith(ql))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      // An exact match first, so "1" puts route 1 above 1A, 10, 101...
      const ea = a.r.route.toLowerCase() === ql ? 0 : 1, eb = b.r.route.toLowerCase() === ql ? 0 : 1;
      return ea - eb || compareRouteKeys(key(a.r), key(b.r)) || coOrder(a.r.co) - coOrder(b.r.co) ||
        a.r.serviceType - b.r.serviceType || (a.r.dir !== 'O' ? 1 : 0) - (b.r.dir !== 'O' ? 1 : 0) || a.i - b.i;
    })
    .map((x) => x.r);
}

/** At most this many stops are listed: past that, the search is too vague to scroll through. */
export const MAX_STOP_RESULTS = 60;

/** Short forms people type, as whole words, for what the operators spell out. */
const ABBREVIATIONS: Record<string, string> = {
  rd: 'road', st: 'street', stn: 'station', ave: 'avenue', hwy: 'highway',
  est: 'estate', ctr: 'centre', sq: 'square', bt: 'bus terminus',
};

const squash = (s: string) => [...s.toLowerCase()].filter((c) => LETTER_OR_DIGIT.test(c)).join('');

/**
 * Stops whose English or Chinese name contains [query] (case and spacing ignored), names starting with it first,
 * then nearest to [here] if known. Needs two characters, or one Chinese character, to start.
 */
export function filterStops(stops: Stop[], query: string, co: Company | null, here: LatLon | null = null): Stop[] {
  const q = squash(query.split(' ').map((w) => ABBREVIATIONS[w.toLowerCase()] ?? w).join(' '));
  if (q === '' || (q.length < 2 && [...q].every((c) => c.codePointAt(0)! < 0x2e80))) return [];
  const hits: { s: Stop; rank: number; d: number; en: string }[] = [];
  for (const s of stops) {
    // A shared stand is both companies' stop.
    if (co !== null && !stopCos(s).includes(co)) continue;
    // A shared stand also answers to the other company's name for it.
    const names = [s.name, ...(s.other?.name ? [s.other.name] : [])].flatMap((n) => [squash(nameEn(n)), squash(n.tc)]);
    const rank = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(q)) ? 1 : -1;
    if (rank < 0) continue;
    hits.push({ s, rank, d: here ? metres(here, s) : 0, en: nameEn(s.name) });
  }
  return hits
    .sort((a, b) => a.rank - b.rank || a.d - b.d || cmpStr(a.en, b.en))
    .slice(0, MAX_STOP_RESULTS)
    .map((h) => h.s);
}
