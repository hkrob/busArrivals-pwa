import { group } from '../data/arrivals';
import { EtaRepository } from '../data/eta';
import { JointRepository } from '../data/joint';
import { DEFAULT, inHongKong, nearest } from '../data/geo';
import type { KV } from '../data/kv';
import type { Company, FavRoute, FavStop, LatLon, Ms, RouteArrivals, RouteInfo, Stop } from '../data/models';
import { answersFor, COMPANIES, favStopOf, seenAs, standOf, favToStop, of, routeInfoKey, rowFavKey, stopCos, stopKey } from '../data/models';
import type { Net } from '../data/net';
import { RouteCatalog, RouteRepository } from '../data/routeDetail';
import type { RouteLine } from '../data/routeDetail';
import { SettingsStore } from '../data/settings';
import type { Settings } from '../data/settings';
import { StopRepository } from '../data/stops';
import { tr, Tr } from '../data/tr';
import type { LiveCheck, Tab } from '../ui/status';
import { emptyLiveCheck } from '../ui/status';

/** Arrivals for one stop, as the Stop tab (and each favourite) shows them. */
export interface StopArrivals { rows: RouteArrivals[]; updatedAt: Ms | null; loading: boolean; error: string | null }
export const emptyArrivals = (loading = false): StopArrivals => ({ rows: [], updatedAt: null, loading, error: null });

export interface RoutesState { all: RouteInfo[]; loading: boolean; error: string | null }
export interface RouteView { info: RouteInfo; stops: Stop[]; loading: boolean; error: string | null }
/** The bus detail page: one route at one stop, its next times, and where the bus is along the route. */
export interface BusDetail { stop: Stop; row: RouteArrivals; line: RouteLine | null; loading: boolean; error: string | null; updatedAt: Ms | null }

export interface MapCamera { center: LatLon; zoom: number }
export interface MapMove { id: number; to: LatLon; zoom: number | null }
export interface Note { id: number; text: string; undo: (() => void) | null }

export const REFRESH_MS = 30_000;
export const DEFAULT_ZOOM = 17;
export const MIN_STOP_ZOOM = 15.5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errMsg = () => tr("Couldn't refresh. Check your connection.", '無法更新，請檢查網絡連線。');

/** The app's state and what it does (MainViewModel.kt). Screens read the fields and call the methods; [onChange] redraws. */
export class Model {
  readonly store = new SettingsStore();
  readonly stops: StopRepository;
  readonly etas: EtaRepository;
  readonly joint: JointRepository;
  readonly routesRepo: RouteRepository;
  readonly catalog: RouteCatalog;

  tab: Tab = 'Home';
  stop: Stop | null = null;
  arrivals: StopArrivals = emptyArrivals();
  favArrivals = new Map<string, StopArrivals>();
  bus: BusDetail | null = null;
  routes: RoutesState = { all: [], loading: false, error: null };
  routeQuery = '';
  routeCo: Company | null = null;
  routeView: RouteView | null = null;
  camera: MapCamera = { center: DEFAULT, zoom: DEFAULT_ZOOM };
  move: MapMove | null = null;
  mapPin: string | null = null;
  location: LatLon | null = null;
  locationGranted = false;
  now: Ms = Date.now();
  message: Note | null = null;
  live: LiveCheck = emptyLiveCheck();
  online = typeof navigator === 'undefined' ? true : navigator.onLine;
  foreground = true;
  updateReady: (() => void) | null = null;

  private moves = 0;
  private centredOnUser = false;
  private notes = 0;
  private pollToken = 0;
  private listeners = new Set<() => void>();

