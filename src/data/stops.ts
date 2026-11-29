import { compareRoutes } from './arrivals';
import { Feeds, parseCtbRouteStops, parseCtbRoutes, parseCtbStop, parseKmbStops } from './feeds';
import type { KV } from './kv';
import type { Stop } from './models';
import { stopKey } from './models';
import type { Net } from './net';
import { pool } from './net';
import { SNAPSHOT_URL, parseSnapshot } from './snapshot';
import * as StopMerge from './stopMerge';
import { tr } from './tr';

export interface CtbIndex {
  builtAt: number;
  stops: Stop[];
  /** Stop id -> the Citybus routes that call there. Citybus ETAs are asked for per stop *and* route. */
  routes: Record<string, string[]>;
}
interface KmbCache { savedAt: number; stops: Stop[] }

export type IndexState =
  | { kind: 'Idle' }
  | { kind: 'Building'; done: number; total: number }
  | { kind: 'Failed'; message: string }
  | { kind: 'Ready' };

export const KMB_MAX_AGE = 24 * 3600_000;
export const CTB_MAX_AGE = 7 * 24 * 3600_000;
export const PARALLEL = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One job at a time per lock, like a Kotlin Mutex. */
class Lock {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(f: () => Promise<T>): Promise<T> {
    const p = this.tail.then(f, f);
    this.tail = p.catch(() => undefined);
    return p;
  }
}

/**
 * Every bus stop the app knows, from both operators. (StopRepository.kt)
 * - The prebuilt snapshot first: one download for everything.
 * - Otherwise KMB/LWB's own list (one 1 MB response, refreshed daily), and the Citybus index built from
 *   route -> route-stop -> stop calls (a few thousand small requests), kept for a week.
 */
export class StopRepository {
  stops: Stop[] = [];
  indexState: IndexState = { kind: 'Idle' };
  /** When the stop list in use was built: the older of its two halves, so a stale Citybus index isn't hidden. */
  updatedAt: number | null = null;
  kmbError: string | null = null;

  private kmb: Stop[] = [];
  private ctb: CtbIndex | null = null;
  private kmbSavedAt: number | null = null;
  private byKey = new Map<string, Stop>();
  private loadLock = new Lock();
  private buildLock = new Lock();
  private kmbWriteLock = new Lock();
  private running: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  constructor(private kv: KV, private http: Net, private now: () => number = Date.now) {}

