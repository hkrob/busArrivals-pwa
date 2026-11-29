import { GONE_MS } from './arrivals';
import type { KV } from './kv';
import type { Company, Eta, Ms, Names, RouteArrivals } from './models';
import type { Net } from './net';
import { gunzip } from './snapshot';

/**
 * Routes KMB and Citybus run together, such as 619. Each company's feed has only its own buses, so at a stop on a
 * joint route the other company's buses are missing; this table says which of the other company's stops to ask.
 *
 * Built twice a day by the stop-list job in the Android repo (tools/build_stops.py) and served next to the stop list.
 * The job pairs a stop only with a stop on one direction of the other company's route that is near it and whose
 * neighbours line up in the same order, so route numbers that merely clash (KMB's 1 and Citybus's 1) and the stop
 * across the road never pair. Without the table (offline on first use, or the job has stopped) nothing is merged.
 * (JointRoutes.kt)
 */
export interface JointTable {
  version: number;
  builtAt: Ms;
  /** route -> company -> direction ("O"/"I") -> stop id -> [the other company's direction, its stop id]. */
  routes: Record<string, Partial<Record<Company, Record<string, Record<string, [string, string]>>>>>;
  /** Shared stands: [KMB stop id, Citybus stop id], closest first (see stopMerge.ts mergeStands). */
  stands?: [string, string][];
}

export const JOINT_URL = 'https://hkbus.robcloud.org/joint-v1.json.gz';
export const JOINT_VERSION = 1;
/** Same as the stop list: older than this and the job has stopped, so its stop ids may be out of date. */
export const JOINT_MAX_AGE_MS = 3 * 24 * 3600_000;
/** Today about 90 routes; far fewer means a broken build. */
export const JOINT_MIN_ROUTES = 40;
/** Fetch a newer table after this (the job runs twice a day). */
export const JOINT_REFRESH_MS = 12 * 3600_000;
/** After a failed download, wait this long before trying again. */
export const JOINT_RETRY_MS = 10 * 60_000;

const other = (co: Company): Company => (co === 'KMB' ? 'CTB' : 'KMB');

/** Null for anything that isn't a plausible, current table. */
export function validJoint(t: unknown, now: Ms): JointTable | null {
  const j = t as JointTable;
  const ok = !!j && j.version === JOINT_VERSION && typeof j.builtAt === 'number' &&
    now - j.builtAt >= -3600_000 && now - j.builtAt <= JOINT_MAX_AGE_MS &&
    !!j.routes && typeof j.routes === 'object' && Object.keys(j.routes).length >= JOINT_MIN_ROUTES;
  return ok ? j : null;
}

export async function parseJoint(gz: ArrayBuffer | Uint8Array, now: Ms): Promise<JointTable | null> {
  try { return validJoint(JSON.parse(await gunzip(gz)), now); } catch { return null; }
}

/** The other company's stop and direction for [route] in direction [dir] at a stop with these [ids]. */
export interface Partner { co: Company; dir: string; id: string }

export function partnerOf(t: JointTable, co: Company, route: string, dir: string, ids: string[]): Partner | null {
  const byStop = t.routes[route]?.[co]?.[dir];
  if (!byStop) return null;
  for (const id of ids) {
    const p = byStop[id];
    if (Array.isArray(p) && p.length === 2) return { co: other(co), dir: p[0], id: p[1] };
  }
  return null;
}

/** Among rows for the same company, route and direction, the one for the main service (lowest type) gets merged. */
export function mainRows(rows: RouteArrivals[]): Set<RouteArrivals> {
  const best = new Map<string, RouteArrivals>();
  for (const r of rows) {
    const k = `${r.co}\u0000${r.route}\u0000${r.dir}`;
    const b = best.get(k);
    if (!b || r.serviceType < b.serviceType) best.set(k, r);
  }
  return new Set(best.values());
}

const blank = (n: Names) => n.en.trim() === '' && n.tc.trim() === '';

/**
 * [row] with the partner's buses added: one list of times, soonest first, and which company each one is ([cos]).
 * The row keeps its own company, direction and service type, so favourites and the bus page find it as before.
 * Only [partner]'s route and direction count (at a terminus Citybus answers for both directions).
 */
