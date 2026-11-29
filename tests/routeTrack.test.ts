import { describe, expect, test } from 'vitest';
import { GONE_MS } from '../src/data/arrivals';
import { parseKmbRouteEta, parseKmbRouteStops } from '../src/data/feeds';
import { build, locate, ourTime } from '../src/data/routeDetail';
import type { RouteStop } from '../src/data/routeDetail';
import { stateOf } from '../src/ui/busState';
import { fixture } from './helpers';

// Ported from RouteTrackTest.kt.
const now = Date.parse('2026-11-27T08:00:00Z');
const stops = (...mins: (number | null)[]): RouteStop[] =>
  mins.map((m, i) => ({ seq: i + 1, id: `S${i}`, name: { en: `S${i}`, tc: '' }, next: m === null ? null : now + m * 60_000, times: m === null ? [] : [now + m * 60_000] }));
const names = (id: string) => ({ en: id, tc: id });

describe('RouteTrack', () => {
  test('the bus is where the next times jump up', () => {
    expect(locate(stops(15, 17, 19, 2, 4, 6, 8), 5, now)).toEqual([3, false]);
  });

  test('a bus due now is at the stop', () => {
    expect(locate(stops(12, 0, 3, 5), 3, now)).toEqual([1, true]);
  });

  test('no time at your stop means no bus to place', () => {
    expect(locate(stops(1, 2, null), 2, now)[0]).toBeNull();
  });

  test('a gap in the times stops the walk back', () => {
    expect(locate(stops(1, null, 3, 5), 3, now)[0]).toBe(2);
  });

  test('states around your stop', () => {
    const secs = [900, 1020, 1140, 120, 240, 360, 480];
    const line = build([0, 1, 2, 3, 4, 5, 6].map((i) => `S${i}`), names, new Map(secs.map((s, i) => [i + 1, [now + s * 1000]])), 'S5', now);
    expect(line.stops.map((_, i) => stateOf(line, i))).toEqual(['Passed', 'Passed', 'Passed', 'Ahead', 'Ahead', 'Mine', 'Beyond']);
  });

  test('real KMB route feed', () => {
    const ids = parseKmbRouteStops(fixture('kmb_route_stop_1_O.json'));
    expect(ids.length).toBe(25);
    const at = Date.parse('2026-11-27T15:59:28+08:00');
    const next = new Map<number, number[]>();
    for (const e of parseKmbRouteEta(fixture('kmb_route_eta_1.json'))) {
      if (e.dir !== 'O' || e.eta === null || e.eta <= at - GONE_MS) continue;
      next.set(e.stopSeq, [...(next.get(e.stopSeq) ?? []), e.eta].sort((a, b) => a - b));
    }
    const line = build(ids, names, next, ids[ids.length - 1], at);
    expect(line.mine).toBe(24);
    // Stops 1-19 (indexes 0-18) are behind the bus; it's on its way to stop 20.
    expect(line.busBefore).toBe(19);
    expect(stateOf(line, 18)).toBe('Passed');
    expect(stateOf(line, 19)).toBe('Ahead');
  });

  test('after your stop the time is your bus, not the one ahead', () => {
    const times = new Map([[1, [now + 60_000]], [2, [now + 240_000]], [3, [now + 60_000, now + 420_000]]]);
    const line = build(['A', 'B', 'C'], names, times, 'B', now);
    expect(ourTime(line, 2)).toBe(now + 420_000);
    expect(ourTime(line, 1)).toBe(now + 240_000);
  });
});