  onChange(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private changed() { this.listeners.forEach((f) => f()); }

  ctbRoutesAt(stopId: string): string[] { return this.ctb?.routes[stopId] ?? []; }

  /** The stop for "CO:id", including ids that were merged into another stop. */
  find(key: string): Stop | undefined { return this.byKey.get(key); }
  /** [s] as the app now knows it (merged, with all its ids), or [s] itself if it isn't in the list yet. */
  resolve(s: Stop): Stop { return this.find(stopKey(s)) ?? s; }

  /** Shared stands from the joint-route table (see mergeStands); empty without one. */
  private stands: [string, string][] = [];

  /** New shared stands (the joint-route table loaded or changed): the stop list is rebuilt with them. */
  setStands(list: [string, string][]) {
    if (JSON.stringify(list) === JSON.stringify(this.stands)) return;
    this.stands = list;
    if (this.kmb.length > 0 || this.ctb) this.publish();
  }

  private publish() {
    const all = StopMerge.mergeStands(StopMerge.merge([...this.kmb, ...(this.ctb?.stops ?? [])]), this.stands);
    this.byKey = StopMerge.index(all);
    this.stops = all;
    this.noteAge();
  }

  private noteAge() {
    const ages = [this.kmb.length > 0 ? this.kmbSavedAt : null, this.ctb?.builtAt ?? null].filter((x): x is number => x !== null);
    this.updatedAt = ages.length ? Math.min(...ages) : null;
    this.changed();
  }

  /** Loads what's cached straight away, then refreshes whatever is stale. Safe to call repeatedly. */
  start(): Promise<void> {
    if (this.running) return this.running;
    this.running = (async () => { await this.loadCached(); await this.refresh(); })().finally(() => { this.running = null; });
    return this.running;
  }
  get isRunning() { return this.running !== null; }

  /** Just what's saved in the browser, no network. */
  loadCached(): Promise<void> {
    if (this.byKey.size > 0) return Promise.resolve();
    return this.loadLock.run(async () => {
      if (this.kmb.length === 0) {
        const c = await this.kv.get<KmbCache>('stops_kmb');
        if (c?.stops?.length) { this.kmb = c.stops; this.kmbSavedAt = c.savedAt; }
      }
      if (this.ctb === null) {
        const c = await this.kv.get<CtbIndex>('stops_ctb');
        if (c?.stops) { this.ctb = c; this.indexState = { kind: 'Ready' }; }
      }
      if (this.byKey.size === 0) this.publish();
    });
  }

  private async refresh() {
    const savedAt = this.kmbSavedAt;
    const stale = this.kmb.length === 0 || this.ctb === null || savedAt === null || this.now() - savedAt >= KMB_MAX_AGE;
    if (stale && (await this.applySnapshot())) return;
    await Promise.all([this.refreshKmb(false), this.buildCtbIndex(false)]);
  }

  /** True when a fresh snapshot was downloaded and is now in use. */
  applySnapshot(): Promise<boolean> {
    return this.buildLock.run(async () => {
      let snap;
      try { snap = await parseSnapshot(await this.http.bytes(SNAPSHOT_URL), this.now()); } catch { snap = null; }
      if (!snap) return false;
      this.kmb = snap.kmb;
      const idx: CtbIndex = { builtAt: snap.builtAt, stops: snap.ctb.stops, routes: snap.ctb.routes };
      this.ctb = idx;
      this.kmbError = null;
      this.indexState = { kind: 'Ready' };
      await this.saveKmb(snap.kmb);
      this.publish();
      await this.kv.set('stops_ctb', idx);
      return true;
    });
  }

  async refreshKmb(force: boolean): Promise<void> {
    const age = this.kmbSavedAt;
    if (!force && this.kmb.length > 0 && age !== null && this.now() - age < KMB_MAX_AGE) return;
    try {
      const list = parseKmbStops(await this.http.get(Feeds.kmbStops()));
      if (list.length < 100) throw new Error(`only ${list.length} stops`);
      this.kmb = list;
      this.kmbError = null;
      await this.saveKmb(list);
      this.publish();
    } catch {
      // Stale stops still work for arrivals; only say something if there's nothing at all.
      if (this.kmb.length === 0) { this.kmbError = tr("Couldn't load KMB stops", '無法載入九巴巴士站'); this.changed(); }
    }
  }

  buildCtbIndex(force: boolean): Promise<void> {
    return this.buildLock.run(async () => {
      const current = this.ctb;
      if (!force && current !== null && this.now() - current.builtAt < CTB_MAX_AGE) return;
      this.setIndex({ kind: 'Building', done: 0, total: 0 });
      try {
        const routes = parseCtbRoutes(await this.http.get(Feeds.ctbRoutes()));
        if (routes.length === 0) throw new Error('no routes');
        let done = 0;
        // Phase 1: which stops each route calls at, both ways.
        const calls = routes.flatMap((r) => [[r, false], [r, true]] as [string, boolean][]);
        let total = calls.length;
        this.setIndex({ kind: 'Building', done: 0, total });
        const routeStops = await pool(calls.map(([route, inbound]) => async () => {
          const ids = (await this.retrying(async () => parseCtbRouteStops(await this.http.get(Feeds.ctbRouteStops(route, inbound))))) ?? [];
          this.setIndex({ kind: 'Building', done: ++done, total });
          return [route, ids] as [string, string[]];
        }), PARALLEL);
        const byStop = new Map<string, Set<string>>();
        for (const [route, ids] of routeStops) for (const id of ids) { let s = byStop.get(id); if (!s) byStop.set(id, (s = new Set())); s.add(route); }
        if (byStop.size === 0) throw new Error('no stops');

        // Phase 2: where each stop is. Reuse what the last index knew; stops rarely move.
        const known = new Map((current?.stops ?? []).map((s) => [s.id, s]));
        const missing = [...byStop.keys()].filter((id) => !known.has(id));
        total = calls.length + missing.length;
        const fetched = (await pool(missing.map((id) => async () => {
          const s = await this.retrying(async () => parseCtbStop(await this.http.get(Feeds.ctbStop(id))));
          this.setIndex({ kind: 'Building', done: ++done, total });
          return s;
        }), PARALLEL)).filter((s): s is Stop => !!s);
        const seen = new Set<string>();
        const stops = [...[...byStop.keys()].map((id) => known.get(id)).filter((s): s is Stop => !!s), ...fetched]
          .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
        const routesAt: Record<string, string[]> = {};
        for (const [id, rs] of byStop) routesAt[id] = [...rs].sort(compareRoutes);
        const idx: CtbIndex = { builtAt: this.now(), stops, routes: routesAt };
        this.ctb = idx;
        this.publish();
        await this.kv.set('stops_ctb', idx);
        this.setIndex({ kind: 'Ready' });
      } catch {
        // An older index keeps working; say so only when there's none.
        this.setIndex(this.ctb !== null ? { kind: 'Ready' } : { kind: 'Failed', message: tr("Couldn't load Citybus stops", '無法載入城巴巴士站') });
      }
    });
  }

  private setIndex(s: IndexState) { this.indexState = s; this.changed(); }

  private async retrying<T>(block: () => Promise<T>): Promise<T | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await block(); } catch { await sleep(400 * (attempt + 1)); }
    }
    return null;
  }

  private saveKmb(list: Stop[]) {
    return this.kmbWriteLock.run(async () => {
      const at = this.now();
      await this.kv.set('stops_kmb', { savedAt: at, stops: list } satisfies KmbCache);
      this.kmbSavedAt = at;
    });
  }

  /** For tests and screenshots: a fixed set of stops, no network. */
  seed(stops: Stop[]) {
    this.kmb = stops.filter((s) => s.co === 'KMB');
    this.ctb = { builtAt: this.now(), stops: stops.filter((s) => s.co === 'CTB'), routes: {} };
    this.publish();
  }
}
