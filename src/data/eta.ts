import { Feeds, parseCtbEta, parseKmbEta } from './feeds';
import type { JointRepository, Partner } from './joint';
import { mainRows, mergeRow, partnerOf } from './joint';
import type { Eta, Ms, RouteArrivals, Stop } from './models';
import { stopIds } from './models';
import type { Net } from './net';
import { pool } from './net';
import type { StopRepository } from './stops';

/** Live arrival times for one stop, from whichever operator runs it. (EtaRepository.kt) */
export class EtaRepository {
  constructor(private http: Net, private stops: StopRepository, private joint: JointRepository | null = null) {}

  /** Every bus at [stop], from all of its ids. Throws only when every call fails, so the caller keeps the last good times. */
  async arrivals(stop: Stop): Promise<Eta[]> {
    await this.stops.loadCached();
    const s = this.stops.resolve(stop);
    if (s.co === 'KMB') return calls(stopIds(s).map((id) => async () => parseKmbEta(await this.http.get(Feeds.kmbStopEta(id)))));
    return calls(stopIds(s).flatMap((id) => this.stops.ctbRoutesAt(id).map((r) => async () => parseCtbEta(await this.http.get(Feeds.ctbEta(id, r)), id))));
  }

  /** [rows] with the other company's buses on joint routes (see withPartners). */
  withPartners(stop: Stop, rows: RouteArrivals[], now: Ms): Promise<RouteArrivals[]> {
    return withPartners(this.http, this.stops, this.joint, stop, rows, now);
  }

  /** Times for one route at one stop: what a favourite bus and the bus page need. */
  async arrivalsFor(stop: Stop, route: string): Promise<Eta[]> {
    await this.stops.loadCached();
    const s = this.stops.resolve(stop);
    if (s.co === 'KMB') {
      return (await calls(stopIds(s).map((id) => async () => parseKmbEta(await this.http.get(Feeds.kmbStopEta(id)))))).filter((e) => e.route === route);
    }
    // Ask only the ids the route is known to call at; if the index doesn't say, ask them all.
    let ids = stopIds(s).filter((id) => this.stops.ctbRoutesAt(id).includes(route));
    if (ids.length === 0) ids = stopIds(s);
    return calls(ids.map((id) => async () => parseCtbEta(await this.http.get(Feeds.ctbEta(id, route)), id)));
  }
}

/**
 * [rows] with the other company's buses added on routes both run (619 and about 90 more). Partner times are extra:
 * a partner that doesn't answer leaves the row as it was, and never counts as the stop failing. Never throws.
 */
export async function withPartners(http: Net, stops: StopRepository, joint: JointRepository | null, stop: Stop, rows: RouteArrivals[], now: Ms): Promise<RouteArrivals[]> {
  if (!joint || rows.length === 0) return rows;
  const table = await joint.table().catch(() => null);
  if (!table) return rows;
  const s = stops.resolve(stop);
  const ids = stopIds(s);
  const wanted = new Map<RouteArrivals, Partner>();
  for (const r of mainRows(rows)) {
    if (r.co !== s.co) continue;
    const p = partnerOf(table, s.co, r.route, r.dir, ids);
    if (p) wanted.set(r, p);
  }
  if (wanted.size === 0) return rows;
  // KMB answers for every route at a stop in one call; Citybus needs one call per stop and route.
  const keys = new Map<string, () => Promise<Eta[]>>();
  for (const [r, p] of wanted) {
    const k = p.co === 'KMB' ? `KMB:${p.id}` : `CTB:${p.id}:${r.route}`;
    if (!keys.has(k)) keys.set(k, p.co === 'KMB' ? async () => parseKmbEta(await http.get(Feeds.kmbStopEta(p.id))) : async () => parseCtbEta(await http.get(Feeds.ctbEta(p.id, r.route)), p.id));
  }
  const results = new Map<string, Eta[]>();
  const list = [...keys];
  await pool(list.map(([k, job]) => async () => { try { results.set(k, await job()); } catch { results.set(k, []); } }), 6);
  return rows.map((r) => {
    const p = wanted.get(r);
    if (!p) return r;
    const k = p.co === 'KMB' ? `KMB:${p.id}` : `CTB:${p.id}:${r.route}`;
    return mergeRow(r, p, results.get(k) ?? [], now);
  });
}

/** Runs [jobs] six at a time. Some failing still gives a useful answer; all of them failing means we're offline. */
export async function calls(jobs: (() => Promise<Eta[]>)[]): Promise<Eta[]> {
  if (jobs.length === 0) return [];
  let failures = 0;
  let last: unknown = null;
  const out = await pool(jobs.map((job) => async () => {
    try { return await job(); } catch (e) { failures++; last = e; return [] as Eta[]; }
  }), 6);
  if (failures === jobs.length) throw new Error("Couldn't reach the bus company", { cause: last });
  return out.flat();
}
