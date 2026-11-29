import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import changelogText from '../CHANGELOG.md?raw';
import { idb } from './data/kv';
import { http } from './data/net';
import { stopKey } from './data/models';
import type { ThemeMode } from './data/models';
import { tr, Tr } from './data/tr';
import { Model } from './app/model';
import { aboutScreen, openFeedbackDialog } from './ui/about';
import type { AboutEnv } from './ui/about';
import { parseChangelog } from './ui/changelog';
import { h, icon } from './ui/dom';
import { browserDetails } from './ui/feedback';
import { BusMap } from './ui/map';
import {
  busScreen, busUi, companyFilter, favouritesScreen, homeList, homeTitle, routeStopsScreen, routesResults, stopScreen, topBar, zoomedOut,
} from './ui/screens';
import { TABS, tabTitle } from './ui/status';
import type { Tab } from './ui/status';

const VERSION = __APP_VERSION__;
const model = new Model(idb, http);
(window as unknown as { __model: Model }).__model = model; // for debugging in the console

// ---------------------------------------------------------------- Theme

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const PALETTE_BG = { light: '#F3F4F7', dark: '#0F1013', amoled: '#000000' };
function resolveTheme(mode: ThemeMode): keyof typeof PALETTE_BG {
  const dark = mode === 'System' ? darkQuery.matches : mode !== 'Light';
  // "Auto" in the dark is pure black, as on Android; only an explicit "Dark" gives the grey dark theme.
  return !dark ? 'light' : mode === 'Dark' ? 'dark' : 'amoled';
}
function applyTheme() {
  const t = resolveTheme(model.settings.theme);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PALETTE_BG[t]);
  document.documentElement.lang = Tr.zh ? 'zh-HK' : 'en';
}
darkQuery.addEventListener('change', () => model.changed());

// ---------------------------------------------------------------- Shell

const NAV_ICONS: Record<Tab, [string, string]> = {
  Home: ['home', 'homeOutline'], Stop: ['bus', 'busOutline'], Routes: ['route', 'routeOutline'], Favourites: ['star', 'starOutline'], About: ['info', 'infoOutline'],
};
function nav(cls: string): HTMLElement {
  const sel = model.tab;
  return h('nav', { class: cls, 'aria-label': tr('Sections', '分頁') }, ...TABS.map((t) => {
    const on = t === sel;
    const b = h('button', { class: on ? 'nav-item sel' : 'nav-item', 'aria-current': on ? 'page' : undefined },
      h('span', { class: 'nav-pill' }, icon(NAV_ICONS[t][on ? 0 : 1])), h('span', { class: 'nav-label' }, tabTitle(t)));
    // A tab always closes the bus page and goes to that tab.
    b.addEventListener('click', () => model.selectTab(t));
    return b;
  }));
}

const app = document.getElementById('app')!;
const sideNavSlot = h('div', { class: 'side-nav-slot' });
const bottomNavSlot = h('div', { class: 'bottom-nav-slot' });
const screen = h('main', { class: 'screen' });
const snack = h('div', { class: 'snackbar-slot', 'aria-live': 'polite' });
app.append(h('div', { class: 'frame' }, sideNavSlot, h('div', { class: 'col' }, screen, snack, bottomNavSlot)));

/** One element per view, kept, so scroll positions and the map survive tab switches. */
const scroller = () => h('div', { class: 'view scroll' });
const views = { stop: scroller(), favs: scroller(), about: scroller(), bus: scroller(), routeStops: scroller() };

// Home: header, map, title, list (the list scrolls on its own, as on Android).
let busMap: BusMap | null = null;
const homeView = h('div', { class: 'view home' });
const homeHeader = h('div', { class: 'home-header' });
const mapBox = h('div', { class: 'map-box' });
const zoomHint = h('div', { class: 'zoom-hint' });
const locateBtn = h('button', { class: 'locate', 'aria-label': tr('Show my location', '顯示我的位置') }, icon('myLocation'));
const homeTitleSlot = h('div', { class: 'home-title' });
const homeListEl = h('div', { class: 'home-list scroll' });
homeView.append(h('div', { class: 'home-left' }, homeHeader, h('div', { class: 'home-map-wrap' }, mapBox), homeTitleSlot, homeListEl));
locateBtn.addEventListener('click', () => locate());

// Routes search: the input is kept so typing never loses focus.
const routesView = scroller();
const routesTop = h('div');
const search = h('input', {
  class: 'search-input', type: 'search', enterkeyhint: 'search', autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false',
});
const clearBtn = h('button', { class: 'icon-btn clear', 'aria-label': tr('Clear', '清除') }, icon('close'));
const searchWrap = h('label', { class: 'search' }, h('span', { class: 'search-icon' }, icon('search')), search, clearBtn);
const routesCo = h('div');
const routesList = h('div');
routesView.append(routesTop, searchWrap, routesCo, routesList);
search.addEventListener('input', () => model.setRouteQuery(search.value));
search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });
clearBtn.addEventListener('click', (e) => { e.preventDefault(); search.value = ''; model.setRouteQuery(''); search.focus(); });

