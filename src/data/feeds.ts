import type { Company, Eta, RouteInfo, Stop } from './models';

/**
 * Parsers for the Hong Kong government's bus ETA feeds (DATA.GOV.HK). Pure functions, tested against captured
 * responses. (Feeds.kt)
 */
export const KMB = 'https://data.etabus.gov.hk/v1/transport/kmb';
export const CTB = 'https://rt.data.gov.hk/v2/transport/citybus';

const bound = (inbound: boolean) => (inbound ? 'inbound' : 'outbound');
export const Feeds = {
  kmbStops: () => `${KMB}/stop`,
  kmbStopEta: (stopId: string) => `${KMB}/stop-eta/${stopId}`,
  kmbRoutes: () => `${KMB}/route/`,
  kmbRouteStops: (route: string, inbound: boolean, serviceType: number) => `${KMB}/route-stop/${route}/${bound(inbound)}/${serviceType}`,
  kmbRouteEta: (route: string, serviceType: number) => `${KMB}/route-eta/${route}/${serviceType}`,
  ctbRoutes: () => `${CTB}/route/CTB`,
  ctbRouteStops: (route: string, inbound: boolean) => `${CTB}/route-stop/CTB/${route}/${bound(inbound)}`,
  ctbStop: (stopId: string) => `${CTB}/stop/${stopId}`,
  ctbEta: (stopId: string, route: string) => `${CTB}/eta/CTB/${stopId}/${route}`,
};

type Obj = Record<string, unknown>;

function str(o: Obj, k: string): string {
  const v = o[k];
  if (v === null || v === undefined || typeof v === 'object') return '';
  return String(v);
}
function int(o: Obj, k: string): number | null {
  const v = o[k];
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string' && /^[+-]?\d+$/.test(v.trim())) return parseInt(v, 10);
  return null;
}
function dbl(s: string): number | null {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Throws on a body that isn't JSON: the caller counts it as a failed call. */
function data(body: string): unknown {
  const root = JSON.parse(body);
  if (root === null || typeof root !== 'object' || Array.isArray(root)) throw new Error('not an object');
  return (root as Obj).data;
}
function dataArray(body: string): Obj[] {
  const d = data(body);
  return Array.isArray(d) ? d.filter((x): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x)) : [];
}

function stopOf(co: Company, o: Obj): Stop | null {
  const id = str(o, 'stop');
  if (id.trim() === '') return null;
  const lat = dbl(str(o, 'lat'));
  const lon = dbl(str(o, 'long'));
  if (lat === null || lon === null) return null;
  // A few records come with 0,0 or similar placeholders; Hong Kong sits around 22.1-22.6 N, 113.8-114.5 E.
  if (lat < 22.0 || lat > 22.7 || lon < 113.7 || lon > 114.6) return null;
  return { co, id, name: { en: str(o, 'name_en').trim(), tc: str(o, 'name_tc').trim() }, lat, lon };
}

const names = (o: Obj, en: string, tc: string) => ({ en: str(o, en).trim(), tc: str(o, tc).trim() });

function time(s: string): number | null {
  if (s.trim() === '') return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

function etaOf(co: Company, o: Obj): Eta {
  return {
    co,
    route: str(o, 'route'),
    dir: str(o, 'dir'),
    // Citybus has no service types; everything is the normal service.
    serviceType: int(o, 'service_type') ?? 1,
    dest: names(o, 'dest_en', 'dest_tc'),
    eta: time(str(o, 'eta')),
    remark: names(o, 'rmk_en', 'rmk_tc'),
    seq: int(o, 'eta_seq') ?? 0,
    stopSeq: int(o, 'seq') ?? 0,
  };
}

function distinctBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

export const parseKmbStops = (body: string): Stop[] =>
  dataArray(body).map((o) => stopOf('KMB', o)).filter((s): s is Stop => s !== null);

export function parseCtbStop(body: string): Stop | null {
  const d = data(body);
  return d !== null && typeof d === 'object' && !Array.isArray(d) ? stopOf('CTB', d as Obj) : null;
}

export const parseCtbRoutes = (body: string): string[] =>
  [...new Set(dataArray(body).map((o) => str(o, 'route')).filter((r) => r.trim() !== ''))];

/** Every KMB route, direction and service type. */
export const parseKmbRoutes = (body: string): RouteInfo[] =>
  dataArray(body).flatMap((o) => {
    const route = str(o, 'route');
    if (route.trim() === '') return [];
    return [{
      co: 'KMB' as Company, route, dir: str(o, 'bound') || 'O', serviceType: int(o, 'service_type') ?? 1,
      orig: names(o, 'orig_en', 'orig_tc'), dest: names(o, 'dest_en', 'dest_tc'),
    }];
  });

/** Citybus lists each route once (outbound); the inbound direction runs the other way. */
export const parseCtbRouteInfos = (body: string): RouteInfo[] =>
  distinctBy(
    dataArray(body).flatMap((o) => {
      const route = str(o, 'route');
      if (route.trim() === '') return [];
      const orig = names(o, 'orig_en', 'orig_tc');
      const dest = names(o, 'dest_en', 'dest_tc');
      return [
        { co: 'CTB' as Company, route, dir: 'O', serviceType: 1, orig, dest },
        { co: 'CTB' as Company, route, dir: 'I', serviceType: 1, orig: dest, dest: orig },
      ];
    }),
    (r) => `${r.co}:${r.route}:${r.dir}:${r.serviceType}`,
  );

/** Stop ids along one direction of a route, in order. KMB's route-stop has the same shape. */
export const parseCtbRouteStops = (body: string): string[] =>
  dataArray(body)
    .map((o, i) => ({ o, i, seq: int(o, 'seq') ?? 0 }))
    .sort((a, b) => a.seq - b.seq || a.i - b.i)
    .map(({ o }) => str(o, 'stop'))
    .filter((s) => s.trim() !== '');
export const parseKmbRouteStops = parseCtbRouteStops;

export const parseKmbEta = (body: string): Eta[] => dataArray(body).map((o) => etaOf('KMB', o)).filter((e) => e.route.trim() !== '');
/** Every stop's upcoming times for a whole KMB route (both directions); stopSeq says which stop. */
export const parseKmbRouteEta = parseKmbEta;

/** Citybus answers for the route; keep only the rows for [stopId]. */
export const parseCtbEta = (body: string, stopId: string): Eta[] =>
  dataArray(body)
    .filter((o) => { const s = str(o, 'stop'); return s.trim() === '' || s === stopId; })
    .map((o) => etaOf('CTB', o))
    .filter((e) => e.route.trim() !== '');
