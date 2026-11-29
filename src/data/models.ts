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
}
/** Unique across operators: KMB and Citybus number their stops independently. */
export const stopKey = (s: { co: Company; id: string }) => `${s.co}:${s.id}`;
/** Every id this stop answers to; arrivals are fetched for all of them. */
export const stopIds = (s: Stop) => [s.id, ...(s.alt ?? [])];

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
  partner?: { co: Company; remark: Names };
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
