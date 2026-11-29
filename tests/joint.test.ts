import { describe, expect, it } from 'vitest';
import { group } from '../src/data/arrivals';
import { withPartners } from '../src/data/eta';
import { parseCtbEta, parseKmbEta } from '../src/data/feeds';
import type { JointTable } from '../src/data/joint';
import { coAt, JOINT_MAX_AGE_MS, JOINT_RETRY_MS, JointRepository, mainRows, mergeRow, parseJoint, partnerOf } from '../src/data/joint';
import { memoryKV } from '../src/data/kv';
import type { RouteArrivals, Stop } from '../src/data/models';
import { fakeNet } from '../src/data/net';
import type { StopRepository } from '../src/data/stops';
import { fixture, fixtureBytes, hk } from './helpers';

// The joint-route table as tools/build_stops.py builds it, and both companies at Kwun Tong Station on 619 towards
// Central. KMB's stop 114381B039350CBB pairs with Citybus's 001510 (inbound: the companies number 619's directions the
// opposite way). The "_times" Citybus file is the real response edited to look as it does when Citybus has buses: its
// "KMB Cycle" row with no time, then timed rows with no note (as seen live on 116), and one
// outbound row added, as a terminus would answer.
const KMB_KT = '114381B039350CBB';
const CTB_KT = '001510';
const builtAt = 1795934364252;
const now = hk(2026, 11, 29, 14, 20);
const kmbStop: Stop = { co: 'KMB', id: KMB_KT, name: { en: 'KWUN TONG STATION', tc: '觀塘站' }, lat: 22.3122, lon: 114.2264 };

async function table(): Promise<JointTable> {
  const t = await parseJoint(fixtureBytes('joint.json.gz'), builtAt);
  if (!t) throw new Error('fixture table did not parse');
  return t;
}
const kmbRows = () => group(parseKmbEta(fixture('kmb_eta_kwun_tong_stn.json')), now);
const row619 = (rows: RouteArrivals[]) => rows.find((r) => r.route === '619' && r.dir === 'O')!;

describe('Joint table', () => {
  it('parses a current table and refuses old, future or broken ones', async () => {
    expect(await parseJoint(fixtureBytes('joint.json.gz'), builtAt + 3600_000)).not.toBeNull();
    expect(await parseJoint(fixtureBytes('joint.json.gz'), builtAt + JOINT_MAX_AGE_MS + 1)).toBeNull();
    expect(await parseJoint(fixtureBytes('joint.json.gz'), builtAt - 2 * 3600_000)).toBeNull();
    expect(await parseJoint(new TextEncoder().encode('not gzip'), builtAt)).toBeNull();
  });

  it('pairs 619 across the flipped directions, and leaves clashing numbers alone', async () => {
    const t = await table();
    expect(partnerOf(t, 'KMB', '619', 'O', [KMB_KT])).toEqual({ co: 'CTB', dir: 'I', id: CTB_KT });
    expect(partnerOf(t, 'CTB', '619', 'I', [CTB_KT])?.dir).toBe('O');
    // KMB's 1 and Citybus's 1 are different routes; 110 is circular for KMB but two directions for Citybus.
    expect(t.routes['1']).toBeUndefined();
    expect(Object.keys(t.routes['110']?.KMB ?? {})).toEqual(['O']);
    expect(new Set(Object.values(t.routes['110']!.KMB!.O).map((p) => p[0]))).toEqual(new Set(['O', 'I']));
  });

  it('finds the partner under any of a merged stop\'s ids', async () => {
    const t = await table();
    expect(partnerOf(t, 'KMB', '619', 'O', ['NOT-AN-ID', KMB_KT])?.id).toBe(CTB_KT);
    expect(partnerOf(t, 'KMB', '619', 'O', ['NOT-AN-ID'])).toBeNull();
    expect(partnerOf(t, 'KMB', '271', 'O', [KMB_KT])).toBeNull();
  });
});

