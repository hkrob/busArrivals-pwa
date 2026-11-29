import { Feeds, parseCtbEta, parseKmbEta } from './feeds';
import type { Eta, Stop } from './models';
import { stopIds } from './models';
import type { Net } from './net';
import { pool } from './net';
import type { StopRepository } from './stops';

/** Live arrival times for one stop, from whichever operator runs it. (EtaRepository.kt) */
export class EtaRepository {
  constructor(private http: Net, private stops: StopRepository) {}

  /** Every bus at [stop], from all of its ids. Throws only when every call fails, so the caller keeps the last good times. */
  async arrivals(stop: Stop): Promise<Eta[]> {
    await this.stops.loadCached();
    const s = this.stops.resolve(stop);
    if (s.co === 'KMB') return calls(stopIds(s).map((id) => async () => parseKmbEta(await this.http.get(Feeds.kmbStopEta(id)))));
    return calls(stopIds(s).flatMap((id) => this.stops.ctbRoutesAt(id).map((r) => async () => parseCtbEta(await this.http.get(Feeds.ctbEta(id, r)), id))));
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
