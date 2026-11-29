import { tr } from './tr';
import { tidy } from './nameCase';

/** Times are epoch milliseconds throughout (java.time.Instant on Android). */
export type Ms = number;

export type ThemeMode = 'System' | 'Light' | 'Dark' | 'Amoled';
export const THEME_MODES: ThemeMode[] = ['System', 'Light', 'Dark', 'Amoled'];
export function themeLabel(t: ThemeMode): string {
  switch (t) {
    case 'System': return tr('Auto', '自動');
    case 'Light': return tr('Light', '淺色');
    case 'Dark': return tr('Dark', '深色');
    case 'Amoled': return tr('AMOLED', '純黑');
  }
}

/** How stop names and destinations are shown. Both puts the Chinese under the English. */
export type Lang = 'En' | 'Tc' | 'Both';
export const LANGS: Lang[] = ['En', 'Tc', 'Both'];
export const LANG_LABEL: Record<Lang, string> = { En: 'English', Tc: '繁體中文', Both: 'Both 兩者' };

/** The operators whose ETA feeds the app reads. KMB's feed also carries Long Win (LWB) routes. */
export type Company = 'KMB' | 'CTB';
export const COMPANIES: Company[] = ['KMB', 'CTB'];
export const companyShort = (c: Company) => c;
export function companyName(c: Company): string {
  return c === 'KMB' ? tr('KMB / LWB', '九巴／龍運') : tr('Citybus', '城巴');
}

/**
 * Text the government feeds give in both languages. [en] is the English as given (saved as is);
 * [nameEn] gives it in mixed case (see NameCase), so saved favourites read the same way.
 */
export interface Names { en: string; tc: string }

export const N = (en: string, tc: string): Names => ({ en, tc });
export const nameEn = (n: Names) => tidy(n.en);

/** The second line with Both: the Chinese, when there is one and it differs. */
export function extra(n: Names, lang: Lang): string | null {
  const en = nameEn(n);
  return lang === 'Both' && en !== '' && n.tc !== '' && n.tc !== en ? n.tc : null;
}
/** The text on one line: with Both, English then Chinese. */
export function of(n: Names, lang: Lang): string {
  const en = nameEn(n);
  if (lang === 'Tc') return n.tc || en;
  if (lang === 'En') return en || n.tc;
  const x = extra(n, lang);
  return x !== null ? `${en || n.tc} ${x}` : en || n.tc;
}
/** The main line where there is room for two: English with Both. */
export function main(n: Names, lang: Lang): string { return lang === 'Both' ? nameEn(n) || n.tc : of(n, lang); }
export const namesEqual = (a: Names, b: Names) => a.en === b.en && a.tc === b.tc;

export interface Stop {
  co: Company;
  id: string;
  name: Names;
  lat: number;
  lon: number;
  /** Other ids for the same spot: the operator lists some stands more than once (see StopMerge). */
  alt?: string[];
  /** The other company's stop at the same stand, shown as this one (see stopMerge.ts mergeStands). */
  other?: Stand;
}

/** One company's ids for a stop shown under the other company's stop. */
export interface Stand {
  co: Company;
  ids: string[];
  /** That company's own name for it, which search also matches ("Block 8 Richland Gardens"). */
  name?: Names;
}
/** Unique across operators: KMB and Citybus number their stops independently. */
export const stopKey = (s: { co: Company; id: string }) => `${s.co}:${s.id}`;
/** Every id this stop answers to; arrivals are fetched for all of them. */
export const stopIds = (s: Stop) => [s.id, ...(s.alt ?? [])];
/** The companies whose buses stop here: one, or both at a shared stand. */
export const stopCos = (s: Stop): Company[] => (s.other ? [s.co, s.other.co] : [s.co]);
/** This stop's ids at [co]: its own, the shared stand's, or none. */
export const idsFor = (s: Stop, co: Company): string[] => (co === s.co ? stopIds(s) : s.other?.co === co ? s.other.ids : []);
/** "CO:id" for every id of every company here. */
export const stopKeys = (s: Stop): string[] => stopCos(s).flatMap((c) => idsFor(s, c).map((id) => `${c}:${id}`));
/**
 * [co]'s own stop here, under its own key: what a favourite bus saves, so it finds its bus whether or not the two
 * companies' stops are shown as one (the pairs come from a table that may not have loaded yet).
 */
