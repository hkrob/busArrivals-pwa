import { describe, expect, it } from 'vitest';
import { group } from '../src/data/arrivals';
import { EtaRepository, withPartners } from '../src/data/eta';
import { parseCtbEta, parseKmbEta } from '../src/data/feeds';
import type { JointRepository, JointTable } from '../src/data/joint';
import { parseJoint } from '../src/data/joint';
import type { FavRoute, Stop } from '../src/data/models';
import { answersFor, favStopOf, idsFor, seenAs, standOf, stopCos, stopKey } from '../src/data/models';
import { filterStops } from '../src/ui/search';
import { mergeRow } from '../src/data/joint';
import { StopRepository as RealStops } from '../src/data/stops';
import { JointRepository as RealJoint } from '../src/data/joint';
import { memoryKV } from '../src/data/kv';
import { fakeNet } from '../src/data/net';
import * as StopMerge from '../src/data/stopMerge';
import type { StopRepository } from '../src/data/stops';
import { fixture, fixtureBytes, hk } from './helpers';

// KMB's and Citybus's poles at the same stand shown as one stop. Pairs from the joint-route table the stop-list job
// builds (the fixture is a real one): Aberdeen Street (KMB 2ECC1DBA0C28E93C, Citybus 001016, 9 m apart) and Lai Kok
// Estate (KMB A8762A74241E8027 with Citybus 002595, 6 m; Citybus 001601 has the same name 28 m away across the road and
// its buses go the other way, so it stays a stop of its own). The Android app's StandMergeTest uses the same pairs.
const builtAt = 1795934364252;
const now = hk(2026, 11, 29, 14, 20);
async function table(): Promise<JointTable> {
  const t = await parseJoint(fixtureBytes('joint.json.gz'), builtAt);
  if (!t) throw new Error('fixture table did not parse');
  return t;
}
const stop = (co: 'KMB' | 'CTB', id: string, en: string, tc: string, lat: number, lon: number): Stop => ({ co, id, name: { en, tc }, lat, lon });
const kmbAberdeen = stop('KMB', '2ECC1DBA0C28E93C', 'Aberdeen Street', '鴨巴甸街', 22.28297, 114.15161);
const ctbAberdeen = stop('CTB', '001016', 'Aberdeen Street, Caine Road', '鴨巴甸街, 堅道', 22.28304, 114.15168);
const kmbLaiKok = stop('KMB', 'A8762A74241E8027', 'Lai Kok Estate, Lai Tsui Court', '麗閣邨麗翠樓', 22.33858, 114.15362);
const ctbLaiKok = stop('CTB', '002595', 'Lai Kok Estate, Tonkin Street', '麗閣邨, 東京街', 22.33855, 114.15357);
const ctbLaiKokAcross = stop('CTB', '001601', 'Lai Kok Estate, Tonkin Street', '麗閣邨, 東京街', 22.3387, 114.1534);
const stops = [kmbAberdeen, ctbAberdeen, kmbLaiKok, ctbLaiKok, ctbLaiKokAcross];

describe('Shared stands', () => {
  it('shows each pair as the Citybus stop with both companies', async () => {
    const merged = StopMerge.mergeStands(stops, (await table()).stands!);
    expect(merged.map(stopKey)).toEqual(['CTB:001016', 'CTB:002595', 'CTB:001601']);
    const aberdeen = merged[0];
    expect(aberdeen.name.en).toBe('Aberdeen Street, Caine Road');
    expect(stopCos(aberdeen)).toEqual(['CTB', 'KMB']);
    expect(idsFor(aberdeen, 'KMB')).toEqual(['2ECC1DBA0C28E93C']);
    expect(idsFor(aberdeen, 'CTB')).toEqual(['001016']);
    // Across the road: same name, close by, but its buses go the other way.
    expect(merged[2].other).toBeUndefined();
  });

  it('finds the shared stand by either company\'s id', async () => {
    const idx = StopMerge.index(StopMerge.mergeStands(stops, (await table()).stands!));
    expect(stopKey(idx.get('KMB:2ECC1DBA0C28E93C')!)).toBe('CTB:001016');
    expect(stopKey(idx.get('CTB:001016')!)).toBe('CTB:001016');
    expect(stopKey(idx.get('CTB:001601')!)).toBe('CTB:001601');
  });

  it('pairs through stops KMB lists twice', () => {
    const twin = { ...kmbAberdeen, id: '0000TWIN' };
    const merged = StopMerge.mergeStands(StopMerge.merge([twin, kmbAberdeen, ctbAberdeen]), [[kmbAberdeen.id, ctbAberdeen.id]]);
    expect(merged.length).toBe(1);
    expect(new Set(idsFor(merged[0], 'KMB'))).toEqual(new Set(['0000TWIN', '2ECC1DBA0C28E93C']));
  });

  it('changes nothing without the table', () => {
    expect(StopMerge.mergeStands(stops, [])).toBe(stops);
  });

  it('keeps favourites under their own company\'s key', async () => {
    // A favourite saved at KMB's Aberdeen Street stays KMB's: if the table goes away it must still find its stop.
    const idx = StopMerge.index(StopMerge.mergeStands(stops, (await table()).stands!));
    const fav: FavRoute = { co: 'KMB', route: '13', dir: 'O', serviceType: 1, dest: { en: '', tc: '' }, stop: favStopOf(kmbAberdeen) };
    expect(StopMerge.migrate([favStopOf(kmbAberdeen)], [fav], (k) => idx.get(k))).toBeNull();
  });
});

