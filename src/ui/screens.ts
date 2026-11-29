import { ARRIVAL_SORTS, label, minutes, sortLabel, sortRows } from '../data/arrivals';
import { distanceLabel, metres, nearest } from '../data/geo';
import type { Company, FavRoute, FavStop, Lang, RouteArrivals, RouteInfo, Stop } from '../data/models';
import { answersFor, seenAs, companyName, favToStop, isSpecial, main, of, routeInfoKey, rowFavKey, stopCos, stopKey, stopKeys } from '../data/models';
import { coAt } from '../data/joint';
import { ourTime } from '../data/routeDetail';
import type { RouteStop } from '../data/routeDetail';
import { tr } from '../data/tr';
import type { Model, StopArrivals } from '../app/model';
import { MIN_STOP_ZOOM } from '../app/model';
import { KEEP_PASSED, routeSummary, stateOf } from './busState';
import type { StopState } from './busState';
import {
  companiesName, companyTag, divider, emptyState, h, header, icon, iconBtn, pressable, routeBadge, secondName, segmented, stopDot,
  skeletonBar, skeletonRows, sortBar,
} from './dom';
import { stopMap } from './map';
import { filterRoutes, filterStops, MAX_STOP_RESULTS } from './search';
import { hm, tabTitle, topStatus, updatedLabel } from './status';
import type { Tab } from './status';

const HK_TZ = 'Asia/Hong_Kong';
/** The bus page's clock is Hong Kong time, wherever the device is. */
const clockOf = (t: number) => hm(t, HK_TZ);
const favLabel = (fav: boolean) => (fav ? tr('Remove from favourites', '從收藏移除') : tr('Add to favourites', '加入收藏'));
const star = () => h('span', { class: 'fav-star' }, icon('star', 16));

// ---------------------------------------------------------------- Top bar and title

export function topBar(m: Model, version: string): HTMLElement {
  const st = topStatus({
    tab: m.tab, now: m.now, online: m.online, kmbError: m.stops.kmbError, index: m.stops.indexState, stopsEmpty: m.stops.stops.length === 0,
    live: m.live, arrivals: m.arrivals, stopChosen: m.stop !== null,
    routes: { loading: m.routes.loading, error: m.routes.error, count: new Set(m.routes.all.map((r) => `${r.co}:${r.route}`)).size, empty: m.routes.all.length === 0 },
    favStops: m.favStops.length, favRoutes: m.favRoutes.length, version, updateAvailable: m.updateReady !== null,
  });
  const colour = `var(--${st.color})`;
  const mark = st.mark === 'Dot' ? h('span', { class: 'dot', style: `background:${colour}` })
    : h('span', { style: `color:${colour}`, class: 'mark' }, icon(st.mark === 'Warning' ? 'error' : 'cancel', 20, st.mark === 'Warning' ? tr('Warning', '警告') : tr('Problem', '問題')));
  const text = st.detail === null
    ? h('div', { class: 'status-text' }, st.status)
    : h('div', { class: 'status-col' }, h('div', { class: 'status-main' }, st.status), h('div', { class: 'status-detail' }, st.detail));
  const refresh = m.tab === 'Stop' || m.tab === 'Favourites' || m.tab === 'Routes' ? iconBtn('refresh', tr('Refresh', '重新整理'), () => m.refresh()) : null;
  return h('div', { class: 'top', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'top-bar' }, h('span', { class: 'mark-box' }, mark), text, refresh),
    h('h1', { class: 'tab-title' }, tabTitle(m.tab)));
}

// ---------------------------------------------------------------- Home

function nearbyRow(m: Model, s: Stop, d: number, fav: boolean, lang: Lang): HTMLElement {
  const row = h('div', { class: 'row nearby', 'aria-label': `${of(s.name, lang)}, ${companiesName(stopCos(s))}, ${distanceLabel(d)}` + (fav ? tr(', favourite', '，已收藏') : '') },
    stopDot(stopCos(s)),
    h('div', { class: 'grow' },
      h('div', { class: 'line' }, h('span', { class: 'name' }, main(s.name, lang)), fav && star()),
      secondName(s.name, lang, 'name2'),
      h('div', { class: 'sub' }, companiesName(stopCos(s)))),
    h('div', { class: 'dist' }, distanceLabel(d)));
  return pressable(row, () => m.openStop(s), () => m.toggleFavStop(s), favLabel(fav));
}

