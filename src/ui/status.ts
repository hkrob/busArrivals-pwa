import { tr, Tr } from '../data/tr';
import type { Company, Ms } from '../data/models';
import { COMPANIES } from '../data/models';
import type { IndexState } from '../data/stops';

/** The device's time zone, as Android's ZoneId.systemDefault(). */
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function parts(t: Ms, timeZone: string) {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(t));
  const g = (k: string) => parseInt(p.find((x) => x.type === k)!.value, 10);
  return { y: g('year'), mo: g('month'), d: g('day'), h: g('hour'), mi: g('minute'), s: g('second') };
}
const pad = (n: number) => String(n).padStart(2, '0');
export const hm = (t: Ms, tz: string) => { const p = parts(t, tz); return `${pad(p.h)}:${pad(p.mi)}`; };
export const hms = (t: Ms, tz: string) => { const p = parts(t, tz); return `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`; };
const dayNumber = (t: Ms, tz: string) => { const p = parts(t, tz); return Date.UTC(p.y, p.mo - 1, p.d) / 86_400_000; };

/** The Home tab's greeting, by the hour of the day. (HomeStatus.kt) */
export function greeting(now: Ms, tz = deviceZone()): string {
  const h = parts(now, tz).h;
  if (h >= 5 && h <= 11) return tr('Good morning', '早晨');
  if (h >= 12 && h <= 17) return tr('Good afternoon', '午安');
  return tr('Good evening', '晚安');
}

/** When the stop list was built, as briefly as is still clear: "today 04:17", "yesterday 16:47", "Wed 16:47", "21 Nov". */
export function stopsUpdatedLabel(builtAt: Ms, now: Ms, tz = deviceZone()): string {
  const days = dayNumber(now, tz) - dayNumber(builtAt, tz);
  let when: string;
  if (days <= 0) when = tr('today ', '今日 ') + hm(builtAt, tz);
  else if (days === 1) when = tr('yesterday ', '昨日 ') + hm(builtAt, tz);
  else if (days < 7) {
    const wd = new Intl.DateTimeFormat(Tr.zh ? 'zh-TW' : 'en-GB', { timeZone: tz, weekday: 'short' }).format(new Date(builtAt));
    when = `${wd} ${hm(builtAt, tz)}`;
  } else {
    const p = parts(builtAt, tz);
    const mon = new Intl.DateTimeFormat('en-GB', { timeZone: tz, month: 'short' }).format(new Date(builtAt));
    when = Tr.zh ? `${p.mo}月${p.d}日` : `${p.d} ${mon}`;
  }
  return tr('updated ', '更新於') + when;
}

/** "Updated 14:41:05" in the device's own time zone. (StopScreen.kt) */
export const updatedLabel = (t: Ms, tz = deviceZone()) => tr('Updated ', '更新於 ') + hms(t, tz);

/** Home's live check: when each operator's arrival feed last answered, and which ones failed on the latest try. */
export interface LiveCheck { okAt: Partial<Record<Company, Ms>>; failing: Set<Company> }
export const emptyLiveCheck = (): LiveCheck => ({ okAt: {}, failing: new Set() });

export type LiveLevel = 'Checking' | 'Live' | 'Partial' | 'Stale' | 'Down';

/** A check older than this (missed polls, the device asleep) no longer counts as current. */
export const LIVE_FRESH_MS = 90_000;

/** What Home says about the live arrival times, under the greeting. */
export function liveStatus(check: LiveCheck, now: Ms, tz = deviceZone()): [string, LiveLevel] {
  const all = COMPANIES;
  const fresh = all.filter((co) => !check.failing.has(co) && check.okAt[co] !== undefined && now - check.okAt[co]! < LIVE_FRESH_MS);
  const times = Object.values(check.okAt) as Ms[];
  const newest = times.length ? Math.max(...times) : null;
  const failing = all.filter((c) => check.failing.has(c));
  const and = tr(' and ', '及');
  if (fresh.length === all.length) return [tr('Live arrivals up to date · checked ', '實時到站資料最新 · 檢查於 ') + hm(newest!, tz), 'Live'];
  if (failing.length === all.length) return [tr("Can't reach live arrivals · times may be out of date", '無法連接實時到站資料 · 時間可能已過時'), 'Down'];
  if (failing.length && fresh.length) {
    return [failing.join(and) + tr(' arrivals not responding · ', ' 到站資料沒有回應 · ') + fresh.join(and) + tr(' up to date', ' 資料最新'), 'Partial'];
  }
  if (newest !== null && failing.length === 0) return [tr('Live arrivals last checked ', '實時到站資料最後檢查於 ') + hm(newest, tz), 'Stale'];
  if (failing.length) return [failing.join(and) + tr(' arrivals not responding', ' 到站資料沒有回應'), 'Partial'];
  return [tr('Checking live arrivals…', '正在檢查實時到站資料…'), 'Checking'];
}