  constructor(private kv: KV, http: Net) {
    this.stops = new StopRepository(kv, http);
    this.joint = new JointRepository(http, kv);
    this.etas = new EtaRepository(http, this.stops, this.joint);
    // Shared stands (one stop for KMB's and Citybus's poles at the same spot) come with the joint-route table.
    this.joint.onTable((t) => this.stops.setStands(t?.stands ?? []));
    this.routesRepo = new RouteRepository(http, this.stops);
    this.catalog = new RouteCatalog(http, this.stops, kv);
    Tr.apply(this.store.settings.uiLang);
    this.stop = this.store.stop;
    let lastCount = -1;
    this.stops.onChange(() => {
      // When the stop list arrives (or changes), move favourites saved under a merged-away id onto the merged stop.
      if (this.stops.stops.length && this.stops.stops.length !== lastCount) {
        // The first stop list in this browser: check live arrivals now rather than at the next 30 s poll.
        if (lastCount <= 0 && this.tab === 'Home' && !this.bus) queueMicrotask(() => this.restartPolling());
        lastCount = this.stops.stops.length;
        this.store.migrateStops((k) => this.stops.find(k));
        const open = this.stop && this.stops.find(stopKey(this.stop));
        if (open && open !== this.stop) {
          const was = this.stop!;
          this.stop = open;
          // Now a shared stand (or no longer one): its buses are a different set.
          if (stopKey(open) !== stopKey(was) || JSON.stringify(open.other) !== JSON.stringify(was.other)) queueMicrotask(() => this.refreshStop());
        }
      }
      this.changed();
    });
  }

  get settings(): Settings { return this.store.settings; }
  get favStops() { return this.store.favStops; }
  get favRoutes() { return this.store.favRoutes; }

  onChange(f: () => void) { this.listeners.add(f); }
  changed() { this.listeners.forEach((f) => f()); }

  /** Called once at start: cached data first, then the network. */
  async start() {
    this.stops.start();
    void this.joint.table();
    if (this.stop) {
      const saved = await this.kv.get<StopArrivals>(`arrivals:${stopKey(this.stop)}`);
      if (saved && this.arrivals.updatedAt === null) this.arrivals = { ...saved, loading: false, error: null };
    }
    this.catalog.cached().then((r) => { if (r && this.routes.all.length === 0) { this.routes = { ...this.routes, all: r }; this.changed(); } });
    setInterval(() => { this.now = Date.now(); this.changed(); }, 10_000);
    this.restartPolling();
  }

  say(text: string, undo: (() => void) | null = null) { this.message = { id: ++this.notes, text, undo }; this.changed(); }
  messageShown(id: number) { if (this.message?.id === id) { this.message = null; this.changed(); } }

  setOnline(v: boolean) {
    this.online = v;
    if (v) {
      // Back online: anything that failed for want of a network tries again now, not at the next poll.
      if (this.stops.stops.length === 0 || this.stops.kmbError !== null || this.stops.indexState.kind === 'Failed') this.stops.start();
      this.restartPolling();
    }
    this.changed();
  }

  setForeground(v: boolean) {
    // Back on screen: pick up the daily stop list if this page has outlived the last one.
    if (v && !this.foreground) this.stops.start();
    this.foreground = v;
    this.restartPolling();
  }

  // ---- Settings
  setTheme(v: Settings['theme']) { this.store.set('theme', v); this.changed(); }
  setLang(v: Settings['lang']) { this.store.set('lang', v); this.changed(); }
  setUiLang(v: Settings['uiLang']) { this.store.set('uiLang', v); Tr.apply(v); this.changed(); }
  setSort(v: Settings['sort']) { this.store.set('sort', v); this.changed(); }

  // ---- Navigation
  selectTab(t: Tab) {
    this.bus = null;
    this.tab = t;
    if (t === 'Routes') this.loadRoutes();
    this.restartPolling();
    this.changed();
  }

  /** Android's back button: closes the bus page, then the open route, then steps to Home. False when already home. */
  back(): boolean {
    if (this.bus) { this.closeBus(); return true; }
    if (this.tab === 'Routes' && this.routeView) { this.closeRoute(); return true; }
    if (this.tab !== 'Home') { this.selectTab('Home'); return true; }
    return false;
  }

  openStop(s: Stop) {
    if (this.mapPin !== stopKey(s)) this.mapPin = null;
    if (!this.stop || stopKey(this.stop) !== stopKey(s)) {
      this.arrivals = emptyArrivals(true);
      // The last times saved for this stop show at once (marked as old) while fresh ones load.
      this.kv.get<StopArrivals>(`arrivals:${stopKey(s)}`).then((saved) => {
        if (saved && this.stop && stopKey(this.stop) === stopKey(s) && this.arrivals.updatedAt === null) {
          this.arrivals = { ...saved, loading: true, error: null };
          this.changed();
        }
      });
    }
    this.stop = s;
    this.store.setStop(s);
    this.selectTab('Stop');
  }