describe('A joint route at a shared stand', () => {
  // Kwun Tong Station: Citybus 001510 shares a stand with KMB 36385EAEB9B9D091 (the KMB file here is another pole's
  // answer, standing in for it). Route 619 runs at both: its two rows must become one, not show every bus twice.
  const stand: Stop = { co: 'CTB', id: '001510', name: { en: 'Kwun Tong Station', tc: '觀塘站' }, lat: 22.3122, lon: 114.2264, other: { co: 'KMB', ids: ['36385EAEB9B9D091'] } };
  const stopsRepo = { resolve: (s: Stop) => s } as unknown as StopRepository;

  it('is one row that answers for both companies', async () => {
    const t = await table();
    const etas = [...parseKmbEta(fixture('kmb_eta_kwun_tong_stn.json')), ...parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn_times.json'), '001510')];
    const asked: string[] = [];
    const net = fakeNet((u) => { asked.push(u); throw new Error(u); });
    const rows = await withPartners(net, stopsRepo, { table: async () => t } as JointRepository, stand, group(etas, now), now, etas);
    // Towards Central: Citybus calls it inbound, KMB outbound. (The fixture's one outbound Citybus bus is the other way.)
    const r619 = rows.filter((r) => r.route === '619' && (r.co === 'KMB' || r.dir === 'I'));
    expect(r619.length).toBe(1);
    const row = r619[0];
    expect(row.co).toBe('CTB');
    expect(row.cos).toEqual(['CTB', 'CTB', 'KMB', 'CTB', 'KMB', 'KMB']);
    // Citybus's own note isn't its "KMB Cycle" rows (those have no time).
    expect(row.remark.en).not.toBe('KMB Cycle');
    // Nothing fetched for 619: both companies' buses were already here.
    expect(asked.some((u) => u.includes('619') || u.includes('36385'))).toBe(false);
    // A KMB 619 favourite made before the stops were shared still finds its bus.
    expect(answersFor(row, 'KMB', '619', 'O', 1)).toBe(true);
    expect(answersFor(row, 'CTB', '619', 'I', 1)).toBe(true);
    expect(answersFor(row, 'KMB', '619', 'I', 1)).toBe(false);
    expect(rows.some((r) => r.co === 'KMB' && r.route !== '619')).toBe(true);
  });

  it('asks both companies at a shared stand', async () => {
    const asked: string[] = [];
    const net = fakeNet((u) => { asked.push(u); if (u.includes('etabus')) return fixture('kmb_eta_kwun_tong_stn.json'); throw new Error(u); });
    const repo = new EtaRepository(net, { resolve: (s: Stop) => s, loadCached: async () => {}, ctbRoutesAt: () => [] } as unknown as StopRepository);
    const etas = await repo.arrivals({ ...ctbAberdeen, other: { co: 'KMB', ids: [kmbAberdeen.id] } });
    expect(asked.some((u) => u.includes(kmbAberdeen.id))).toBe(true);
    expect(etas.length).toBeGreaterThan(0);
  });
});

describe('Saved buses and search at a shared stand', () => {
  it('saves a bus under its own company\'s stop', async () => {
    const stand = StopMerge.mergeStands(stops, (await table()).stands!)[0];
    expect(stopKey(standOf(stand, 'KMB'))).toBe('KMB:2ECC1DBA0C28E93C');
    expect(standOf(stand, 'KMB').name.en).toBe('Aberdeen Street');
    expect(standOf(stand, 'CTB')).toBe(stand);
  });

  it('finds a shared stand by either company\'s name', async () => {
    const merged = StopMerge.mergeStands(stops, (await table()).stands!);
    expect(filterStops(merged, 'Lai Tsui', null).map(stopKey)).toEqual(['CTB:002595']);
    expect(filterStops(merged, '麗翠樓', 'KMB').map(stopKey)).toEqual(['CTB:002595']);
  });

  it('applies the stands before asking for times', async () => {
    // A page opened before the table was applied: the stop list is loaded, the stands aren't.
    const bytes = fixtureBytes('joint.json.gz');
    const net = { get: async (u: string) => { if (u.includes('etabus')) return fixture('kmb_eta_kwun_tong_stn.json'); throw new Error(u); }, bytes: async () => bytes.slice().buffer };
    const repo = new RealStops(memoryKV(), net, () => builtAt + 60_000);
    repo.seed(stops);
    expect(stopKey(repo.find('KMB:2ECC1DBA0C28E93C')!)).toBe('KMB:2ECC1DBA0C28E93C');
    await new EtaRepository(net, repo, new RealJoint(net, memoryKV(), () => builtAt + 60_000)).arrivals(kmbAberdeen);
    expect(stopKey(repo.find('KMB:2ECC1DBA0C28E93C')!)).toBe('CTB:001016');
  });

  it('shows a folded row from the other company\'s side with its own route and note', () => {
    const etas = [...parseKmbEta(fixture('kmb_eta_kwun_tong_stn.json')), ...parseCtbEta(fixture('ctb_eta_619_kwun_tong_stn_times.json'), '001510')];
    const host = group(etas, now).find((r) => r.co === 'CTB' && r.route === '619' && r.dir === 'I')!;
    const folded = mergeRow(host, { co: 'KMB', dir: 'O', id: '' }, etas, now, true);
    const kmb = seenAs(folded, 'KMB', 'O', 1);
    expect([kmb.co, kmb.dir, kmb.serviceType]).toEqual(['KMB', 'O', 1]);
    expect(kmb.partner?.co).toBe('CTB');
    expect(kmb.partner?.dir).toBe('I');
    expect(kmb.times).toEqual(folded.times);
    expect(seenAs(folded, 'CTB', 'I', 1)).toBe(folded);
  });
});