export function homeList(m: Model, offerLocation: boolean, locate: () => void): HTMLElement[] {
  const lang = m.settings.lang;
  const favKeys = favStopKeys(m);
  const from = m.location ?? m.camera.center;
  const near = nearest(m.stops.stops, from, 8);
  const loading = m.stops.stops.length === 0;
  const out: HTMLElement[] = [];
  if (offerLocation) {
    const offer = h('button', { class: 'location-offer' }, h('span', { style: 'color:var(--accent)' }, icon('myLocation')),
      h('div', { class: 'grow' }, h('div', { class: 'offer-title' }, tr('See the stops nearest you', '查看你附近的巴士站')),
        h('div', { class: 'sub' }, tr('Your location stays on this device.', '你的位置只會留在此裝置。'))),
      h('span', { class: 'pill small' }, tr('Use location', '使用定位')));
    offer.addEventListener('click', locate);
    out.push(offer);
  }
  if (near.length === 0 && loading && m.online) out.push(skeletonRows(4, false));
  else if (near.length === 0) {
    out.push(h('div', { class: 'note' }, loading && !m.online ? tr("No connection. Bus stops will appear once you're online.", '沒有網絡連線。連線後會顯示巴士站。')
      : loading ? tr('Loading bus stops…', '正在載入巴士站…') : tr('No bus stops near here.', '附近沒有巴士站。')));
  }
  for (const [s, d] of near) { out.push(nearbyRow(m, s, d, favKeys.has(stopKey(s)), lang)); out.push(divider()); }
  out.push(h('div', { class: 'hint' }, tr('Tap a stop for its next buses. Touch and hold to add it to favourites.', '輕按巴士站查看下一班車；按住可加入收藏。')));
  return out;
}

export const homeTitle = (m: Model) => header(m.location ? tr('Nearest stops', '最近的巴士站') : tr('Stops near the map centre', '地圖中心附近的巴士站'));
export const zoomedOut = (m: Model) => m.camera.zoom < MIN_STOP_ZOOM;

// ---------------------------------------------------------------- Stop

/** The small map of a stop, with a tap target over it that opens the full map. */
function stopMapCard(m: Model, s: Stop, onOpen: () => void): HTMLElement {
  const over = h('button', { class: 'map-over', 'aria-label': tr('Map showing where this stop is. Open the full map', '顯示巴士站位置的地圖。打開完整地圖') });
  over.addEventListener('click', onOpen);
  return h('div', { class: 'map-card' }, stopMap(s, m.location, m.settings.lang), over, h('span', { class: 'pill tiny map-open' }, tr('Open map', '打開地圖')));
}

/** A small dot in the company's colour, before a time on a route both companies run. */
const timeDot = (co: Company) => h('span', { class: `tdot co-${co}`, title: companyName(co) });

export function arrivalRow(r: RouteArrivals, lang: Lang, now: number, fav: boolean, onTap: () => void, onLong: () => void, subtitle?: string): HTMLElement {
  const next = r.times[0] ?? null;
  // On a joint route (619: KMB and Citybus) each time is marked with its company's colour.
  const joint = !!r.cos && !!r.partner;
  const later = r.times.slice(1, 3).map((t, i) => ({ m: minutes(t, now), co: coAt(r, i + 1) }));
  const detailText = later.length ? tr('then ', '其後 ') + later.map((x) => x.m).join(', ') + tr(' min', ' 分鐘') : of(r.remark, lang);
  const whose = (co: Company) => (joint ? ` (${companyName(co)})` : '');
  const spoken = tr('Route ', '路線 ') + r.route + tr(' to ', ' 往 ') + of(r.dest, lang) + ', ' +
    (next !== null ? label(next, now) + whose(coAt(r, 0)) : tr('no time given', '沒有時間')) +
    (later.length ? ', ' + tr('then ', '其後 ') + later.map((x) => x.m + tr(' min', ' 分鐘') + whose(x.co)).join(', ') : '') +
    (fav ? tr(', favourite', '，已收藏') : '');
  let sub: HTMLElement | null = null;
  if (joint && later.length) {
    sub = h('div', { class: 'sub clamp2' }, ...(subtitle ? [subtitle + ' · '] : []), tr('then ', '其後 '),
      ...later.flatMap((x, i) => [i ? ', ' : '', timeDot(x.co), String(x.m)]), tr(' min', ' 分鐘'));
  } else {
    const text = [subtitle, detailText.trim() ? detailText : null].filter(Boolean).join(' · ');
    if (text) sub = h('div', { class: 'sub clamp2' }, text);
  }
  const m = next === null ? null : minutes(next, now);
  const fig = m === null ? h('div', { class: 'fig none' }, '—')
    : m === 0 ? h('div', { class: 'fig due' }, joint ? timeDot(coAt(r, 0)) : null, tr('Due', '即將到站'))
    : h('div', { class: 'fig' }, joint ? timeDot(coAt(r, 0)) : null, h('span', { class: 'fig-n' }, String(m)), h('span', { class: 'fig-u' }, tr(' min', ' 分鐘')));
  const row = h('div', { class: 'row arrival', 'aria-label': spoken },
    routeBadge(r.route, r.co),
    h('div', { class: 'grow' },
      h('div', { class: 'line' }, h('span', { class: 'name' }, '→ ' + main(r.dest, lang)), fav && star()),
      secondName(r.dest, lang, 'name2 indent'),
      sub),
    fig);
  return pressable(row, onTap, onLong, favLabel(fav));
}

