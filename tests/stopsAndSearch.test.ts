import { describe, expect, test } from 'vitest';
import { parseCtbRouteInfos, parseKmbRoutes, Feeds } from '../src/data/feeds';
import { DEFAULT, distanceLabel, inHongKong, metres, nearest } from '../src/data/geo';
import type { FavRoute, FavStop, Names, Stop } from '../src/data/models';
import { extra, favRouteKeyOf, favStopOf, isSpecial, main, nameEn, of, stopIds, stopKey } from '../src/data/models';
import * as StopMerge from '../src/data/stopMerge';
import { build } from '../src/data/routeDetail';
import { StopRepository } from '../src/data/stops';
import { EtaRepository } from '../src/data/eta';
import { memoryKV } from '../src/data/kv';
import { fakeNet } from '../src/data/net';
import { filterRoutes, filterStops } from '../src/ui/search';
import { fixture } from './helpers';

// Ported from StopMergeTest.kt.
describe('StopMerge', () => {
  const peking: Names = { en: 'PEKING ROAD, CANTON ROAD', tc: '廣東道,北京道' };
  const kmb = (id: string, lat: number, lon = 114.169362, name = peking): Stop => ({ co: 'KMB', id, name, lat, lon });
  // 0.00001 deg latitude is about 1.1 m.
  const list = [
    kmb('F57E', 22.295621),
    kmb('ZZZ1', 22.3, 114.169362, { en: 'STAR FERRY', tc: '尖沙咀碼頭' }),
    kmb('8CDF', 22.295621), // same spot as F57E
    kmb('9AAA', 22.29565), // 3 m away: another pole at the same stand
    kmb('7OPP', 22.29585), // 25 m: across the road, stays separate
    kmb('6TC', 22.295621, 114.169362, { en: peking.en, tc: '北京道' }), // different Chinese name: separate
  ];

  test('same names within five metres become one stop under the lowest id', () => {
    const m = StopMerge.merge(list);
    expect(m.map((s) => s.id)).toEqual(['8CDF', 'ZZZ1', '7OPP', '6TC']);
    expect(stopIds(m[0])).toEqual(['8CDF', '9AAA', 'F57E']);
    expect(m[0].name).toEqual(peking);
  });

  test('every id finds the merged stop', () => {
    const m = StopMerge.merge(list);
    const idx = StopMerge.index(m);
    expect(idx.get('KMB:F57E')).toBe(m[0]);
    expect(idx.get('KMB:9AAA')).toBe(m[0]);
    expect(idx.get('KMB:8CDF')).toBe(m[0]);
    expect(idx.get('KMB:7OPP')!.id).toBe('7OPP');
  });

  test('favourites saved under a merged id move to the merged stop', () => {
    const idx = StopMerge.index(StopMerge.merge(list));
    const a: FavStop = favStopOf(kmb('F57E', 22.295621));
    const b: FavStop = favStopOf(kmb('9AAA', 22.29565));
    const other: FavStop = favStopOf(kmb('7OPP', 22.29585));
    const route: FavRoute = { co: 'KMB', route: '1', dir: 'O', serviceType: 1, dest: { en: 'X', tc: 'X' }, stop: a };
    const [stops, routes] = StopMerge.migrate([a, b, other], [route], (k) => idx.get(k))!;
    expect(stops.map(stopKey)).toEqual(['KMB:8CDF', 'KMB:7OPP']);
    expect(favRouteKeyOf(routes[0])).toBe('KMB:1:O:1@KMB:8CDF');
    expect(routes.length).toBe(1);
    expect(StopMerge.migrate(stops, routes, (k) => idx.get(k))).toBeNull();
  });

  test('your stop on a route matches any of its ids', () => {
    const line = build(['A', '9AAA', 'C'], (id) => ({ en: id, tc: id }), new Map(), new Set(['8CDF', '9AAA', 'F57E']), Date.parse('2026-11-27T08:00:00Z'));
    expect(line.mine).toBe(1);
  });

  test("a merged stop's arrivals come from all its ids even if one fails", async () => {
    const eta = (route: string) => `{"data":[{"co":"KMB","route":"${route}","dir":"O","service_type":1,"eta":"2026-11-27T15:00:00+08:00","eta_seq":1,"dest_en":"X"}]}`;
    const pages: Record<string, string> = { [Feeds.kmbStopEta('8CDF')]: eta('1'), [Feeds.kmbStopEta('F57E')]: eta('2') }; // 9AAA is down
    const net = fakeNet((url) => { if (url in pages) return pages[url]; throw new Error('404'); });
    const repo = new StopRepository(memoryKV(), net);
    const merged = StopMerge.merge(list)[0];
    const etas = await new EtaRepository(net, repo).arrivals(merged);
    expect(new Set(etas.map((e) => e.route))).toEqual(new Set(['1', '2']));
  });

  test('every call failing throws, so the last good times stay', async () => {
    const net = fakeNet(() => { throw new Error('offline'); });
    const repo = new StopRepository(memoryKV(), net);
    await expect(new EtaRepository(net, repo).arrivals(list[0])).rejects.toThrow();
  });
});

