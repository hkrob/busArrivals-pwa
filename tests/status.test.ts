import { afterEach, describe, expect, test } from 'vitest';
import { Tr } from '../src/data/tr';
import { emptyLiveCheck, greeting, liveStatus, stopsUpdatedLabel, tabTitle, topStatus } from '../src/ui/status';
import type { LiveCheck, StatusInput } from '../src/ui/status';
import { deviceName, feedbackBody, feedbackSubject, mailtoUrl } from '../src/ui/feedback';
import { parseChangelog } from '../src/ui/changelog';
import { HK, hk } from './helpers';
import { readFileSync } from 'node:fs';

// Ported from HomeStatusTest.kt.
const at = (d: number, h: number, m = 0) => hk(2026, 11, d, h, m);
afterEach(() => Tr.apply('En'));

describe('Home status', () => {
  test('greets by the hour of the day', () => {
    Tr.apply('En');
    expect(greeting(at(28, 4, 59), HK)).toBe('Good evening');
    expect(greeting(at(28, 5), HK)).toBe('Good morning');
    expect(greeting(at(28, 11, 59), HK)).toBe('Good morning');
    expect(greeting(at(28, 12), HK)).toBe('Good afternoon');
    expect(greeting(at(28, 18), HK)).toBe('Good evening');
    expect(greeting(at(28, 23, 30), HK)).toBe('Good evening');
  });

  test('says when the list was built, briefly', () => {
    Tr.apply('En');
    const now = at(28, 10, 18);
    expect(stopsUpdatedLabel(at(28, 4, 17), now, HK)).toBe('updated today 04:17');
    expect(stopsUpdatedLabel(at(27, 16, 47), now, HK)).toBe('updated yesterday 16:47');
    expect(stopsUpdatedLabel(at(25, 16, 47), now, HK)).toBe('updated Wed 16:47');
    expect(stopsUpdatedLabel(at(21, 16, 47), now, HK)).toBe('updated 21 Nov');
    // Days are calendar days where the device is, not 24-hour spans.
    expect(stopsUpdatedLabel(at(27, 23, 50), at(28, 0, 10), HK)).toBe('updated yesterday 23:50');
  });

  test('says whether live arrivals are current', () => {
    Tr.apply('En');
    const t = at(28, 10, 22);
    const later = t + 20_000;
    expect(liveStatus(emptyLiveCheck(), later, HK)).toEqual(['Checking live arrivals…', 'Checking']);
    const both: LiveCheck = { okAt: { KMB: t, CTB: t }, failing: new Set() };
    expect(liveStatus(both, later, HK)).toEqual(['Live arrivals up to date · checked 10:22', 'Live']);
    expect(liveStatus(both, t + 120_000, HK)).toEqual(['Live arrivals last checked 10:22', 'Stale']);
    expect(liveStatus({ ...both, failing: new Set(['CTB']) }, later, HK)).toEqual(['CTB arrivals not responding · KMB up to date', 'Partial']);
    expect(liveStatus({ ...both, failing: new Set(['KMB', 'CTB']) }, later, HK)).toEqual(["Can't reach live arrivals · times may be out of date", 'Down']);
  });

  test('speaks Chinese when the app language is Chinese', () => {
    Tr.apply('Zh');
    expect(greeting(at(28, 8), HK)).toBe('早晨');
    expect(stopsUpdatedLabel(at(27, 16, 47), at(28, 10, 18), HK)).toBe('更新於昨日 16:47');
    expect(stopsUpdatedLabel(at(25, 16, 47), at(28, 10, 18), HK)).toBe('更新於週三 16:47');
    expect(stopsUpdatedLabel(at(21, 16, 47), at(28, 10, 18), HK)).toBe('更新於11月21日');
    const t = at(28, 10, 22);
    expect(liveStatus({ okAt: { KMB: t, CTB: t }, failing: new Set() }, t + 5000, HK)).toEqual(['實時到站資料最新 · 檢查於 10:22', 'Live']);
    expect(tabTitle('Stop')).toBe('巴士站');
    Tr.apply('En');
    expect(greeting(at(28, 8), HK)).toBe('Good morning');
  });
});