export function stopScreen(m: Model): HTMLElement[] {
  const s = m.stop;
  const lang = m.settings.lang;
  if (!s) return [emptyState(tr('No stop chosen', '未選擇巴士站'), tr('Pick a bus stop on the map, or from your favourites, to see the next buses.', '在地圖或收藏中選擇巴士站，查看下一班車。'), tr('Open the map', '打開地圖'), () => m.selectTab('Home'))];
  const isFav = m.savedStops(s).length > 0;
  const bits = [m.location ? tr('', '距離 ') + distanceLabel(metres(m.location, s)) + tr(' away', '') : null, m.arrivals.updatedAt !== null ? updatedLabel(m.arrivals.updatedAt) : null].filter(Boolean);
  const out: HTMLElement[] = [
    h('div', { class: 'stop-head' },
      h('div', { class: 'stop-title-row' },
        h('div', { class: 'grow' }, h('h2', { class: 'stop-name' }, main(s.name, lang)), secondName(s.name, lang, 'stop-name2')),
        iconBtn(isFav ? 'star' : 'starOutline', isFav ? tr('Remove stop from favourites', '從收藏移除此站') : tr('Add stop to favourites', '收藏此站'), () => m.toggleFavStop(s), isFav ? 'var(--warning)' : 'var(--keyText)')),
      h('div', { class: 'tag-row' }, ...stopCos(s).map(companyTag), h('span', { class: 'sub14' }, bits.join(' · '))),
      m.arrivals.error ? h('div', { class: 'error-text' }, m.arrivals.error) : null),
    stopMapCard(m, s, () => m.showOnMap(s)),
  ];
  const rows = sortRows(m.arrivals.rows, m.settings.sort);
  if (rows.length > 1) out.push(sortBar(ARRIVAL_SORTS.map(sortLabel), ARRIVAL_SORTS.indexOf(m.settings.sort), (i) => m.setSort(ARRIVAL_SORTS[i])));
  if (rows.length === 0) {
    const waitingForIndex = s.co === 'CTB' && m.stops.indexState.kind !== 'Ready';
    if (m.arrivals.loading || (m.arrivals.updatedAt === null && m.arrivals.error === null)) out.push(skeletonRows(4));
    else if (waitingForIndex) out.push(emptyState(tr('Still loading Citybus stops', '仍在載入城巴巴士站'), tr('Citybus routes for this stop will show once the stop list has finished loading.', '巴士站列表載入完成後，會顯示此站的城巴路線。')));
    else if (m.arrivals.updatedAt !== null) out.push(emptyState(tr('No buses due', '暫時沒有班次'), tr('No route at this stop has an arrival time right now. Late at night, services may have finished.', '此站暫時沒有路線提供到站時間。深夜時段，服務可能已經結束。')));
  }
  for (const r of rows) {
    const fav = m.isFavRoute(s, r);
    out.push(arrivalRow(r, lang, m.now, fav, () => m.openBus(s, r), () => m.toggleFavRoute(s, r)), divider());
  }
  if (rows.length) out.push(h('div', { class: 'hint' }, tr('Tap a bus for its route. Touch and hold to add it to favourites.', '輕按路線查看詳情；按住可加入收藏。')));
  return out;
}

