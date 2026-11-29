import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { metres } from '../data/geo';
import type { Lang, LatLon, Stop } from '../data/models';
import { of, stopKey } from '../data/models';
import { tr, Tr } from '../data/tr';
import type { MapCamera, MapMove } from '../app/model';
import { MIN_STOP_ZOOM } from '../app/model';
import { pressable } from './dom';

/**
 * The Lands Department's map tiles (geodata.gov.hk), the government's own base map. No key needed. The base map has no
 * text; names come from a separate label layer in English or Chinese. (BusMap.kt)
 */
const API = 'https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz';
export const attribution = () => tr('© Map from Lands Department', '© 地圖由地政總署提供');
/** Chinese map labels for Chinese stop names, or for "both" when the app itself is in Chinese. */
const labelsZh = (lang: Lang) => lang === 'Tc' || (lang === 'Both' && Tr.zh);
const labelUrl = (zh: boolean) => `${API}/label/hk/${zh ? 'tc' : 'en'}/WGS84/{z}/{x}/{y}.png`;
const BASE_URL = `${API}/basemap/WGS84/{z}/{x}/{y}.png`;

export const MAX_MARKERS = 160;
/** Keep the map on Hong Kong. */
const HK_BOUNDS = L.latLngBounds([22.13, 113.8], [22.62, 114.45]);

const tileOpts: L.TileLayerOptions = { minZoom: 10, maxZoom: 20, maxNativeZoom: 20, crossOrigin: 'anonymous', keepBuffer: 2 };

function baseLayers(lang: Lang) {
  return {
    base: L.tileLayer(BASE_URL, { ...tileOpts, attribution: attribution() }),
    labels: L.tileLayer(labelUrl(labelsZh(lang)), { ...tileOpts, pane: 'labels' }),
  };
}