export type Tab = 'Home' | 'Stop' | 'Routes' | 'Favourites' | 'About';
export const TABS: Tab[] = ['Home', 'Stop', 'Routes', 'Favourites', 'About'];
export function tabTitle(t: Tab): string {
  switch (t) {
    case 'Home': return tr('Home', '主頁');
    case 'Stop': return tr('Bus stop', '巴士站');
    case 'Routes': return tr('Routes', '路線');
    case 'Favourites': return tr('Favourites', '收藏');
    case 'About': return tr('About', '關於');
  }
}

export type StatusColor = 'positive' | 'negative' | 'warning' | 'accent';
/** How the status shows beside its text: a plain dot when all is well (or still loading), a symbol when something is wrong. */
export type StatusMark = 'Dot' | 'Warning' | 'Error';

export interface StatusInput {
  tab: Tab;
  now: Ms;
  online: boolean;
  kmbError: string | null;
  index: IndexState;
  stopsEmpty: boolean;
  live: LiveCheck;
  arrivals: { error: string | null; updatedAt: Ms | null };
  stopChosen: boolean;
  routes: { loading: boolean; error: string | null; count: number; empty: boolean };
  favStops: number;
  favRoutes: number;
  version: string;
  updateAvailable: boolean;
  tz?: string;
}

export interface TopStatus { status: string; color: StatusColor; detail: string | null; mark: StatusMark }

function plural(n: number, one: string, many: string, zh: string) { return `${n} ` + tr(n === 1 ? one : many, zh); }

/** The row above each tab's title: the `when (tab)` block in MainActivity.Screens plus TopBar's mark rule. */
export function topStatus(i: StatusInput): TopStatus {
  const tz = i.tz ?? deviceZone();
  const [liveText, liveLevel] = liveStatus(i.live, i.now, tz);
  let status: string;
  let color: StatusColor;
  switch (i.tab) {
    case 'Home':
      if (i.kmbError !== null && i.stopsEmpty && !i.online) [status, color] = [tr("Offline · bus stops will load once you're online", '離線 · 連線後會載入巴士站'), 'negative'];
      else if (i.kmbError !== null) [status, color] = [i.kmbError + tr(' · trying again', ' · 正在重試'), 'negative'];
      else if (i.index.kind === 'Building') {
        const b = i.index;
        status = b.total > 0 ? tr('Loading Citybus stops ', '正在載入城巴巴士站 ') + `${Math.floor((b.done * 100) / b.total)}%` : tr('Loading Citybus stops…', '正在載入城巴巴士站…');
        color = 'warning';
      } else if (i.index.kind === 'Failed') [status, color] = [i.index.message, 'warning'];
      else if (i.stopsEmpty) [status, color] = [tr('Loading bus stops…', '正在載入巴士站…'), 'warning'];
      else [status, color] = [greeting(i.now, tz), liveLevel === 'Live' ? 'positive' : liveLevel === 'Down' ? 'negative' : 'warning'];
      break;
    case 'Stop':
      if (i.arrivals.error !== null) [status, color] = [tr('Offline · showing last times', '離線 · 顯示最後取得的時間'), 'negative'];
      else if (i.arrivals.updatedAt !== null) [status, color] = [tr('Live · ', '實時 · ') + updatedLabel(i.arrivals.updatedAt, tz).toLowerCase(), 'positive'];
      else if (!i.stopChosen) [status, color] = [tr('Choose a stop to see its buses', '選擇巴士站以查看班次'), 'accent'];
      else [status, color] = [tr('Loading…', '載入中…'), 'warning'];
      break;
    case 'Routes':
      if (i.routes.loading && i.routes.empty) [status, color] = [tr('Loading routes…', '正在載入路線…'), 'warning'];
      else if (i.routes.error !== null) [status, color] = [i.routes.empty ? i.routes.error : tr('Offline · saved route list', '離線 · 已儲存的路線列表'), 'negative'];
      else [status, color] = [i.routes.count.toLocaleString('en-US') + tr(' routes · KMB + Citybus', ' 條路線 · 九巴 + 城巴'), 'positive'];
      break;
    case 'Favourites':
      [status, color] = [`${plural(i.favStops, 'stop', 'stops', '個巴士站')} · ${plural(i.favRoutes, 'bus', 'buses', '條路線')}`, 'accent'];
      break;
    case 'About':
      [status, color] = [tr('Version ', '版本 ') + i.version, i.updateAvailable ? 'warning' : 'positive'];
      break;
  }
  // Home, once the stops are in: a greeting over whether the live arrival times are current.
  const homeReady = i.tab === 'Home' && i.kmbError === null && i.index.kind !== 'Building' && i.index.kind !== 'Failed' && !i.stopsEmpty;
  const detail = homeReady ? liveText : null;
  // Amber means a problem here (some feeds down, times not current, Citybus stops failed), not just loading: show "!".
  let mark: StatusMark | null = null;
  if (homeReady && liveLevel === 'Down') mark = 'Error';
  else if (homeReady && (liveLevel === 'Partial' || liveLevel === 'Stale')) mark = 'Warning';
  else if (i.tab === 'Home' && i.kmbError === null && i.index.kind === 'Failed') mark = 'Warning';
  // TopBar: red means an error unless the mark says otherwise.
  return { status, color, detail, mark: mark ?? (color === 'negative' ? 'Error' : 'Dot') };
}