export function mergeRow(row: RouteArrivals, partner: Partner, etas: Eta[], now: Ms, local = false): RouteArrivals {
  const theirs = etas.filter((e) => e.co === partner.co && e.route === row.route && e.dir === partner.dir)
    .sort((a, b) => a.seq - b.seq);
  const pt = [...new Set(theirs.map((e) => e.eta).filter((t): t is Ms => t !== null && t > now - GONE_MS))];
  if (pt.length === 0) return row;
  // A row merged before (saved and loaded again) keeps only its own company's times.
  const own = row.cos ? row.times.filter((_, i) => row.cos![i] === row.co) : row.times;
  const both: [Ms, Company][] = [...own.map((t) => [t, row.co] as [Ms, Company]), ...pt.map((t) => [t, partner.co] as [Ms, Company])];
  both.sort((a, b) => a[0] - b[0] || (a[1] === row.co ? -1 : b[1] === row.co ? 1 : 0));
  return {
    ...row,
    times: both.map((x) => x[0]),
    cos: both.map((x) => x[1]),
    // The note of a bus with a time. Citybus lists KMB's departures as rows with no time and "KMB Cycle": not its bus.
    partner: { co: partner.co, remark: theirs.find((e) => e.eta !== null && !blank(e.remark))?.remark ?? { en: '', tc: '' }, dir: partner.dir, local },
  };
}

/** Which company runs the bus at [i] in [row]'s times. Rows saved before merging existed have no cos. */
export const coAt = (row: RouteArrivals, i: number): Company => row.cos?.[i] ?? row.co;

interface SavedJoint { savedAt: Ms; table: JointTable }

/** Keeps the table: from memory, else the browser's copy, refreshed from R2 twice a day. Never throws. */
export class JointRepository {
  private memory: JointTable | null = null;
  private savedAt = 0;
  private loaded = false;
  private failedAt = -Infinity;
  private fetching: Promise<JointTable | null> | null = null;
  private listeners = new Set<(t: JointTable | null) => void>();
  private last: JointTable | null | undefined = undefined;

  /** Called with the table in use as it loads and refreshes: the stop list follows it for shared stands. */
  onTable(f: (t: JointTable | null) => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private use(t: JointTable | null) {
    if (t === this.last) return;
    this.last = t;
    this.listeners.forEach((f) => f(t));
  }

  constructor(private http: Net, private kv: KV, private now: () => Ms = Date.now) {}

  /** The table to use now, or null. Waits for a download only when there's nothing saved at all. */
  async table(): Promise<JointTable | null> {
    if (!this.loaded) {
      this.loaded = true;
      try {
        const s = await this.kv.get<SavedJoint>('joint-v1');
        if (s?.table) { this.memory = s.table; this.savedAt = s.savedAt; }
      } catch { /* no saved copy */ }
    }
    const now = this.now();
    const usable = this.memory ? validJoint(this.memory, now) : null;
    this.use(usable);
    const due = now - this.savedAt >= JOINT_REFRESH_MS && now - this.failedAt >= JOINT_RETRY_MS;
    if (usable) {
      if (due) void this.download();
      return usable;
    }
    return due ? this.download() : null;
  }

  private download(): Promise<JointTable | null> {
    if (this.fetching) return this.fetching;
    this.fetching = (async () => {
      try {
        const t = await parseJoint(await this.http.bytes(JOINT_URL), this.now());
        if (!t) { this.failedAt = this.now(); return this.memory ? validJoint(this.memory, this.now()) : null; }
        this.memory = t;
        this.savedAt = this.now();
        this.use(t);
        try { await this.kv.set('joint-v1', { savedAt: this.savedAt, table: t } satisfies SavedJoint); } catch { /* memory is enough */ }
        return t;
      } catch {
        this.failedAt = this.now();
        return this.memory ? validJoint(this.memory, this.now()) : null;
      } finally {
        this.fetching = null;
      }
    })();
    return this.fetching;
  }
}