/** The top bar on each tab: text, colour and the dot / amber ! / red X mark (MainActivity + TopBar). */
describe('Top status and marks', () => {
  const t = at(28, 10, 22);
  const base: StatusInput = {
    tab: 'Home', now: t + 5000, online: true, kmbError: null, index: { kind: 'Ready' }, stopsEmpty: false,
    live: { okAt: { KMB: t, CTB: t }, failing: new Set() }, arrivals: { error: null, updatedAt: null }, stopChosen: false,
    routes: { loading: false, error: null, count: 0, empty: true }, favStops: 0, favRoutes: 0, version: '1.0.0', updateAvailable: false, tz: HK,
  };
  const s = (o: Partial<StatusInput>) => topStatus({ ...base, ...o });

  test('Home, all live: greeting, green dot, live detail', () => {
    expect(s({})).toEqual({ status: 'Good morning', color: 'positive', detail: 'Live arrivals up to date · checked 10:22', mark: 'Dot' });
  });
  test('Home, both feeds down: red X under the greeting', () => {
    const r = s({ live: { okAt: { KMB: t, CTB: t }, failing: new Set(['KMB', 'CTB']) } });
    expect(r).toEqual({ status: 'Good morning', color: 'negative', detail: "Can't reach live arrivals · times may be out of date", mark: 'Error' });
  });
  test('Home, one feed down or times stale: amber !', () => {
    expect(s({ live: { okAt: { KMB: t, CTB: t }, failing: new Set(['CTB']) } })).toMatchObject({ color: 'warning', mark: 'Warning' });
    expect(s({ now: t + 120_000 })).toMatchObject({ color: 'warning', mark: 'Warning', detail: 'Live arrivals last checked 10:22' });
  });
  test('Home, still checking: amber dot, not a warning', () => {
    expect(s({ live: emptyLiveCheck() })).toMatchObject({ color: 'warning', mark: 'Dot', detail: 'Checking live arrivals…' });
  });
  test('Home, offline with no stops: red X, no detail', () => {
    expect(s({ kmbError: "Couldn't load KMB stops", stopsEmpty: true, online: false }))
      .toEqual({ status: "Offline · bus stops will load once you're online", color: 'negative', detail: null, mark: 'Error' });
    expect(s({ kmbError: "Couldn't load KMB stops", stopsEmpty: true })).toMatchObject({ status: "Couldn't load KMB stops · trying again", mark: 'Error' });
  });
  test('Home, Citybus loading is a plain amber dot; Citybus failed is amber !', () => {
    expect(s({ index: { kind: 'Building', done: 50, total: 200 } })).toEqual({ status: 'Loading Citybus stops 25%', color: 'warning', detail: null, mark: 'Dot' });
    expect(s({ index: { kind: 'Building', done: 0, total: 0 } }).status).toBe('Loading Citybus stops…');
    expect(s({ index: { kind: 'Failed', message: "Couldn't load Citybus stops" } })).toEqual({ status: "Couldn't load Citybus stops", color: 'warning', detail: null, mark: 'Warning' });
    expect(s({ stopsEmpty: true })).toMatchObject({ status: 'Loading bus stops…', mark: 'Dot' });
  });
  test('Stop tab: offline is a red X; live is green', () => {
    expect(s({ tab: 'Stop', arrivals: { error: "Couldn't refresh", updatedAt: t } })).toEqual({ status: 'Offline · showing last times', color: 'negative', detail: null, mark: 'Error' });
    expect(s({ tab: 'Stop', arrivals: { error: null, updatedAt: hk(2026, 11, 28, 14, 41, 5) } })).toMatchObject({ status: 'Live · updated 14:41:05', color: 'positive', mark: 'Dot' });
    expect(s({ tab: 'Stop' })).toMatchObject({ status: 'Choose a stop to see its buses', color: 'accent' });
    expect(s({ tab: 'Stop', stopChosen: true })).toMatchObject({ status: 'Loading…', color: 'warning' });
  });
  test('Routes, Favourites and About', () => {
    expect(s({ tab: 'Routes', routes: { loading: true, error: null, count: 0, empty: true } }).status).toBe('Loading routes…');
    expect(s({ tab: 'Routes', routes: { loading: false, error: 'x', count: 900, empty: false } })).toMatchObject({ status: 'Offline · saved route list', mark: 'Error' });
    expect(s({ tab: 'Routes', routes: { loading: false, error: null, count: 1234, empty: false } }).status).toBe('1,234 routes · KMB + Citybus');
    expect(s({ tab: 'Favourites', favStops: 1, favRoutes: 2 }).status).toBe('1 stop · 2 buses');
    expect(s({ tab: 'About', updateAvailable: true })).toMatchObject({ status: 'Version 1.0.0', color: 'warning', mark: 'Dot' });
  });
  test('Chinese status text', () => {
    Tr.apply('Zh');
    expect(s({ tab: 'Stop', arrivals: { error: 'x', updatedAt: t } }).status).toBe('離線 · 顯示最後取得的時間');
    expect(s({ tab: 'Favourites', favStops: 2, favRoutes: 1 }).status).toBe('2 個巴士站 · 1 條路線');
  });
});

// Ported from FeedbackTest.kt (the web lists browser and device instead of Android version and phone).
describe('Feedback', () => {
  test('device name adds the maker only when the model lacks it', () => {
    expect(deviceName('samsung', 'SM-S948B')).toBe('Samsung SM-S948B');
    expect(deviceName('Google', 'Google Pixel 6')).toBe('Google Pixel 6');
    expect(deviceName('', 'Pixel 6')).toBe('Pixel 6');
    expect(deviceName(null, null)).toBe('Unknown');
  });
  test('body is the message, then the details', () => {
    const d = { version: '1.0.0', device: 'Pixel 8 · Android 16', browser: 'Chrome 158', language: 'Auto (Chinese), stop names Tc' };
    expect(feedbackBody('  Route 1A is missing\n', d)).toBe(
      'Route 1A is missing\n\n---\nApp: Bus Arrivals 1.0.0 (web)\nDevice: Pixel 8 · Android 16\nBrowser: Chrome 158\nLanguage: Auto (Chinese), stop names Tc\n');
    expect(feedbackSubject('1.0.0')).toBe('Bus Arrivals 1.0.0 feedback');
    expect(mailtoUrl('Hi & bye', d)).toMatch(/^mailto:busarrivals@robcloud\.org\?subject=Bus%20Arrivals%201\.0\.0%20feedback&body=Hi%20%26%20bye%0A%0A---/);
  });
});

describe('Changelog', () => {
  test('parses versions, summaries and bullets, newest first', () => {
    const r = parseChangelog('# T\n\n## 1.1.0\n> Short\n- One\n  wrapped\n- Two\n\n## v1.0.0\n- First\n');
    expect(r).toEqual([
      { version: '1.1.0', items: ['One wrapped', 'Two'], summary: 'Short' },
      { version: '1.0.0', items: ['First'], summary: null },
    ]);
    expect(parseChangelog('junk')).toEqual([]);
  });
  test("the version being built has an entry and it's the newest, with a summary", () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const r = parseChangelog(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'));
    expect(r[0].version).toBe(pkg.version);
    expect(r.every((x) => x.summary)).toBe(true);
  });
});