// ---------------------------------------------------------------- Bus page

export const busUi = { showPassed: false, mapAt: null as string | null, key: '' };

function busMarkerRow(): HTMLElement {
  return h('div', { class: 'bus-marker' }, h('div', { class: 'track' }, h('div', { class: 'seg-a passed' }), h('div', { class: 'seg-b' }),
    h('div', { class: 'bus-icon' }, icon('bus', 18))), h('span', { class: 'your-bus' }, tr('Your bus', '你的巴士')));
}

function stopLineRow(s: RouteStop, time: number | null, state: StopState, lang: Lang, now: number, fav: boolean, first: boolean, last: boolean,
  busArriving: boolean, busAtStop: boolean, onTap: (() => void) | null, onLong: () => void, mapOpen: boolean): HTMLElement {
  const passed = state === 'Passed';
  const spoken = of(s.name, lang) + (state === 'Passed' ? tr(', passed', '，已經過') : state === 'Mine' ? tr(', your stop', '，你的車站') : '') +
    (busAtStop ? tr(', bus is here', '，巴士在此') : '') + (busArriving ? tr(', bus arriving next', '，巴士下一站到達') : '') +
    (!passed && time !== null ? `, ${label(time, now)}` : '') + (fav ? tr(', favourite', '，已收藏') : '');
  const dot = busAtStop ? h('div', { class: 'bus-icon' }, icon('bus', 18))
    : h('div', { class: state === 'Mine' ? 'ring mine' : passed ? 'dot-passed' : 'ring' });
  const row = h('div', { class: `line-row${state === 'Mine' ? ' mine' : ''}`, 'aria-label': spoken, 'aria-expanded': onTap ? String(mapOpen) : undefined },
    busArriving ? busMarkerRow() : null,
    h('div', { class: 'line-main' },
      h('div', { class: 'track' }, h('div', { class: `seg-a${first ? ' none' : passed || busAtStop ? ' passed' : ''}` }), h('div', { class: `seg-b${last ? ' none' : passed ? ' passed' : ''}` }), dot),
      h('div', { class: `grow line-text${passed ? ' faded' : ''}` },
        h('div', { class: 'line' }, h('span', { class: 'lname' }, main(s.name, lang)), fav && star()),
        secondName(s.name, lang, 'lname2'),
        state === 'Mine' ? h('span', { class: 'your-stop' }, tr('YOUR STOP', '你的車站')) : null,
        busAtStop ? h('div', { class: 'bus-here' }, tr('Bus is here', '巴士在此')) : null),
      !passed && time !== null ? h('div', { class: state === 'Mine' ? 'ltime mine' : 'ltime' }, label(time, now)) : null));
  return pressable(row, onTap, onLong, fav ? tr('Remove stop from favourites', '從收藏移除此站') : tr('Add stop to favourites', '收藏此站'));
}

