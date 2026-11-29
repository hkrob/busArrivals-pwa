import { Feeds, parseCtbEta, parseKmbEta } from './feeds';
import type { JointRepository, Partner } from './joint';
import { mainRows, mergeRow, partnerOf } from './joint';
import type { Eta, Ms, RouteArrivals, Stop } from './models';
import { idsFor, stopCos } from './models';
import type { Net } from './net';
import { pool } from './net';
import type { StopRepository } from './stops';

/** Live arrival times for one stop, from whichever operator runs it. (EtaRepository.kt) */
export class EtaRepository {
  constructor(private http: Net, private stops: StopRepository, private joint: JointRepository | null = null) {}

  /**
   * Every bus at [stop], from all of its ids and, at a shared stand, both companies'. Throws only when every call
   * fails, so the caller keeps the last good times.
   */
  async arrivals(stop: Stop): Promise<Eta[]> {
    const s = await this.ready(stop);
    return calls(stopCos(s).flatMap((co) => co === 'KMB'
      ? idsFor(s, co).map((id) => async () => parseKmbEta(await this.http.get(Feeds.kmbStopEta(id))))
      : idsFor(s, co).flatMap((id) => this.stops.ctbRoutesAt(id).map((r) => async () => parseCtbEta(await this.http.get(Feeds.ctbEta(id, r)), id)))));
  }

  /**
   * [stop] with all its ids. Shared stands come with the joint-route table: apply it first, or a page opened before
   * the table loaded would ask only one company.
   */
  private async ready(stop: Stop): Promise<Stop> {
    await this.stops.loadCached();
    const t = await this.joint?.table().catch(() => null);
    if (t) this.stops.setStands(t.stands ?? []);
    return this.stops.resolve(stop);
  }

  /** [rows] with the other company's buses on joint routes (see withPartners). [etas]: what [rows] came from. */
  withPartners(stop: Stop, rows: RouteArrivals[], now: Ms, etas: Eta[] = []): Promise<RouteArrivals[]> {
    return withPartners(this.http, this.stops, this.joint, stop, rows, now, etas);
  }

  /** Times for one route at one stop: what a favourite bus and the bus page need. */
  async arrivalsFor(stop: Stop, route: string): Promise<Eta[]> {
    const s = await this.ready(stop);
    return calls(stopCos(s).flatMap((co) => {
      const all = idsFor(s, co);
      if (co === 'KMB') return all.map((id) => async () => (parseKmbEta(await this.http.get(Feeds.kmbStopEta(id)))).filter((e) => e.route === route));
      // Ask only the ids the route is known to call at. At a shared stand, Citybus may not run the route at all;
      // alone, if the index doesn't say, ask them all.
      let ids = all.filter((id) => this.stops.ctbRoutesAt(id).includes(route));
      if (ids.length === 0 && !s.other) ids = all;
      return ids.map((id) => async () => parseCtbEta(await this.http.get(Feeds.ctbEta(id, route)), id));
    }));
  }
}

/**
 * [rows] with the other company's buses added on routes both run (619 and about 90 more). Partner times are extra:
 * a partner that doesn't answer leaves the row as it was, and never counts as the stop failing. Never throws.
 *
 * At a shared stand both companies' rows for a joint route are already here, from [etas]: they become one row (the
 * shown stop's company's), which then answers for the other's too (see answersFor).
 */
export async function withPartners(http: Net, stops: StopRepository, joint: JointRepository | null, stop: Stop, rows: RouteArrivals[], now: Ms, etas: Eta[] = []): Promise<RouteArrivals[]> {
  if (!joint || rows.length === 0) return rows;
  const table = await joint.table().catch(() => null);
  if (!table) return rows;
  const s = stops.resolve(stop);
  const main = [...mainRows(rows)];
  const mainRow = (co: string, route: string, dir: string) => main.find((r) => r.co === co && r.route === route && r.dir === dir);
  const partners = new Map<RouteArrivals, Partner>();
  for (const r of main) {
    const p = partnerOf(table, r.co, r.route, r.dir, idsFor(s, r.co));
    if (p) partners.set(r, p);
  }
  if (partners.size === 0) return rows;
  // Shared stand: the partner's row is here. Keep the shown stop's company's row, with the other's buses in it.
  const folded = new Map<RouteArrivals, RouteArrivals>();
  const dropped = new Set<RouteArrivals>();
  const local = new Set<RouteArrivals>();
  for (const [r, p] of partners) {
    const other = mainRow(p.co, r.route, p.dir);
    if (!other) continue;
    local.add(r);
    if (dropped.has(r) || folded.has(r) || folded.has(other)) continue;
    const [host, guest] = r.co === s.co ? [r, other] : [other, r];
    const hostPartner: Partner = host === r ? p : { co: r.co, dir: r.dir, id: '' };
    const merged = mergeRow(host, hostPartner, etas, now, true);
    // Nothing to add (the other company has no times): both rows stay, as they would at two stops.
    if (merged === host) continue;
    folded.set(host, merged);
    dropped.add(guest);
  }
  // KMB answers for every route at a stop in one call; Citybus needs one call per stop and route.
  const key = (r: RouteArrivals, p: Partner) => (p.co === 'KMB' ? `KMB:${p.id}` : `CTB:${p.id}:${r.route}`);
  const remote = [...partners].filter(([r]) => !local.has(r));
  const keys = new Map<string, () => Promise<Eta[]>>();
  for (const [r, p] of remote) {
    const k = key(r, p);
    if (!keys.has(k)) keys.set(k, p.co === 'KMB' ? async () => parseKmbEta(await http.get(Feeds.kmbStopEta(p.id))) : async () => parseCtbEta(await http.get(Feeds.ctbEta(p.id, r.route)), p.id));
  }
  const results = new Map<string, Eta[]>();
  await pool([...keys].map(([k, job]) => async () => { try { results.set(k, await job()); } catch { results.set(k, []); } }), 6);
  const remoteOf = new Map(remote);
  return rows.flatMap((r) => {
    if (dropped.has(r)) return [];
    const f = folded.get(r);
    if (f) return [f];
    const p = remoteOf.get(r);
    return [p ? mergeRow(r, p, results.get(key(r, p)) ?? [], now) : r];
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