export function standOf(s: Stop, co: Company): Stop {
  const o = s.other;
  if (co === s.co || !o || o.co !== co || o.ids.length === 0) return s;
  return { co, id: o.ids[0], name: o.name ?? s.name, lat: s.lat, lon: s.lon, alt: o.ids.slice(1) };
}

/** One expected departure from the stop. eta is null when the operator has no time to give; remark then says why. */
export interface Eta {
  co: Company;
  route: string;
  /** "O" outbound, "I" inbound. */
  dir: string;
  serviceType: number;
  dest: Names;
  eta: Ms | null;
  remark: Names;
  seq: number;
  /** The stop's position along the route (1 = first stop). Only the route-wide feeds give it. */
  stopSeq: number;
}

/** A route at a stop, with its upcoming times. What the Stop tab shows as a row. */
export interface RouteArrivals {
  co: Company;
  route: string;
  dir: string;
  serviceType: number;
  dest: Names;
  /** Upcoming times, soonest first. Empty when the operator only had a remark. */
  times: Ms[];
  remark: Names;
  /**
   * On a route both companies run (see joint.ts): which company each of [times] is, and the other company with its
   * remark. Absent on other routes, and on rows saved before this existed.
   */
  cos?: Company[];
  /** dir: the other company's direction. local: its buses were the same shared stand's, its row folded into this one. */
  partner?: { co: Company; remark: Names; dir?: string; local?: boolean };
}
export const nextOf = (r: RouteArrivals): Ms | null => r.times[0] ?? null;
export const favRouteKey = (co: Company, route: string, dir: string, serviceType: number, stopKeyStr: string) =>
  `${co}:${route}:${dir}:${serviceType}@${stopKeyStr}`;
export const rowFavKey = (r: RouteArrivals, stopKeyStr: string) => favRouteKey(r.co, r.route, r.dir, r.serviceType, stopKeyStr);

export interface FavStop { co: Company; id: string; name: Names; lat: number; lon: number }
export const favStopOf = (s: Stop): FavStop => ({ co: s.co, id: s.id, name: s.name, lat: s.lat, lon: s.lon });
export const favToStop = (f: FavStop): Stop => ({ co: f.co, id: f.id, name: f.name, lat: f.lat, lon: f.lon });

/** A favourite bus: one route, in one direction, at one stop. */
export interface FavRoute { co: Company; route: string; dir: string; serviceType: number; dest: Names; stop: FavStop }
export const favRouteKeyOf = (r: FavRoute) => favRouteKey(r.co, r.route, r.dir, r.serviceType, stopKey(r.stop));

/** One direction of a route (and, for KMB, one service type), as the Routes tab lists it. */
export interface RouteInfo { co: Company; route: string; dir: string; serviceType: number; orig: Names; dest: Names }
export const routeInfoKey = (r: RouteInfo) => `${r.co}:${r.route}:${r.dir}:${r.serviceType}`;
/** KMB's service type 1 is the normal service; others are special departures or variants. */
export const isSpecial = (r: RouteInfo) => r.serviceType !== 1;

export interface LatLon { lat: number; lon: number }

/**
 * [r] as seen from [co]'s side: at a shared stand a folded row belongs to the stop's company, but a bus page or
 * favourite opened for the other company keeps showing that company's route, direction and note.
 */
export function seenAs(r: RouteArrivals, co: Company, dir: string, serviceType: number): RouteArrivals {
  const p = r.partner;
  if (co === r.co || !p || p.co !== co) return r;
  return { ...r, co, dir, serviceType, remark: p.remark, partner: { ...p, co: r.co, remark: r.remark, dir: r.dir } };
}

/**
 * Whether [r] is the bus a favourite or the bus page asks for. At a shared stand a joint route's two rows become one,
 * so the row also answers for the other company's direction. (RouteArrivals.answersFor in Models.kt)
 */
export const answersFor = (r: RouteArrivals, co: Company, route: string, dir: string, serviceType: number): boolean =>
  route === r.route && ((co === r.co && dir === r.dir && serviceType === r.serviceType) ||
    (r.partner?.co === co && r.partner.dir === dir && r.partner.local === true));