export function busScreen(m: Model): HTMLElement[] {
  const d = m.bus!;
  const r = d.row;
  const lang = m.settings.lang;
  const line = d.line;
  const key = rowFavKey(r, stopKey(d.stop));
  if (busUi.key !== key) { busUi.key = key; busUi.showPassed = false; busUi.mapAt = null; }
  const fav = m.isFavRoute(d.stop, r);
  const out: HTMLElement[] = [];
  out.push(h('div', { class: 'bar' },
    iconBtn('back', tr('Back', '返回'), () => history.back()),
    h('span', { class: 'grow' }),
    h('span', { class: d.error ? 'bar-status error' : 'bar-status' }, d.error ?? (d.updatedAt !== null ? updatedLabel(d.updatedAt) : tr('Loading…', '載入中…'))),
    iconBtn('refresh', tr('Refresh', '重新整理'), () => m.refresh()),
    iconBtn(fav ? 'star' : 'starOutline', fav ? tr('Remove bus from favourites', '從收藏移除此路線') : tr('Add bus to favourites', '收藏此路線'), () => m.toggleFavRoute(d.stop, r), fav ? 'var(--warning)' : 'var(--keyText)')));
  out.push(h('div', { class: 'title-row' }, routeBadge(r.route, r.co),
    h('div', { class: 'grow' }, h('h2', { class: 'big-dest' }, '→ ' + main(r.dest, lang)), secondName(r.dest, lang, 'big-dest2'),
      h('div', { class: 'tag-row' }, companyTag(r.co), r.partner ? companyTag(r.partner.co) : null, h('span', { class: 'sub14 ellipsis' }, tr('at ', '於 ') + of(d.stop.name, lang))))));
  // Next arrivals.
  out.push(header(tr('Next arrivals', '下一班車')));
  const next = h('div', { class: 'next' });
  if (r.times.length === 0) next.append(h('div', { class: 'next-none' }, of(r.remark, lang) || (d.loading ? tr('Loading…', '載入中…') : tr('No buses due', '暫時沒有班次'))));
  else {
    next.append(h('div', { class: 'next-row' }, ...r.times.slice(0, 3).map((t, i) => {
      const mm = minutes(t, m.now);
      const spoken = (mm === 0 ? tr('Due', '即將到站') : tr(`${mm} minutes`, `${mm} 分鐘`)) + tr(', at ', '，') + clockOf(t);
      const co = coAt(r, i);
      return h('div', { class: i === 0 ? 'next-item first' : 'next-item', 'aria-label': spoken + (r.partner ? ', ' + companyName(co) : '') },
        mm === 0 ? h('div', { class: 'n-due' }, tr('Due', '即將到站')) : h('div', { class: 'n-fig' }, h('span', { class: 'n-num' }, String(mm)), h('span', { class: 'n-unit' }, tr(' min', ' 分鐘'))),
        h('div', { class: 'n-clock' }, clockOf(t)),
        r.partner ? h('div', { class: 'n-co' }, companyTag(co)) : null);
    })));
    if (r.partner) {
      // Each company's own note ("Scheduled Bus"), for the companies among the times shown.
      const shown = new Set(r.times.slice(0, 3).map((_, i) => coAt(r, i)));
      for (const [co, rm] of [[r.co, r.remark], [r.partner.co, r.partner.remark]] as const) {
        const t = of(rm, lang);
        if (shown.has(co) && t.trim()) next.append(h('div', { class: 'sub' }, companyName(co) + tr(': ', '：') + t));
      }
    } else {
      const rmk = of(r.remark, lang);
      if (rmk.trim()) next.append(h('div', { class: 'sub' }, rmk));
    }
  }
  out.push(next);
  out.push(stopMapCard(m, d.stop, () => { const s = m.stops.find(stopKey(d.stop)) ?? d.stop; m.closeBus(); m.showOnMap(s); }));
  out.push(header(tr('Route', '路線')), h('div', { class: 'route-summary' }, routeSummary(line, d.loading, lang)));
  // The line follows this company's buses only; the times above include both.
  if (r.partner) out.push(h('div', { class: 'route-summary' }, tr(`Shows ${companyName(r.co)} buses. ${companyName(r.partner.co)} also runs this route; its buses are in the times above.`,
    `只顯示${companyName(r.co)}巴士。${companyName(r.partner.co)}亦行走此路線，其班次已包括在上面的時間。`)));
  if (line) {
    const favKeys = favStopKeys(m);
    const passed = line.busBefore ?? 0;
    const hidden = busUi.showPassed ? 0 : Math.max(0, passed - KEEP_PASSED);
    if (hidden > 0) {
      const b = h('button', { class: 'earlier' }, tr(`Show ${hidden} earlier stop${hidden === 1 ? '' : 's'} the bus has passed`, `顯示巴士已經過的 ${hidden} 個站`));
      b.addEventListener('click', () => { busUi.showPassed = true; m.changed(); });
      out.push(b);
    }
    line.stops.forEach((s, i) => {
      if (i < hidden) return;
      const busHere = line.busBefore === i;
      const k = `${i}:${s.id}`;
      const st = m.stops.find(`${r.co}:${s.id}`);
      const state = stateOf(line, i);
      out.push(stopLineRow(s, ourTime(line, i), state, lang, m.now, favKeys.has(`${r.co}:${s.id}`), i === 0, i === line.stops.length - 1,
        busHere && !line.busAtStop, busHere && line.busAtStop,
        st ? () => { busUi.mapAt = busUi.mapAt === k ? null : k; m.changed(); } : null,
        () => m.toggleFavStopById(r.co, s.id), busUi.mapAt === k));
      if (busUi.mapAt === k && st) {
        const after = i === line.stops.length - 1 ? 'none' : state === 'Passed' ? 'passed' : '';
        out.push(h('div', { class: 'line-map' }, h('div', { class: `line-map-track ${after}` }), h('div', { class: 'grow' },
          stopMapCard(m, st, () => { m.closeBus(); m.showOnMap(st); }))));
      }
    });
    out.push(h('div', { class: 'hint' }, tr('Tap a stop to see where it is. Touch and hold to add it to favourites.', '輕按巴士站查看位置；按住可加入收藏。')));
  }
  return out;
}