screen.append(homeView, routesView, ...Object.values(views));

// ---------------------------------------------------------------- About env

const updateCtl: { reg: ServiceWorkerRegistration | null; update: ((reload?: boolean) => Promise<void>) | null } = { reg: null, update: null };
let installEvent: (Event & { prompt(): Promise<void> }) | null = null;
const aboutEnv: AboutEnv = {
  version: VERSION,
  releases: parseChangelog(changelogText),
  feedback: { version: VERSION, device: '…', browser: '…', language: '' },
  install: null,
  updateState: 'idle',
  setUpdateState: (s) => { aboutEnv.updateState = s; model.changed(); },
  async checkForUpdate() {
    const reg = updateCtl.reg;
    if (!reg) throw new Error('no service worker');
    await reg.update();
    return !!(reg.waiting || reg.installing);
  },
};
browserDetails().then((d) => { aboutEnv.feedback = { ...aboutEnv.feedback, ...d }; });
const feedbackLanguage = () => `${model.settings.uiLang} (${Tr.zh ? 'Chinese' : 'English'}), stop names ${model.settings.lang}`;

// ---------------------------------------------------------------- Render

let lastView: HTMLElement | null = null;
let lastBusKey = '';
function show(v: HTMLElement) {
  for (const el of screen.children) (el as HTMLElement).hidden = el !== v;
  if (v !== lastView) { lastView = v; if (v === homeView) busMap?.attached(); }
}

function render() {
  applyTheme();
  const wide = innerWidth > innerHeight && innerWidth >= 600;
  app.classList.toggle('wide', wide);
  sideNavSlot.replaceChildren(wide ? nav('side-nav') : '');
  bottomNavSlot.replaceChildren(wide ? '' : nav('bottom-nav'));
  document.title = tr('Bus Arrivals', '巴士到站');

  if (model.bus) {
    const k = stopKey(model.bus.stop) + model.bus.row.route + model.bus.row.dir;
    views.bus.replaceChildren(...busScreen(model));
    show(views.bus);
    if (k !== lastBusKey) { lastBusKey = k; views.bus.scrollTop = 0; }
    return;
  }
  lastBusKey = '';
  busUi.key = '';
  switch (model.tab) {
    case 'Home': renderHome(); break;
    case 'Stop': views.stop.replaceChildren(topBar(model, VERSION), ...stopScreen(model)); show(views.stop); break;
    case 'Routes':
      if (model.routeView) { views.routeStops.replaceChildren(...routeStopsScreen(model)); show(views.routeStops); }
      else {
        routesTop.replaceChildren(topBar(model, VERSION));
        search.placeholder = tr('Route or stop, e.g. 1A, Peking Rd', '路線或巴士站，例如 1A、北京道');
        search.setAttribute('aria-label', search.placeholder);
        if (search.value !== model.routeQuery) search.value = model.routeQuery;
        clearBtn.hidden = model.routeQuery === '';
        routesCo.replaceChildren(companyFilter(model));
        routesList.replaceChildren(...routesResults(model));
        show(routesView);
      }
      break;
    case 'Favourites': views.favs.replaceChildren(topBar(model, VERSION), ...favouritesScreen(model)); show(views.favs); break;
    case 'About':
      aboutEnv.feedback = { ...aboutEnv.feedback, language: feedbackLanguage() };
      aboutEnv.install = installEvent ? () => { installEvent?.prompt(); installEvent = null; model.changed(); } : null;
      views.about.replaceChildren(topBar(model, VERSION), ...aboutScreen(model, aboutEnv, () => openFeedbackDialog({ ...aboutEnv.feedback, language: feedbackLanguage() }, (t) => model.say(t))));
      show(views.about);
      break;
  }
}

function renderHome() {
  homeHeader.replaceChildren(topBar(model, VERSION));
  if (!busMap) {
    busMap = new BusMap(model.camera, model.settings.lang, {
      onCamera: (c) => model.setCamera(c),
      onTap: (s) => model.openStop(s),
      onLongPress: (s) => model.toggleFavStop(s),
    });
    mapBox.append(busMap.el, zoomHint, locateBtn);
  }
  show(homeView);
  zoomHint.textContent = tr('Zoom in to see bus stops', '放大地圖以顯示巴士站');
  zoomHint.hidden = !zoomedOut(model);
  locateBtn.setAttribute('aria-label', tr('Show my location', '顯示我的位置'));
  locateBtn.classList.toggle('on', model.location !== null);
  busMap.update(model.stops.stops, new Set(model.favStops.map(stopKey)), model.location, model.settings.lang, model.mapPin, model.move);
  homeTitleSlot.replaceChildren(homeTitle(model));
  homeListEl.replaceChildren(...homeList(model, !model.locationGranted, () => locate()));
}