// Ported from RoutesTest.kt.
describe('Routes search', () => {
  const kmbR = parseKmbRoutes(fixture('kmb_routes_trimmed.json'));
  const ctbR = parseCtbRouteInfos(fixture('ctb_routes_trimmed.json'));
  const all = [...kmbR, ...ctbR];

  test('KMB keeps every direction and service type', () => {
    expect(kmbR.length).toBe(13);
    const r1 = kmbR.find((r) => r.route === '1' && r.dir === 'O')!;
    expect(nameEn(r1.orig)).toBe('Chuk Yuen Estate');
    expect(nameEn(r1.dest)).toBe('Star Ferry');
    expect(r1.dest.tc).toBe('尖沙咀碼頭');
    expect(isSpecial(kmbR.filter((r) => r.route === '101' && r.dir === 'O' && r.serviceType === 2)[0])).toBe(true);
  });

  test('Citybus gets both directions the other way round', () => {
    expect(ctbR.length).toBe(14);
    const out = ctbR.find((r) => r.route === 'H2' && r.dir === 'O')!;
    const back = ctbR.find((r) => r.route === 'H2' && r.dir === 'I')!;
    expect(out.orig).toEqual(back.dest);
    expect(out.dest).toEqual(back.orig);
  });

  test('search is by route-number prefix, with the exact route first', () => {
    expect([...new Set(filterRoutes(all, '1', null).map((r) => r.route))]).toEqual(['1', '1A', '10', '101']);
    expect(filterRoutes(all, '1', null).filter((r) => r.route === '1').map((r) => `${r.co} ${r.dir}`)).toEqual(['KMB O', 'KMB I', 'CTB O', 'CTB I']);
  });

  test('company filter', () => {
    expect(filterRoutes(all, '', 'CTB').every((r) => r.co === 'CTB')).toBe(true);
    expect(new Set(filterRoutes(all, 'a2', 'CTB').map((r) => r.route))).toEqual(new Set(['A21']));
    expect(filterRoutes(all, 'A21', 'KMB')).toEqual([]);
  });

  test('stop names match in either language, starts first, then nearest', () => {
    const stops: Stop[] = [
      { co: 'KMB', id: 'far', name: { en: 'CANTON ROAD, PEKING ROAD', tc: '廣東道' }, lat: 22.4, lon: 114.17 },
      { co: 'KMB', id: 'near', name: { en: 'PEKING ROAD', tc: '北京道' }, lat: 22.3, lon: 114.17 },
      { co: 'CTB', id: 'farStart', name: { en: 'Peking Road', tc: '北京道' }, lat: 22.35, lon: 114.17 },
      { co: 'KMB', id: 'other', name: { en: 'STAR FERRY', tc: '尖沙咀碼頭' }, lat: 22.29, lon: 114.17 },
    ];
    const here = { lat: 22.3, lon: 114.17 };
    expect(filterStops(stops, 'Peking  rd', null, here).map((s) => s.id)).toEqual(['near', 'farStart', 'far']);
    expect(filterStops(stops, 'peking', 'CTB', here).map((s) => s.id)).toEqual(['farStart']);
    expect(filterStops(stops, '北京', null, here).map((s) => s.id)).toEqual(['near', 'farStart']);
    expect(filterStops(stops, '碼', null).map((s) => s.id)).toEqual(['other']);
    expect(filterStops(stops, 'p', null)).toEqual([]);
    // A route number with spaces or punctuation isn't a route search.
    expect(filterRoutes(all, 'peking road', null)).toEqual([]);
  });
});

// Ported from GeoTest.kt.
describe('Geo', () => {
  const stop = (id: string, lat: number, lon: number): Stop => ({ co: 'KMB', id, name: { en: id, tc: id }, lat, lon });
  test('distance is roughly right', () => {
    const m = metres({ lat: 22.2871, lon: 114.161 }, { lat: 22.2939, lon: 114.1686 });
    expect(m).toBeGreaterThanOrEqual(1000);
    expect(m).toBeLessThanOrEqual(1200);
  });
  test('nearest are sorted and widen the search when needed', () => {
    const here = { lat: 22.3, lon: 114.17 };
    const stops = [stop('far', 22.4, 114.17), stop('near', 22.3001, 114.17), stop('mid', 22.305, 114.17)];
    expect(nearest(stops, here, 2).map(([s]) => s.id)).toEqual(['near', 'mid']);
    expect(nearest(stops, here, 3).map(([s]) => s.id)).toEqual(['near', 'mid', 'far']);
  });
  test('only Hong Kong counts', () => {
    expect(inHongKong(DEFAULT)).toBe(true);
    expect(inHongKong({ lat: 37.42, lon: -122.08 })).toBe(false);
  });
  test('labels', () => {
    expect(distanceLabel(127)).toBe('120 m');
    expect(distanceLabel(1490)).toBe('1.5 km');
  });
});

// Ported from NamesTest.kt.
describe('Names', () => {
  const n: Names = { en: 'PEKING ROAD', tc: '北京道' };
  test('single language', () => {
    expect(of(n, 'En')).toBe('Peking Road');
    expect(of(n, 'Tc')).toBe('北京道');
    expect(extra(n, 'En')).toBeNull();
    expect(extra(n, 'Tc')).toBeNull();
    expect(main(n, 'Tc')).toBe('北京道');
  });
  test('both', () => {
    expect(main(n, 'Both')).toBe('Peking Road');
    expect(extra(n, 'Both')).toBe('北京道');
    expect(of(n, 'Both')).toBe('Peking Road 北京道');
  });
  test('both with one missing or the same', () => {
    expect(of({ en: '', tc: '北京道' }, 'Both')).toBe('北京道');
    expect(extra({ en: '', tc: '北京道' }, 'Both')).toBeNull();
    expect(of({ en: 'A1', tc: '' }, 'Both')).toBe('A1');
    expect(extra({ en: 'A1', tc: 'A1' }, 'Both')).toBeNull();
  });
});