// ---------------------------------------------------------------- Routes

export function routesResults(m: Model): HTMLElement[] {
  const lang = m.settings.lang;
  const results = filterRoutes(m.routes.all, m.routeQuery, m.routeCo);
  const stops = filterStops(m.stops.stops, m.routeQuery, m.routeCo, m.location);
  const favKeys = favStopKeys(m);
  const out: HTMLElement[] = [];
  if (m.routes.all.length === 0 && stops.length === 0 && m.routes.error !== null) {
    out.push(emptyState(tr('Route list unavailable', '無法取得路線列表'), m.routes.error, tr('Try again', '再試一次'), () => m.loadRoutes(true)));
  } else if (m.routes.all.length === 0 && stops.length === 0) out.push(skeletonRows(6));
  else if (results.length === 0 && stops.length === 0) {
    const who = m.routeCo ? companyName(m.routeCo) + ' ' : '';
    const q = m.routeQuery.trim();
    out.push(emptyState(tr('Nothing found', '找不到結果'), tr(`No ${who}route or stop matches “${q}”.`, `沒有${who}路線或巴士站符合「${q}」。`)));
  } else {
    if (results.length) {
      out.push(header(m.routeQuery.trim() === '' ? tr('All routes · ', '所有路線 · ') + results.length : tr('Routes · ', '路線 · ') + results.length));
      // Long lists are drawn in pages as they scroll into view; 1,500 rows at once makes typing lag.
      const PAGE = 80;
      const addPage = (from: number, into: HTMLElement[]) => {
        for (const r of results.slice(from, from + PAGE)) into.push(routeRow(m, r, lang), divider());
        if (from + PAGE < results.length) {
          const more = h('div', { class: 'more-sentinel' });
          into.push(more);
          const io = new IntersectionObserver((es) => {
            if (!es.some((e) => e.isIntersecting)) return;
            io.disconnect();
            const els: HTMLElement[] = [];
            addPage(from + PAGE, els);
            more.replaceWith(...els);
          }, { rootMargin: '600px' });
          requestAnimationFrame(() => io.observe(more));
        }
      };
      addPage(0, out);
    }
    if (stops.length) {
      out.push(header(stops.length >= MAX_STOP_RESULTS ? tr(`Stops · first ${MAX_STOP_RESULTS}`, `巴士站 · 首 ${MAX_STOP_RESULTS} 個`) : tr('Stops · ', '巴士站 · ') + stops.length));
      for (const s of stops) out.push(stopResultRow(m, s, lang, favKeys.has(stopKey(s))), divider());
    }
  }
  return out;
}

function stopResultRow(m: Model, s: Stop, lang: Lang, fav: boolean): HTMLElement {
  const far = m.location ? distanceLabel(metres(m.location, s)) : null;
  const row = h('div', { class: 'row nearby', 'aria-label': tr('Stop ', '巴士站 ') + `${of(s.name, lang)}, ${companiesName(stopCos(s))}` + (far ? `, ${far}` : '') + (fav ? tr(', favourite', '，已收藏') : '') },
    stopDot(stopCos(s)),
    h('div', { class: 'grow' }, h('div', { class: 'line' }, h('span', { class: 'name' }, main(s.name, lang)), fav && star()), secondName(s.name, lang, 'name2'), h('div', { class: 'sub' }, companiesName(stopCos(s)))),
    far ? h('div', { class: 'dist' }, far) : null);
  return pressable(row, () => m.openStop(s), () => m.toggleFavStop(s), favLabel(fav));
}

const fromLine = (r: RouteInfo, lang: Lang) => tr('from ', '由 ') + of(r.orig, lang) + tr('', ' 開出') + (isSpecial(r) ? tr(' · special', ' · 特別班次') : '');

