import { GONE_MS } from './arrivals';
import { Feeds, parseCtbEta, parseCtbRouteInfos, parseCtbRouteStops, parseKmbRouteEta, parseKmbRouteStops, parseKmbRoutes } from './feeds';
import type { KV } from './kv';
import type { Company, Eta, Ms, Names, RouteInfo, Stop } from './models';
import { idsFor, routeInfoKey, stopIds, stopKey } from './models';
import type { Net } from './net';
import { pool } from './net';
import type { StopRepository } from './stops';

/** One stop along a route, with when the next bus is due there. (RouteDetail.kt) */
export interface RouteStop { seq: number; id: string; name: Names; next: Ms | null; times: Ms[] }

/** A route in one direction, and where the bus that's coming to *your* stop is now. */
export interface RouteLine {
  stops: RouteStop[];
  /** Index in stops of your stop. */
  mine: number;
  /** Index of the first stop the bus hasn't reached yet; null when there's no bus to place. */
  busBefore: number | null;
  /** The bus is at (or just leaving) the stop at busBefore, rather than between stops. */
  busAtStop: boolean;
}

/** Within this of a stop's time, the bus counts as there. */
const AT_STOP = 60_000;

/**
 * Finds the bus coming to stop [mine]. Each stop's "next bus" time falls stop by stop as you walk back from your stop
 * towards the bus; one stop further back, the next bus there is the *following* bus, so the time jumps up again.
 */
export function locate(stops: RouteStop[], mine: number, now: Ms): [number | null, boolean] {
  const target = stops[mine]?.next ?? null;
  if (target === null) return [null, false];
  let p = mine;
  while (p > 0) {
    const prev = stops[p - 1].next;
    const cur = stops[p].next;
    if (prev === null || cur === null) break;
    if (prev > cur) break;
    p--;
  }
  // A bus still at the first stop hasn't set off: it's "at" stop 0.
  const n = stops[p].next;
  const at = n !== null ? n - now <= AT_STOP : false;
  if (p === 0 && !at && target > now) return [0, false];
  return [p, at];
}

/** [mineIds]: every id of your stop (a merged stop has several; the route lists just one of them). */
export function build(ids: string[], names: (id: string) => Names, times: Map<number, Ms[]>, mineIds: Set<string> | string, now: Ms): RouteLine {
  const mineSet = typeof mineIds === 'string' ? new Set([mineIds]) : mineIds;
  const stops = ids.map((id, i) => {
    const t = (times.get(i + 1) ?? []).slice().sort((a, b) => a - b);
    return { seq: i + 1, id, name: names(id), next: t[0] ?? null, times: t };
  });
  const mine = Math.max(0, ids.findIndex((id) => mineSet.has(id)));
  const [busBefore, busAtStop] = locate(stops, mine, now);
  return { stops, mine, busBefore, busAtStop };
}

/**
 * The time *your* bus reaches stop [i]. Up to your stop that's the stop's next bus. After it, the next bus there may
 * be one already ahead of yours, so it's the first time no earlier than your bus at your stop.
 */
export function ourTime(line: RouteLine, i: number): Ms | null {
  const s = line.stops[i];
  if (i <= line.mine) return s.next;
  const mineAt = line.stops[line.mine].next;
  if (mineAt === null) return null;
  return s.times.find((t) => t >= mineAt) ?? null;
}

export const MAX_CTB_CALLS = 40;

/** Loads a route's stops and the next times along it, for the bus detail page. */
export class RouteRepository {
  constructor(private http: Net, private stops: StopRepository) {}