  openBus(s: Stop, r: RouteArrivals) {
    this.bus = { stop: s, row: r, line: null, loading: true, error: null, updatedAt: null };
    this.restartPolling();
    this.changed();
  }
  closeBus() { this.bus = null; this.restartPolling(); this.changed(); }

  // ---- Map
  setCamera(c: MapCamera) { this.camera = c; this.changed(); }
  moveTo(p: LatLon, zoom: number | null = null) {
    this.camera = { center: p, zoom: zoom ?? this.camera.zoom };
    this.move = { id: ++this.moves, to: p, zoom };
    this.changed();
  }
  /** A fix outside Hong Kong is ignored: nearby stops would be meaningless. */
  setLocation(p: LatLon | null, recentre = false) {
    if (!p || !inHongKong(p)) {
      if (recentre) this.say(tr('You seem to be outside Hong Kong, so the map stays on Central', '你似乎不在香港，地圖會停留在中環'));
      return;
    }
    this.location = p;
    if (recentre || !this.centredOnUser) {
      this.centredOnUser = true;
      this.moveTo(p, recentre ? DEFAULT_ZOOM : null);
    } else this.changed();
  }
  /** The Home tab's map, centred close in on [s]. */
  showOnMap(s: Stop) {
    this.mapPin = stopKey(s);
    this.moveTo({ lat: s.lat, lon: s.lon }, 18);
    this.selectTab('Home');
  }

  // ---- Favourites
  /** The stop as now shown: merged (StopMerge) or a shared stand (mergeStands), or [s] if the list doesn't know it. */
  shownStopKey(s: { co: Company; id: string }) { const f = this.stops.find(stopKey(s)); return f ? stopKey(f) : stopKey(s); }

  /**
   * Saved as a favourite under any of its keys: a stop merged from two, or a shared stand saved before the two
   * companies' stops were shown as one.
   */
  savedStops(s: Stop): FavStop[] {
    const shown = this.shownStopKey(s);
    return this.favStops.filter((f) => stopKey(f) === stopKey(s) || this.shownStopKey(f) === shown);
  }

  toggleFavStop(s: Stop) {
    const mine = this.savedStops(s);
    const added = mine.length === 0;
    const changed = added ? [favStopOf(s)] : mine;
    changed.forEach((f) => this.store.toggleFavStop(f));
    const name = of(s.name, this.settings.lang);
    this.say(added ? tr(`Added ${name} to favourites`, `已收藏 ${name}`) : tr(`Removed ${name} from favourites`, `已從收藏移除 ${name}`),
      () => { changed.forEach((f) => this.store.toggleFavStop(f)); this.changed(); });
    if (this.tab === 'Favourites') this.refreshFavourites();
  }
  toggleFavStopById(co: Company, id: string) { const s = this.stops.find(`${co}:${id}`); if (s) this.toggleFavStop(s); }

  /**
   * The favourite buses saved for row [r] at [s]: its own, or at a shared stand one saved for the other company's stop
   * and direction before the two were shown as one (see answersFor).
   */
  savedRoutes(s: Stop, r: RouteArrivals): FavRoute[] {
    const shown = this.shownStopKey(s);
    return this.favRoutes.filter((f) => this.shownStopKey(f.stop) === shown && answersFor(r, f.co, f.route, f.dir, f.serviceType));
  }

  toggleFavRoute(s: Stop, r: RouteArrivals) {
    const mine = this.savedRoutes(s, r);
    const added = mine.length === 0;
    // Under the bus's own company's stop, so it finds its bus whether or not the stops are shown as one.
    const changed: FavRoute[] = added ? [{ co: r.co, route: r.route, dir: r.dir, serviceType: r.serviceType, dest: r.dest, stop: favStopOf(standOf(this.stops.resolve(s), r.co)) }] : mine;
    changed.forEach((f) => this.store.toggleFavRoute(f));
    this.say(added ? tr(`Added route ${r.route} to favourites`, `已收藏路線 ${r.route}`) : tr(`Removed route ${r.route} from favourites`, `已從收藏移除路線 ${r.route}`),
      () => { changed.forEach((f) => this.store.toggleFavRoute(f)); this.changed(); });
  }
  removeFavRoute(f: FavRoute) {
    this.store.toggleFavRoute(f);
    this.say(tr(`Removed route ${f.route} from favourites`, `已從收藏移除路線 ${f.route}`), () => { this.store.toggleFavRoute(f); this.changed(); });
  }
  isFavRoute(s: Stop, r: RouteArrivals) { return this.savedRoutes(s, r).length > 0; }

