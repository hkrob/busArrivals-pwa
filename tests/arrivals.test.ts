import { describe, expect, test } from 'vitest';
import { group, label, minutes, sortRows } from '../src/data/arrivals';
import { parseKmbEta } from '../src/data/feeds';
import type { Company, Eta } from '../src/data/models';
import { nameEn } from '../src/data/models';
import { fixture } from './helpers';

// Ported from ArrivalsTest.kt.
const now = Date.parse('2026-11-27T14:45:00+08:00');
const at = (min: number) => now + min * 60_000;
const eta = (route: string, min: number | null, seq = 1, dir = 'O', co: Company = 'KMB', rmk = ''): Eta => ({
  co, route, dir, serviceType: 1, dest: { en: `Dest ${route}`, tc: '目的地' }, eta: min === null ? null : at(min), remark: { en: rmk, tc: '' }, seq, stopSeq: 0,
});

describe('Arrivals', () => {
  test('groups by route and direction with times in order', () => {
    const rows = group(parseKmbEta(fixture('kmb_eta.json')), now);
    expect(rows.length).toBe(2);
    const out = rows.find((r) => r.dir === 'O')!;
    expect(out.times.length).toBe(3);
    expect(minutes(out.times[0], now)).toBe(4);
    expect(out.times.every((t, i) => i === 0 || out.times[i - 1] < t)).toBe(true);
  });

  test("buses that have gone are dropped but one just due stays", () => {
    const [r] = group([eta('1', -5, 1), eta('1', 0, 2), eta('1', 9, 3)], now);
    expect(r.times).toEqual([at(0), at(9)]);
    expect(label(r.times[0], now)).toBe('Due');
    expect(label(at(9), now)).toBe('9 min');
  });

  test('default sort is next bus, then routes without times last', () => {
    const rows = group([eta('2', 12), eta('1A', 3), eta('N1', null, 1, 'O', 'KMB', 'Final bus has departed'), eta('10', 7)], now);
    expect(sortRows(rows, 'Next').map((r) => r.route)).toEqual(['1A', '10', '2', 'N1']);
    expect(nameEn(rows.find((r) => r.route === 'N1')!.remark)).toBe('Final bus has departed');
  });

  test('route sort is numeric with letters after', () => {
    const rows = group(['10', '2', 'N8', '1A', '1', '101R', '101', 'A41'].map((r) => eta(r, 5)), now);
    expect(sortRows(rows, 'Route').map((r) => r.route)).toEqual(['1', '1A', '2', '10', '101', '101R', 'A41', 'N8']);
  });

  test('same route from two operators stays separate', () => {
    expect(group([eta('101', 5, 1, 'O', 'KMB'), eta('101', 8, 1, 'O', 'CTB')], now).length).toBe(2);
  });

  test('service-type variants with the same buses collapse to one row', () => {
    const v = (st: number, dest: string, min: number, seq: number): Eta => ({
      co: 'KMB', route: '110', dir: 'O', serviceType: st, dest: { en: dest, tc: '' }, eta: at(min), remark: { en: '', tc: '' }, seq, stopSeq: 0,
    });
    const rows = group([v(2, 'Mody Road', 7, 1), v(2, 'Mody Road', 37, 2), v(1, 'Circular', 7, 1), v(1, 'Circular', 37, 2)], now);
    expect(rows.length).toBe(1);
    expect(rows[0].serviceType).toBe(1);
    expect(nameEn(rows[0].dest)).toBe('Circular');
    // A variant with its own, different times is a different bus and stays.
    expect(group([v(1, 'Circular', 7, 1), v(3, 'Special', 12, 1)], now).length).toBe(2);
  });

  test('minutes truncate and never go negative', () => {
    expect(minutes(now + 59_999, now)).toBe(0);
    expect(minutes(now + 60_000, now)).toBe(1);
    expect(minutes(now - 30_000, now)).toBe(0);
  });
});