  private upcoming(etas: Eta[], now: Ms): Map<number, Ms[]> {
    const m = new Map<number, Set<number>>();
    for (const e of etas) {
      if (e.eta === null || e.eta <= now - GONE_MS) continue;
      let s = m.get(e.stopSeq);
      if (!s) m.set(e.stopSeq, (s = new Set()));
      s.add(e.eta);
    }
    return new Map([...m].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
  }

  private names(co: Company) { return (id: string): Names => this.stops.find(`${co}:${id}`)?.name ?? { en: id, tc: id }; }

  async line(co: Company, route: string, dir: string, serviceType: number, stop: Stop): Promise<RouteLine> {
    // At a shared stand, the stand of the route's own company.
    const here = this.stops.resolve(stop);
    const ownIds = idsFor(here, co);
    const mineIds = new Set(ownIds.length ? ownIds : stopIds(here));
    const inbound = dir === 'I';
    const now = Date.now();
    if (co === 'KMB') {
      const [ids, etas] = await Promise.all([
        this.http.get(Feeds.kmbRouteStops(route, inbound, serviceType)).then(parseKmbRouteStops),
        this.http.get(Feeds.kmbRouteEta(route, serviceType)).then((b) => parseKmbRouteEta(b).filter((e) => e.dir === dir)),
      ]);
      return build(ids, this.names(co), this.upcoming(etas, now), mineIds, now);
    }
    const ids = parseCtbRouteStops(await this.http.get(Feeds.ctbRouteStops(route, inbound)));
    // Citybus has no route-wide ETA: ask each stop up to yours (enough to place the bus), plus a few after.
    const mine = Math.max(0, ids.findIndex((id) => mineIds.has(id)));
    const wanted = ids.map((id, index) => ({ id, index })).filter((x) => x.index <= mine + 3).slice(-MAX_CTB_CALLS);
    const results = await pool(wanted.map(({ id, index }) => async () => {
      let t: Ms[] = [];
      try {
        t = parseCtbEta(await this.http.get(Feeds.ctbEta(id, route)), id)
          .filter((e) => e.dir === dir && e.eta !== null && e.eta > now - GONE_MS).map((e) => e.eta!).sort((a, b) => a - b);
      } catch { /* that stop just has no time */ }
      return t.length ? ([index + 1, t] as [number, Ms[]]) : null;
    }), 6);
    return build(ids, this.names(co), new Map(results.filter((x): x is [number, Ms[]] => x !== null)), mineIds, now);
  }
}

export const ROUTES_MAX_AGE_MS = 24 * 60 * 60 * 1000;
interface SavedRoutes { savedAt: number; routes: RouteInfo[] }

/** All routes of both operators, for the Routes tab, plus the stops along any one of them. */
export class RouteCatalog {
  private memory: RouteInfo[] | null = null;
  private savedAt = 0;
  private stopCache = new Map<string, string[]>();

  constructor(private http: Net, private stops: StopRepository, private kv: KV, private now: () => number = Date.now) {}

  /** What's saved in the browser, if anything. */
  async cached(): Promise<RouteInfo[] | null> {
    if (this.memory) return this.memory;
    const s = await this.kv.get<SavedRoutes>('routes-v1');
    if (s?.routes) { this.memory = s.routes; this.savedAt = s.savedAt; }
    return this.memory;
  }

  /**
   * Both operators' routes. Uses the saved copy if it's under a day old; otherwise asks both feeds and keeps whatever
   * came back (an operator that fails keeps its saved routes). Throws only if there's nothing at all.
   */
  async load(force = false): Promise<RouteInfo[]> {
    const have = await this.cached();
    if (!force && have && this.now() - this.savedAt < ROUTES_MAX_AGE_MS) return have;
    const nonEmpty = (l: RouteInfo[]) => (l.length ? l : null);
    const [kmb, ctb] = await Promise.all([
      this.http.get(Feeds.kmbRoutes()).then((b) => nonEmpty(parseKmbRoutes(b))).catch(() => null),
      this.http.get(Feeds.ctbRoutes()).then((b) => nonEmpty(parseCtbRouteInfos(b))).catch(() => null),
    ]);
    if (!kmb && !ctb) {
      if (have) return have;
      throw new Error("Couldn't load the route list");
    }
    const all = [...(kmb ?? (have ?? []).filter((r) => r.co === 'KMB')), ...(ctb ?? (have ?? []).filter((r) => r.co === 'CTB'))];
    this.memory = all;
    if (kmb && ctb) {
      this.savedAt = this.now();
      await this.kv.set('routes-v1', { savedAt: this.savedAt, routes: all } satisfies SavedRoutes);
    }
    return all;
  }

  /** The stops along [r], in order. A stop the browser doesn't know yet is left out. */
  async stopsOf(r: RouteInfo): Promise<Stop[]> {
    let ids = this.stopCache.get(routeInfoKey(r));
    if (!ids) {
      ids = r.co === 'KMB'
        ? parseKmbRouteStops(await this.http.get(Feeds.kmbRouteStops(r.route, r.dir === 'I', r.serviceType)))
        : parseCtbRouteStops(await this.http.get(Feeds.ctbRouteStops(r.route, r.dir === 'I')));
      if (ids.length) this.stopCache.set(routeInfoKey(r), ids);
    }
    // find() knows merged-away ids too; a stop listed twice in a row under two of its ids shows once.
    const out: Stop[] = [];
    for (const id of ids) {
      const s = this.stops.find(`${r.co}:${id}`);
      if (s && (out.length === 0 || stopKey(out[out.length - 1]) !== stopKey(s))) out.push(s);
    }
    return out;
  }
}