  // ---- Routes tab
  setRouteQuery(q: string) { this.routeQuery = q.replace(/\n/g, ' ').slice(0, 40); this.changed(); }
  setRouteCo(co: Company | null) { this.routeCo = co; this.changed(); }

  async loadRoutes(force = false) {
    if (this.routes.loading) return;
    if (!force && this.routes.all.length && this.routes.error === null) return;
    this.routes = { ...this.routes, loading: true, error: null };
    this.changed();
    const saved = await this.catalog.cached();
    if (saved && this.routes.all.length === 0) this.routes = { ...this.routes, all: saved };
    try {
      this.routes = { all: await this.catalog.load(force), loading: false, error: null };
    } catch {
      this.routes = { ...this.routes, loading: false, error: tr("Couldn't load the route list. Check your connection.", '無法載入路線列表，請檢查網絡連線。') };
    }
    this.changed();
  }

  async openRoute(r: RouteInfo) {
    this.routeView = { info: r, stops: [], loading: true, error: null };
    this.changed();
    let v: RouteView;
    try {
      const stops = await this.catalog.stopsOf(r);
      v = { info: r, stops, loading: false, error: stops.length ? null : tr('No stops listed for this direction', '此方向沒有巴士站資料') };
    } catch {
      v = { info: r, stops: [], loading: false, error: tr("Couldn't load this route's stops. Check your connection.", '無法載入此路線的巴士站，請檢查網絡連線。') };
    }
    if (this.routeView && routeInfoKey(this.routeView.info) === routeInfoKey(r)) { this.routeView = v; this.changed(); }
  }
  closeRoute() { this.routeView = null; this.changed(); }
  /** Opens the bus page for a route chosen on the Routes tab, at one of its stops. */
  openRouteBus(r: RouteInfo, s: Stop) {
    this.openBus(s, { co: r.co, route: r.route, dir: r.dir, serviceType: r.serviceType, dest: r.dest, times: [], remark: { en: '', tc: '' } });
  }

  // ---- Refreshing
  /** Refreshes whatever the current tab shows, every 30 s, only while the app is on screen. */
  restartPolling() {
    const token = ++this.pollToken;
    if (!this.foreground) return;
    (async () => {
      while (token === this.pollToken) {
        if (this.bus) await this.refreshBus();
        else if (this.tab === 'Stop') await this.refreshStop();
        else if (this.tab === 'Favourites') await this.refreshFavourites();
        // No stops yet (a first start offline, say): keep trying; start() skips while one is running.
        else if (this.tab === 'Home') { if (this.stops.stops.length === 0) this.stops.start(); else await this.checkLive(); }
        else return;
        await sleep(REFRESH_MS);
      }
    })();
  }

  /** The refresh button. */
  async refresh() {
    if (this.bus) return this.refreshBus();
    if (this.tab === 'Routes') return this.routeView ? this.openRoute(this.routeView.info) : this.loadRoutes(true);
    if (this.tab === 'Stop') return this.refreshStop();
    if (this.tab === 'Favourites') return this.refreshFavourites();
    return this.stops.refreshKmb(true);
  }

  /**
   * Asks each operator for one nearby stop's arrivals (one or two small requests each), so Home can say whether live
   * times are current. An answer with no buses still counts: the feed is up.
   */
  async checkLive() {
    const list = this.stops.stops;
    if (!list.length) return;
    const near = nearest(list, this.location ?? this.camera.center, 40).map(([s]) => s);
    const results = await Promise.all(COMPANIES.map(async (co): Promise<[Company, boolean] | null> => {
      try {
        if (co === 'KMB') {
          // A stop of this company alone tests just its feed; a shared stand only if there's none.
          const s = near.find((x) => x.co === co && !x.other) ?? near.find((x) => stopCos(x).includes(co));
          if (!s) return null;
          await this.etas.arrivals(s);
        } else {
          let pick: [Stop, string] | null = null;
          for (const s of [...near.filter((x) => !x.other), ...near.filter((x) => x.other)]) if (s.co === co) { const r = this.stops.ctbRoutesAt(s.id)[0]; if (r) { pick = [s, r]; break; } }
          if (!pick) return null;
          await this.etas.arrivalsFor(pick[0], pick[1]);
        }
        return [co, true];
      } catch {
        return [co, false];
      }
    }));
    const at = Date.now();
    this.now = at;
    const done = results.filter((x): x is [Company, boolean] => x !== null);
    const okAt = { ...this.live.okAt };
    for (const [co, ok] of done) if (ok) okAt[co] = at;
    this.live = { okAt, failing: new Set(done.filter(([, ok]) => !ok).map(([co]) => co)) };
    this.changed();
  }

