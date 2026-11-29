import { describe, expect, test } from 'vitest';
import { parseCtbEta, parseCtbRouteStops, parseCtbRoutes, parseCtbStop, parseKmbEta, parseKmbStops } from '../src/data/feeds';
import { nameEn } from '../src/data/models';
import { parseSnapshot, gunzip } from '../src/data/snapshot';
import { fixture, fixtureBytes } from './helpers';

// Ported from FeedsTest.kt and SnapshotFormatTest.
describe('Feeds', () => {
  test('KMB stops parse and drop placeholder coordinates', () => {
    const stops = parseKmbStops(fixture('kmb_stop.json'));
    expect(stops.length).toBe(3);
    const s = stops[0];
    expect(s.co).toBe('KMB');
    expect(s.id).toBe('18492910339410B1');
    expect(nameEn(s.name)).toBe('Chuk Yuen Estate Bus Terminus');
    expect(s.name.tc).toBe('竹園邨總站');
    expect(s.lat).toBeCloseTo(22.345415, 9);
    expect(s.lon).toBeCloseTo(114.19264, 9);
    expect(stops.some((x) => x.id === 'BAD0')).toBe(false);
  });

  test('KMB ETA keeps route, direction, service type and time', () => {
    const etas = parseKmbEta(fixture('kmb_eta.json'));
    expect(etas.length).toBe(6);
    const first = etas[0];
    expect(first.route).toBe('1');
    expect(first.dir).toBe('O');
    expect(first.serviceType).toBe(1);
    expect(nameEn(first.dest)).toBe('Star Ferry');
    expect(first.dest.tc).toBe('尖沙咀碼頭');
    expect(nameEn(first.remark)).toBe('Scheduled Bus');
    expect(first.eta).toBe(Date.parse('2026-11-27T14:49:00+08:00'));
    expect(new Set(etas.map((e) => e.dir))).toEqual(new Set(['O', 'I']));
  });

  test('KMB ETA without a time keeps the remark', () => {
    const body = '{"data":[{"co":"KMB","route":"N39","dir":"O","service_type":1,"seq":3,"dest_en":"X","dest_tc":"X","eta_seq":1,"eta":null,"rmk_en":"Final bus has departed from this stop","rmk_tc":"最後班次已過本站"}]}';
    const [e] = parseKmbEta(body);
    expect(e.eta).toBeNull();
    expect(nameEn(e.remark)).toBe('Final bus has departed from this stop');
  });

  test('Citybus routes, route stops, stop and ETA', () => {
    expect(parseCtbRoutes(fixture('ctb_routes.json'))).toEqual(['1', '10', '101', '101R']);
    const ids = parseCtbRouteStops(fixture('ctb_rs.json'));
    expect(ids.length).toBe(20);
    expect(ids[0]).toBe('001027');
    const stop = parseCtbStop(fixture('ctb_stop.json'))!;
    expect(stop).not.toBeNull();
    expect(stop.co).toBe('CTB');
    expect(stop.id).toBe('002403');
    expect(nameEn(stop.name)).toBe('Happy Valley (Upper)');
    const etas = parseCtbEta(fixture('ctb_eta.json'), '002403');
    expect(etas.length).toBe(6);
    expect(etas.every((e) => e.co === 'CTB' && e.serviceType === 1)).toBe(true);
    // Rows for another stop are dropped.
    expect(parseCtbEta(fixture('ctb_eta.json'), '999999').length).toBe(0);
  });

  test('empty or missing data is empty, not a crash', () => {
    expect(parseKmbEta('{"data":[]}').length).toBe(0);
    expect(parseKmbStops('{"type":"StopList"}').length).toBe(0);
    expect(parseCtbStop('{"data":{}}')).toBeNull();
  });

  test("a body that isn't JSON throws (counted as a failed call)", () => {
    expect(() => parseKmbEta('<html>Bad gateway</html>')).toThrow();
  });
});

describe('Snapshot format', () => {
  test("the build script's output parses, and too old is rejected", async () => {
    const bytes = fixtureBytes('snapshot_trimmed.json.gz');
    const built = Number(/"builtAt":(\d+)/.exec(await gunzip(bytes))![1]);
    const snap = await parseSnapshot(bytes, built + 3600_000);
    expect(snap).not.toBeNull();
    expect(snap!.kmb.length).toBe(1100);
    expect(snap!.ctb.stops.length).toBe(550);
    expect(Object.values(snap!.ctb.routes).every((r) => r.length > 0)).toBe(true);
    // Too old to trust once the daily job has been failing for days.
    expect(await parseSnapshot(bytes, built + 4 * 24 * 3600_000)).toBeNull();
    // Not gzip at all.
    expect(await parseSnapshot(new TextEncoder().encode('{"version":1}'), built)).toBeNull();
  });
});