function dotIcon(cls: string, size: number) {
  return L.divIcon({ className: 'stop-dot-wrap', html: `<div class="stop-dot ${cls}"></div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

export interface BusMapCallbacks {
  onCamera(c: MapCamera): void;
  onTap(s: Stop): void;
  onLongPress(s: Stop): void;
}

/** The Home tab's map. One instance for the life of the page: its element moves in and out of the Home screen. */
export class BusMap {
  readonly el = document.createElement('div');
  private map: L.Map;
  private layers: { base: L.TileLayer; labels: L.TileLayer };
  private lang: Lang;
  private markers = new Map<string, { m: L.Marker; fav: boolean; pin: boolean; stop: Stop }>();
  private me: L.Marker | null = null;
  private lastMove = 0;
  private stops: Stop[] = [];
  private favKeys = new Set<string>();
  private highlight: string | null = null;
  private langKey = '';

  constructor(camera: MapCamera, lang: Lang, private cb: BusMapCallbacks) {
    this.el.className = 'busmap';
    this.map = L.map(this.el, {
      zoomControl: false, minZoom: 11, maxZoom: 20, maxBounds: HK_BOUNDS, maxBoundsViscosity: 1, zoomSnap: 0.5,
      attributionControl: true, center: [camera.center.lat, camera.center.lon], zoom: camera.zoom,
    });
    this.map.attributionControl.setPrefix(false);
    // Bottom left, as osmdroid's CopyrightOverlay: the locate button and "Open map" sit bottom right.
    this.map.attributionControl.setPosition('bottomleft');
    this.map.createPane('labels');
    this.map.getPane('labels')!.style.zIndex = '250';
    this.map.getPane('labels')!.style.pointerEvents = 'none';
    this.lang = lang;
    this.langKey = `${lang}:${Tr.zh}`;
    this.layers = baseLayers(lang);
    this.layers.base.addTo(this.map);
    this.layers.labels.addTo(this.map);
    this.map.on('moveend zoomend', () => {
      this.redraw();
      const c = this.map.getCenter();
      this.cb.onCamera({ center: { lat: c.lat, lon: c.lng }, zoom: this.map.getZoom() });
    });
  }

  /** After the element is shown or resized. */
  attached() { this.map.invalidateSize(); }

  update(stops: Stop[], favKeys: Set<string>, me: LatLon | null, lang: Lang, highlight: string | null, move: MapMove | null) {
    const lk = `${lang}:${Tr.zh}`;
    if (lk !== this.langKey) {
      // Labels and the attribution follow the language.
      this.langKey = lk;
      this.lang = lang;
      this.map.removeLayer(this.layers.base);
      this.map.removeLayer(this.layers.labels);
      this.layers = baseLayers(lang);
      this.layers.base.addTo(this.map);
      this.layers.labels.addTo(this.map);
      this.clearMarkers();
    }
    const favChanged = favKeys.size !== this.favKeys.size || [...favKeys].some((k) => !this.favKeys.has(k));
    const changed = stops !== this.stops || favChanged || highlight !== this.highlight;
    this.stops = stops; this.favKeys = favKeys; this.highlight = highlight;
    if (move && move.id !== this.lastMove) {
      this.lastMove = move.id;
      this.map.flyTo([move.to.lat, move.to.lon], move.zoom ?? this.map.getZoom(), { duration: 0.6 });
    }
    if (changed) this.redraw();
    if (me) {
      if (!this.me) this.me = L.marker([me.lat, me.lon], { icon: dotIcon('me', 26), interactive: false, zIndexOffset: 1000, keyboard: false }).addTo(this.map);
      else this.me.setLatLng([me.lat, me.lon]);
    }
  }

  private clearMarkers() { for (const { m } of this.markers.values()) m.remove(); this.markers.clear(); }

  private redraw() {
    const zoom = this.map.getZoom();
    const box = this.map.getBounds();
    const c = this.map.getCenter();
    let visible: Stop[] = [];
    if (zoom >= MIN_STOP_ZOOM) {
      visible = this.stops
        .filter((s) => box.contains([s.lat, s.lon]))
        .map((s) => ({ s, d: (s.lat - c.lat) ** 2 + (s.lon - c.lng) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_MARKERS)
        .map((x) => x.s);
    }
    if (this.highlight && !visible.some((s) => stopKey(s) === this.highlight)) {
      const h = this.stops.find((s) => stopKey(s) === this.highlight);
      if (h) visible.push(h);
    }
    const want = new Map(visible.map((s) => [stopKey(s), s]));
    for (const [k, v] of this.markers) if (!want.has(k)) { v.m.remove(); this.markers.delete(k); }
    for (const [k, s] of want) {
      const fav = this.favKeys.has(k);
      const pin = k === this.highlight;
      const cur = this.markers.get(k);
      // The same stop object: a stop that became a shared stand keeps its key but needs its two-colour dot.
      if (cur && cur.fav === fav && cur.pin === pin && cur.stop === s) continue;
      cur?.m.remove();
      const cls = `co-${s.co}${s.other ? ' co-both' : ''}${pin ? ' pin' : fav ? ' fav' : ''}`;
      const m = L.marker([s.lat, s.lon], {
        icon: dotIcon(cls, pin ? 30 : fav ? 24 : 18), title: of(s.name, this.lang), zIndexOffset: pin ? 500 : fav ? 100 : 0, keyboard: false,
        bubblingMouseEvents: false,
      });
      m.on('add', () => {
        const el = m.getElement();
        if (!el) return;
        el.setAttribute('aria-label', of(s.name, this.lang));
        // Taps and holds on our own element: Leaflet's click would fire after a hold too.
        pressable(el, () => this.cb.onTap(s), () => this.cb.onLongPress(s));
      });
      m.addTo(this.map);
      this.markers.set(k, { m, fav, pin, stop: s });
    }
  }
}

const STOP_MAP_ZOOM = 17.5;
const stopMaps = new Map<string, { el: HTMLElement; map: L.Map; langKey: string; me: L.Marker | null }>();

/**
 * A small, still map of one stop: the stop as a large pin in the middle, and the user's dot if they're nearby.
 * It takes no touches itself; the card puts a tap target over it. Kept per stop so redraws don't rebuild it.
 */
export function stopMap(stop: Stop, me: LatLon | null, lang: Lang): HTMLElement {
  const key = stopKey(stop);
  const langKey = `${lang}:${Tr.zh}`;
  let entry = stopMaps.get(key);
  if (entry && entry.langKey !== langKey) { entry.map.remove(); stopMaps.delete(key); entry = undefined; }
  if (!entry) {
    if (stopMaps.size >= 12) { const [k, old] = stopMaps.entries().next().value!; old.map.remove(); stopMaps.delete(k); }
    const el = document.createElement('div');
    el.className = 'stopmap';
    const map = L.map(el, {
      zoomControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
      keyboard: false, attributionControl: true, center: [stop.lat, stop.lon], zoom: STOP_MAP_ZOOM, zoomSnap: 0.5,
    });
    map.attributionControl.setPrefix(false);
    map.attributionControl.setPosition('bottomleft');
    map.createPane('labels');
    map.getPane('labels')!.style.zIndex = '250';
    const l = baseLayers(lang);
    l.base.addTo(map);
    l.labels.addTo(map);
    L.marker([stop.lat, stop.lon], { icon: dotIcon(`co-${stop.co}${stop.other ? ' co-both' : ''} pin`, 30), interactive: false, keyboard: false }).addTo(map);
    entry = { el, map, langKey, me: null };
    stopMaps.set(key, entry);
  }
  const e = entry;
  if (me && metres(me, stop) < 400) {
    if (!e.me) e.me = L.marker([me.lat, me.lon], { icon: dotIcon('me', 22), interactive: false, keyboard: false }).addTo(e.map);
    else e.me.setLatLng([me.lat, me.lon]);
  }
  // Size is known only once it's in the page.
  requestAnimationFrame(() => { e.map.invalidateSize(); e.map.setView([stop.lat, stop.lon], STOP_MAP_ZOOM, { animate: false }); });
  return e.el;
}