function routeRow(m: Model, r: RouteInfo, lang: Lang): HTMLElement {
  const row = h('div', { class: 'row route', 'aria-label': tr(`Route ${r.route} to ${of(r.dest, lang)}, from ${of(r.orig, lang)}, `, `路線 ${r.route} 往 ${of(r.dest, lang)}，由 ${of(r.orig, lang)} 開出，`) + companyName(r.co) + (isSpecial(r) ? tr(', special service', '，特別班次') : '') },
    routeBadge(r.route, r.co),
    h('div', { class: 'grow' }, h('div', { class: 'name ellipsis' }, '→ ' + main(r.dest, lang)), secondName(r.dest, lang, 'name2 indent'), h('div', { class: 'sub ellipsis' }, fromLine(r, lang))),
    companyTag(r.co));
  return pressable(row, () => m.openRoute(r), null);
}

export const COMPANY_FILTERS: (Company | null)[] = [null, 'KMB', 'CTB'];
export function companyFilter(m: Model): HTMLElement {
  return segmented([tr('All', '全部'), companyName('KMB'), companyName('CTB')], COMPANY_FILTERS.indexOf(m.routeCo), (i) => m.setRouteCo(COMPANY_FILTERS[i]), tr('Operator', '巴士公司'));
}

export function routeStopsScreen(m: Model): HTMLElement[] {
  const v = m.routeView!;
  const r = v.info;
  const lang = m.settings.lang;
  const favKeys = favStopKeys(m);
  const reverse = m.routes.all.find((x) => x.co === r.co && x.route === r.route && x.dir !== r.dir && x.serviceType === r.serviceType)
    ?? m.routes.all.find((x) => x.co === r.co && x.route === r.route && x.dir !== r.dir);
  let other: HTMLElement | null = null;
  if (reverse) {
    other = h('button', { class: 'text-btn', 'aria-label': tr('Show the other direction', '顯示相反方向') }, icon('swap', 20), tr('Other direction', '相反方向'));
    other.addEventListener('click', () => m.openRoute(reverse));
  }
  const out: HTMLElement[] = [
    h('div', { class: 'bar' }, iconBtn('back', tr('Back to routes', '返回路線'), () => history.back()), h('span', { class: 'grow' }), other),
    h('div', { class: 'title-row' }, routeBadge(r.route, r.co), h('div', { class: 'grow' }, h('h2', { class: 'big-dest' }, '→ ' + main(r.dest, lang)), secondName(r.dest, lang, 'big-dest2'),
      h('div', { class: 'tag-row' }, companyTag(r.co), h('span', { class: 'sub14 ellipsis' }, fromLine(r, lang))))),
    header(v.stops.length === 0 ? tr('Stops', '巴士站') : v.stops.length + tr(' stops', ' 個巴士站')),
    h('div', { class: v.error ? 'route-summary error' : 'route-summary' }, v.loading ? tr('Loading stops…', '正在載入巴士站…') : v.error ?? tr("Tap a stop for this bus's arrivals there. Touch and hold to add the stop to favourites.", '輕按巴士站查看此路線在該站的到站時間；按住可收藏該站。')),
  ];
  if (v.loading && v.stops.length === 0) out.push(skeletonRows(6, false));
  v.stops.forEach((s, i) => {
    const fav = favKeys.has(stopKey(s));
    const row = h('div', { class: 'line-row plain', 'aria-label': tr(`Stop ${i + 1}, `, `第 ${i + 1} 站，`) + of(s.name, lang) + (fav ? tr(', favourite', '，已收藏') : '') },
      h('div', { class: 'line-main' },
        h('div', { class: 'track' }, h('div', { class: `seg-a${i === 0 ? ' none' : ''}` }), h('div', { class: `seg-b${i === v.stops.length - 1 ? ' none' : ''}` }), h('div', { class: 'ring' })),
        h('span', { class: 'seq' }, String(i + 1)),
        h('div', { class: 'line-text' }, h('div', { class: 'lname' }, main(s.name, lang)), secondName(s.name, lang, 'lname2 sub')),
        fav ? star() : null));
    out.push(pressable(row, () => m.openRouteBus(r, s), () => m.toggleFavStop(s), fav ? tr('Remove stop from favourites', '從收藏移除此站') : tr('Add stop to favourites', '收藏此站')));
  });
  return out;
}