  private async load(s: Stop, previous: StopArrivals): Promise<StopArrivals> {
    try {
      const etas = await this.etas.arrivals(s);
      const now = Date.now();
      this.now = now;
      const rows = await this.etas.withPartners(s, group(etas, now), now, etas);
      const r: StopArrivals = { rows, updatedAt: now, loading: false, error: null };
      this.kv.set(`arrivals:${stopKey(s)}`, r);
      return r;
    } catch {
      // Keep the last good times on screen; just say they couldn't be refreshed.
      return { ...previous, loading: false, error: errMsg() };
    }
  }

  async refreshStop() {
    const s = this.stop;
    if (!s) return;
    this.arrivals = { ...this.arrivals, loading: true };
    this.changed();
    const result = await this.load(s, this.arrivals);
    if (this.stop && stopKey(this.stop) === stopKey(s)) { this.arrivals = result; this.changed(); }
  }

  async refreshFavourites() {
    // A favourite bus needs its stop's times too, so fetch each stop once.
    const seen = new Set<string>();
    const wanted = [...this.favStops, ...this.favRoutes.map((r) => r.stop)].filter((f) => (seen.has(stopKey(f)) ? false : (seen.add(stopKey(f)), true)));
    const next = new Map<string, StopArrivals>();
    for (const f of wanted) {
      const k = stopKey(f);
      const prev = this.favArrivals.get(k) ?? (await this.kv.get<StopArrivals>(`arrivals:${k}`)) ?? emptyArrivals();
      next.set(k, { ...prev, loading: true });
    }
    this.favArrivals = next;
    this.changed();
    await Promise.all(wanted.map(async (f) => {
      const k = stopKey(f);
      const r = await this.load(favToStop(f), this.favArrivals.get(k) ?? emptyArrivals());
      this.favArrivals = new Map(this.favArrivals).set(k, r);
      this.changed();
    }));
  }

  async refreshBus() {
    const d = this.bus;
    if (!d) return;
    this.bus = { ...d, loading: true };
    this.changed();
    let result: BusDetail;
    try {
      const [times, line] = await Promise.all([
        this.etas.arrivalsFor(d.stop, d.row.route),
        this.routesRepo.line(d.row.co, d.row.route, d.row.dir, d.row.serviceType, d.stop).catch(() => null),
      ]);
      const now = Date.now();
      this.now = now;
      // Joint routes: the other company's buses too. Pass every row so only the main service gets them. At a shared
      // stand the bus may now be in the other company's row (see answersFor).
      const rows = await this.etas.withPartners(d.stop, group(times, now), now, times);
      // Seen from the company the page was opened for: its route line, direction and note stay put.
      const found = rows.find((r) => answersFor(r, d.row.co, d.row.route, d.row.dir, d.row.serviceType));
      const row = found ? seenAs(found, d.row.co, d.row.dir, d.row.serviceType) : { ...d.row, times: [], cos: undefined, partner: undefined };
      result = { ...d, row, line: line ?? d.line, loading: false, updatedAt: now,
        error: line === null && d.line === null ? tr("Couldn't load the route", '無法載入路線') : null };
    } catch {
      result = { ...d, loading: false, error: errMsg() };
    }
    // Only if the same bus is still open.
    const cur = this.bus;
    if (cur && stopKey(cur.stop) === stopKey(d.stop) && rowFavKey(cur.row, stopKey(cur.stop)) === rowFavKey(d.row, stopKey(d.stop))) { this.bus = result; this.changed(); }
  }
}
