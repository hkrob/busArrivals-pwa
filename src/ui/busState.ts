import type { Lang } from '../data/models';
import { of } from '../data/models';
import type { RouteLine } from '../data/routeDetail';
import { tr } from '../data/tr';

/** Passed stops shown above the bus before the rest fold away. (BusScreen.kt) */
export const KEEP_PASSED = 2;

/** Where a stop sits relative to the bus that's coming to your stop. */
export type StopState = 'Passed' | 'Ahead' | 'Mine' | 'Beyond';

export function stateOf(line: RouteLine, i: number): StopState {
  if (i === line.mine) return 'Mine';
  if (line.busBefore !== null && i < line.busBefore) return 'Passed';
  if (i > line.mine) return 'Beyond';
  return 'Ahead';
}

export function busWhere(line: RouteLine, lang: Lang): string {
  const i = line.busBefore;
  if (i === null) return '';
  const s = of(line.stops[i].name, lang);
  const away = line.mine - i;
  const stopsAway = away === 0 ? '' : away === 1 ? tr(', 1 stop away', '，相距 1 個站') : tr(`, ${away} stops away`, `，相距 ${away} 個站`);
  if (line.busAtStop) return tr(`bus at ${s}`, `巴士在 ${s}`) + stopsAway;
  if (i === 0) return tr(`bus not yet left ${s}`, `巴士未從 ${s} 開出`);
  return tr(`bus approaching ${s}`, `巴士即將到達 ${s}`) + stopsAway;
}

/** The route summary under "Route" on the bus page. */
export function routeSummary(line: RouteLine | null, loading: boolean, lang: Lang): string {
  if (line === null) return loading ? tr('Loading the route…', '正在載入路線…') : tr('Route not available right now', '暫時無法取得路線');
  if (line.busBefore === null) return line.stops.length + tr(' stops · no bus on its way to your stop yet', ' 個站 · 暫時沒有巴士駛向你的車站');
  return line.stops.length + tr(' stops · ', ' 個站 · ') + busWhere(line, lang);
}