// ---------------------------------------------------------------- Favourites

function rowFor(arrivals: Map<string, StopArrivals>, f: FavRoute): RouteArrivals {
  const k = stopKey(f.stop);
  const r = arrivals.get(k)?.rows.find((x) => answersFor(x, f.co, f.route, f.dir, f.serviceType));
  return (r && seenAs(r, f.co, f.dir, f.serviceType))
    ?? { co: f.co, route: f.route, dir: f.dir, serviceType: f.serviceType, dest: f.dest, times: [], remark: { en: '', tc: '' } };
}

function favStopRow(m: Model, f: FavStop, a: StopArrivals | undefined, lang: Lang): HTMLElement {
  // The stop as now shown: one company's, or a shared stand with both.
  const s = m.stops.find(stopKey(f)) ?? favToStop(f);
  const soonest = sortRows(a?.rows ?? [], 'Next').filter((r) => r.times.length).slice(0, 3);
  let body: HTMLElement;
  if (soonest.length === 0 && (!a || a.loading)) body = skeletonBar(140);
  else {
    const text = soonest.length ? soonest.map((r) => `${r.route} · ${label(r.times[0], m.now)}`).join('   ')
      : !a || a.loading ? tr('Loading…', '載入中…') : a.error ?? tr('No buses due', '暫時沒有班次');
    body = h('div', { class: soonest.length ? 'fav-times' : 'sub14' }, text);
  }
  const row = h('div', { class: 'row fav-stop', 'aria-label': tr('Stop ', '巴士站 ') + of(s.name, lang) },
    h('div', { class: 'grow' },
      h('div', { class: 'line gap8' }, h('span', { class: 'name17' }, main(s.name, lang)), ...stopCos(s).map(companyTag)),
      secondName(s.name, lang, 'name2'),
      body));
  return pressable(row, () => m.openStop(s), () => m.toggleFavStop(s), tr('Remove from favourites', '從收藏移除'));
}

export function favouritesScreen(m: Model): HTMLElement[] {
  const lang = m.settings.lang;
  if (m.favStops.length === 0 && m.favRoutes.length === 0) {
    return [emptyState(tr('No favourites yet', '未有收藏'),
      tr('Touch and hold a stop on the map to save it here. On a stop\'s arrivals, touch and hold a bus to save that route.', '在地圖上按住巴士站即可收藏。在巴士站的到站時間上按住路線，即可收藏該路線。'),
      tr('Open the map', '打開地圖'), () => m.selectTab('Home'))];
  }
  const out: HTMLElement[] = [];
  if (m.favRoutes.length) {
    out.push(header(tr('Buses', '路線')));
    // Soonest first, like the Stop tab.
    const rows = m.favRoutes.map((f, i) => ({ f, r: rowFor(m.favArrivals, f), i }))
      .sort((a, b) => {
        const na = a.r.times[0] ?? null, nb = b.r.times[0] ?? null;
        return (na === null ? 1 : 0) - (nb === null ? 1 : 0) || (na ?? 0) - (nb ?? 0) || a.i - b.i;
      });
    for (const { f, r } of rows) {
      out.push(arrivalRow(r, lang, m.now, false, () => m.openBus(favToStop(f.stop), r), () => m.removeFavRoute(f), tr('at ', '於 ') + of(f.stop.name, lang)), divider());
    }
  }
  if (m.favStops.length) {
    out.push(header(tr('Bus stops', '巴士站')));
    // A KMB stop and its Citybus stop saved separately are one stop now that they're shown as one.
    const seen = new Set<string>();
    for (const s of m.favStops) {
      const k = m.shownStopKey(s);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(favStopRow(m, s, m.favArrivals.get(stopKey(s)), lang), divider());
    }
  }
  out.push(h('div', { class: 'hint' }, tr('Touch and hold a favourite to remove it.', '按住收藏項目即可移除。')));
  return out;
}

export { tabTitle, routeInfoKey };
export type { Tab };

/** Every key of each favourite's stop as now shown: a favourite saved under a KMB id marks the shared stand too. */
function favStopKeys(m: Model): Set<string> {
  return new Set(m.favStops.flatMap((f) => { const s = m.stops.find(stopKey(f)); return s ? [...stopKeys(s), stopKey(f)] : [stopKey(f)]; }));
}
