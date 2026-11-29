import type { LatLon, Stop } from './models';

/** Central, by the Star Ferry: where the map opens when there's no location to go on. (Geo.kt) */
export const DEFAULT: LatLon = { lat: 22.2819, lon: 114.1582 };

const rad = (d: number) => (d * Math.PI) / 180;

export function metres(a: LatLon, b: LatLon): number {
  const r = 6_371_000;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Is this point plausibly in Hong Kong? A location elsewhere is no use for nearby stops. */
export const inHongKong = (p: LatLon) => p.lat >= 22.1 && p.lat <= 22.6 && p.lon >= 113.8 && p.lon <= 114.5;

export function nearest(stops: Stop[], from: LatLon, n: number): [Stop, number][] {
  // Cheap box filter before the trig: ~0.02 degrees is about 2 km here.
  let box = 0.01;
  let candidates: Stop[];
  do {
    const b = box;
    candidates = stops.filter((s) => Math.abs(s.lat - from.lat) < b && Math.abs(s.lon - from.lon) < b);
    box *= 2;
  } while (candidates.length < n && box < 0.5);
  return candidates
    .map((s) => [s, metres(from, s)] as [Stop, number])
    .sort((a, b) => a[1] - b[1])
    .slice(0, n);
}

export function distanceLabel(m: number): string {
  if (m < 1000) return `${Math.trunc(m / 10) * 10} m`;
  return `${(Math.round(m / 100) / 10).toFixed(1)} km`;
}
