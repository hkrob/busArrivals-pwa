import type { ArrivalSort } from './arrivals';
import type { FavRoute, FavStop, Lang, Stop, ThemeMode } from './models';
import { favRouteKeyOf, stopKey } from './models';
import * as StopMerge from './stopMerge';
import type { UiLang } from './tr';
import { Tr } from './tr';

/** The small things kept in localStorage (SettingsStore.kt). Big data (stops, routes, last arrivals) is in IndexedDB. */
export interface Settings { theme: ThemeMode; lang: Lang; uiLang: UiLang; sort: ArrivalSort }

const K = { settings: 'ba.settings', stop: 'ba.stop', favStops: 'ba.favStops', favRoutes: 'ba.favRoutes' };

function read<T>(k: string): T | null {
  try { const v = localStorage.getItem(k); return v === null ? null : (JSON.parse(v) as T); } catch { return null; }
}
function write(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode or full */ } }

const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);

export class SettingsStore {
  settings: Settings;
  favStops: FavStop[];
  favRoutes: FavRoute[];
  stop: Stop | null;

  constructor() {
    const s = read<Partial<Settings>>(K.settings) ?? {};
    this.settings = {
      theme: oneOf(s.theme, ['System', 'Light', 'Dark', 'Amoled'] as const, 'System'),
      // First run: stop names in the browser's language.
      lang: oneOf(s.lang, ['En', 'Tc', 'Both'] as const, Tr.browserIsChinese() ? 'Tc' : 'En'),
      uiLang: oneOf(s.uiLang, ['Auto', 'En', 'Zh'] as const, 'Auto'),
      sort: oneOf(s.sort, ['Next', 'Route'] as const, 'Next'),
    };
    this.favStops = (read<FavStop[]>(K.favStops) ?? []).filter((f) => f && f.co && f.id);
    this.favRoutes = (read<FavRoute[]>(K.favRoutes) ?? []).filter((f) => f && f.co && f.stop);
    this.stop = read<Stop>(K.stop);
  }

  set<K2 extends keyof Settings>(k: K2, v: Settings[K2]) { this.settings = { ...this.settings, [k]: v }; write(K.settings, this.settings); }
  setStop(s: Stop) { this.stop = s; write(K.stop, s); }

  /** Adds the stop if it isn't a favourite, removes it if it is. Returns true when it's now a favourite. */
  toggleFavStop(s: FavStop): boolean {
    const added = !this.favStops.some((f) => stopKey(f) === stopKey(s));
    this.favStops = added ? [...this.favStops, s] : this.favStops.filter((f) => stopKey(f) !== stopKey(s));
    write(K.favStops, this.favStops);
    return added;
  }

  toggleFavRoute(r: FavRoute): boolean {
    const added = !this.favRoutes.some((f) => favRouteKeyOf(f) === favRouteKeyOf(r));
    this.favRoutes = added ? [...this.favRoutes, r] : this.favRoutes.filter((f) => favRouteKeyOf(f) !== favRouteKeyOf(r));
    write(K.favRoutes, this.favRoutes);
    return added;
  }

  /** Re-saves favourites (and the open stop) whose stop was merged into another; see StopMerge.migrate. */
  migrateStops(find: (key: string) => Stop | undefined) {
    const m = StopMerge.migrate(this.favStops, this.favRoutes, find);
    if (m) {
      [this.favStops, this.favRoutes] = m;
      write(K.favStops, this.favStops);
      write(K.favRoutes, this.favRoutes);
    }
    const open = this.stop;
    if (open) {
      const f = find(stopKey(open));
      if (f && (stopKey(f) !== stopKey(open) || JSON.stringify(f.alt ?? []) !== JSON.stringify(open.alt ?? []))) this.setStop(f);
    }
  }
}