describe('Merging the other company\'s buses', () => {
  const partner = { co: 'CTB' as const, dir: 'I', id: CTB_KT };

  it('gives one list, soonest first, with each time\'s company', () => {
    const merged = mergeRow(row619(kmbRows()), partner, parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn_times.json'), CTB_KT), now);
    expect(merged.times.map((t) => new Date(t).toISOString())).toEqual([
      '2026-11-29T06:23:00.000Z', '2026-11-29T06:31:00.000Z', '2026-11-29T06:50:25.000Z', '2026-11-29T06:58:00.000Z',
      '2026-11-29T07:06:17.000Z', '2026-11-29T07:22:17.000Z',
    ]);
    // The outbound Citybus row (14:25) is the other direction and is left out.
    expect(merged.cos).toEqual(['CTB', 'CTB', 'KMB', 'CTB', 'KMB', 'KMB']);
    // Still KMB's row: favourites and the bus page find it by company, route, direction and service type.
    expect([merged.co, merged.route, merged.dir, merged.serviceType]).toEqual(['KMB', '619', 'O', 1]);
    expect(merged.partner?.co).toBe('CTB');
    // Citybus's "KMB Cycle" rows have no time: that note isn't about a Citybus bus.
    expect(merged.partner?.remark.en).not.toBe('KMB Cycle');
    expect(coAt(merged, 0)).toBe('CTB');
  });

  it('leaves the row as it was when the partner has no times', () => {
    const r = row619(kmbRows());
    // Citybus lists KMB's departures as "KMB Cycle" with no time: nothing to add.
    expect(mergeRow(r, partner, parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn.json'), CTB_KT), now)).toBe(r);
  });

  it('does not add a partner twice to a row merged before', () => {
    const etas = parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn_times.json'), CTB_KT);
    const once = mergeRow(row619(kmbRows()), partner, etas, now);
    expect(mergeRow(once, partner, etas, now).times).toEqual(once.times);
  });

  it('drops buses that have gone', () => {
    const later = hk(2026, 11, 29, 14, 40);
    const merged = mergeRow(row619(group(parseKmbEta(fixture('kmb_eta_kwun_tong_stn.json')), later)), partner,
      parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn_times.json'), CTB_KT), later);
    expect(merged.cos).toEqual(['KMB', 'CTB', 'KMB', 'KMB']);
  });

  it('treats a saved row without companies as all its own', () => {
    const r: RouteArrivals = { ...row619(kmbRows()) };
    expect(coAt(r, 0)).toBe('KMB');
  });

  it('merges into the main service only', () => {
    const a: RouteArrivals = { co: 'KMB', route: '619', dir: 'O', serviceType: 1, dest: { en: '', tc: '' }, times: [], remark: { en: '', tc: '' } };
    const b = { ...a, serviceType: 2 };
    expect([...mainRows([b, a])]).toEqual([a]);
  });
});

describe('withPartners', () => {
  const stops = { resolve: (s: Stop) => s } as unknown as StopRepository;
  const ctbUrl = `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/${CTB_KT}/619`;

  it('adds Citybus to 619 at a KMB stop and leaves other routes alone', async () => {
    const t = await table();
    const asked: string[] = [];
    const net = fakeNet((u) => { asked.push(u); if (u === ctbUrl) return fixture('ctb_eta_619_kwun_tong_stn_times.json'); throw new Error(u); });
    const rows = kmbRows();
    const out = await withPartners(net, stops, { table: async () => t } as JointRepository, kmbStop, rows, now);
    expect(asked).toContain(ctbUrl);
    expect(row619(out).cos?.length).toBe(6);
    for (const r of out.filter((x) => x.route !== '619')) expect(rows).toContain(r);
  });

  it('keeps the rows when the partner fails or there is no table', async () => {
    const t = await table();
    const rows = kmbRows();
    const failing = fakeNet(() => { throw new Error('offline'); });
    expect(await withPartners(failing, stops, { table: async () => t } as JointRepository, kmbStop, rows, now)).toEqual(rows);
    expect(await withPartners(failing, stops, { table: async () => null } as JointRepository, kmbStop, rows, now)).toBe(rows);
    expect(await withPartners(failing, stops, null, kmbStop, rows, now)).toBe(rows);
  });
});

describe('JointRepository', () => {
  it('downloads once, keeps the copy, and waits after a failure', async () => {
    let calls = 0;
    let fail = false;
    let clock = builtAt + 60_000;
    const bytes = fixtureBytes('joint.json.gz');
    const net = { get: async () => '', bytes: async () => { calls++; if (fail) throw new Error('offline'); return bytes.slice().buffer; } };
    const kv = memoryKV();
    const repo = new JointRepository(net, kv, () => clock);
    expect(await repo.table()).not.toBeNull();
    expect(await repo.table()).not.toBeNull();
    expect(calls).toBe(1);
    // A new page load uses the saved copy without downloading.
    const again = new JointRepository(net, kv, () => clock);
    expect(await again.table()).not.toBeNull();
    expect(calls).toBe(1);
    // Nothing saved and offline: null, and no retry for a while.
    fail = true;
    const fresh = new JointRepository(net, memoryKV(), () => clock);
    expect(await fresh.table()).toBeNull();
    expect(await fresh.table()).toBeNull();
    expect(calls).toBe(2);
    clock += JOINT_RETRY_MS;
    expect(await fresh.table()).toBeNull();
    expect(calls).toBe(3);
  });
});