let scheduled = false;
model.onChange(() => {
  syncHistory();
  renderSnack();
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => { scheduled = false; render(); });
});
addEventListener('resize', () => model.changed());

// ---------------------------------------------------------------- Snackbar

let snackId = 0;
let snackTimer: number | undefined;
function renderSnack() {
  const n = model.message;
  if (!n || n.id === snackId) return;
  snackId = n.id;
  clearTimeout(snackTimer);
  const undo = n.undo ? h('button', { class: 'snack-action' }, tr('Undo', '復原')) : null;
  undo?.addEventListener('click', () => { n.undo?.(); hide(); });
  const el = h('div', { class: 'snackbar', role: 'status' }, h('span', { class: 'grow' }, n.text), undo);
  snack.replaceChildren(el);
  const hide = () => { el.classList.add('out'); setTimeout(() => { if (snack.contains(el)) snack.replaceChildren(); }, 200); model.messageShown(n.id); };
  snackTimer = window.setTimeout(hide, 4000);
}

// ---------------------------------------------------------------- Back button (History API)

/** Android's back order: bus page, then the open route, then Home; then it leaves the app. One guard entry stands for "in the app, not at Home". */
const depth = () => (model.bus ? 1 : 0) + (model.routeView && model.tab === 'Routes' ? 1 : 0) + (model.tab !== 'Home' ? 1 : 0);
let guarded = false;
let ignorePops = 0;
history.replaceState({ ba: 'root' }, '');
function syncHistory() {
  if (depth() > 0 && !guarded) { history.pushState({ ba: 'guard' }, ''); guarded = true; }
  else if (depth() === 0 && guarded) { guarded = false; ignorePops++; history.back(); }
}
addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  guarded = false;
  model.back();
  syncHistory();
});

// ---------------------------------------------------------------- Location

function fetchLocation(recentre: boolean) {
  if (!('geolocation' in navigator)) return;
  navigator.geolocation.getCurrentPosition(
    (p) => { model.locationGranted = true; model.setLocation({ lat: p.coords.latitude, lon: p.coords.longitude }, recentre); },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) { model.locationGranted = false; if (recentre) model.say(tr('Without location, the map starts in Central', '沒有定位，地圖會從中環開始')); }
      else if (recentre && !model.location) model.say(tr("Couldn't find your location", '找不到你的位置'));
      model.changed();
    },
    { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 },
  );
}
/** Location is offered on Home (and by the locate button) rather than asked for at launch. */
function locate() { fetchLocation(true); }
navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then((st) => {
  const apply = () => { model.locationGranted = st.state === 'granted'; model.changed(); };
  apply();
  if (st.state === 'granted') fetchLocation(false);
  st.addEventListener('change', () => { apply(); if (st.state === 'granted') fetchLocation(false); });
}).catch(() => { /* no Permissions API: the offer stays until location is used */ });

// ---------------------------------------------------------------- Life cycle

addEventListener('online', () => model.setOnline(true));
addEventListener('offline', () => model.setOnline(false));
document.addEventListener('visibilitychange', () => model.setForeground(document.visibilityState === 'visible'));
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e as typeof installEvent; model.changed(); });
// Safari drops a site's storage after a week without a visit unless it's installed or storage is persisted.
navigator.storage?.persist?.().catch(() => undefined);

/**
 * Switches to the waiting version and reloads. workbox-window's own reload only follows its "controlling" event,
 * which a phone could miss: the button then did nothing. So this tells the waiting worker itself, reloads on any
 * controller change, and reloads anyway after a few seconds.
 */
function applyUpdate() {
  aboutEnv.setUpdateState('updating');
  let done = false;
  const reload = () => { if (!done) { done = true; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  const waiting = updateCtl.reg?.waiting;
  if (waiting) waiting.postMessage({ type: 'SKIP_WAITING' });
  else updateCtl.update?.(true);
  setTimeout(reload, 4000);
}

if ('serviceWorker' in navigator) {
  updateCtl.update = registerSW({
    onNeedRefresh() { model.updateReady = applyUpdate; model.changed(); },
    onRegisteredSW(_url, reg) {
      updateCtl.reg = reg ?? null;
      // Check for a new version every few hours while the app stays open.
      if (reg) setInterval(() => reg.update().catch(() => undefined), 3 * 3600_000);
    },
  });
}

model.foreground = document.visibilityState === 'visible';
model.start();
render();
