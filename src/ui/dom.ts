import type { Company, Lang, Names } from '../data/models';
import { companyName, extra } from '../data/models';
import { tr } from '../data/tr';

type Child = Node | string | null | undefined | false;
type Props = {
  class?: string;
  style?: string;
  onclick?: (e: MouseEvent) => void;
  [attr: string]: unknown;
};

/** A tiny element builder: h('div', { class: 'row', onclick }, 'text', child). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'value') (el as HTMLInputElement).value = String(v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const ICONS: Record<string, string> = {
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  homeOutline: 'M12 5.69l5 4.5V18h-2v-6H9v6H7v-7.81l5-4.5M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z',
  bus: 'M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z',
  busOutline: 'M12 2c-4.42 0-8 .5-8 4v10c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4zm5.66 2.99H6.34C6.89 4.46 8.31 4 12 4s5.11.46 5.66.99zm.34 2V10H6V6.99h12zm-.34 9.74l-.29.27H6.63l-.29-.27C6.21 16.62 6 16.37 6 16v-4h12v4c0 .37-.21.62-.34.73zM7.5 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  route: 'M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82z',
  routeOutline: 'M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82zM6 7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm12 12c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z',
  star: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  starOutline: 'M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z',
  info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  infoOutline: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z',
  refresh: 'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  myLocation: 'M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z',
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  search: 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  swap: 'M16 17.01V10h-2v7.01h-3L15 21l4-3.99h-3zM9 3L5 6.99h3V14h2V6.99h3L9 3z',
  mail: 'M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V8l8 5 8-5v10zm-8-7L4 6h16l-8 5z',
  openInNew: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
  cancel: 'M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12 17 15.59z',
  error: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
  download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
};

export function icon(name: keyof typeof ICONS | string, size = 24, label?: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'icon');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] ?? '');
  p.setAttribute('fill', 'currentColor');
  svg.append(p);
  return svg;
}

export const HOLD_MS = 500;

/**
 * Tap and touch-and-hold on one element, the way Compose's combinedClickable does it: a hold of about half a second
 * fires [onLong] and swallows the click that follows; moving the finger cancels. Right-click does the same on a desktop.
 */
export function pressable<T extends HTMLElement>(el: T, onTap: (() => void) | null, onLong: (() => void) | null, longLabel?: string): T {
  el.classList.add('pressable');
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  let timer: number | undefined;
  let fired = false;
  let moved = false;
  let x = 0, y = 0;
  const clear = () => { if (timer !== undefined) { clearTimeout(timer); timer = undefined; } el.classList.remove('pressing'); };
  const fire = () => { clear(); fired = true; navigator.vibrate?.(15); onLong?.(); };
  // A drag (scrolling a list, panning the map) that started here is not a tap.
  el.addEventListener('pointerdown', (e) => { moved = false; x = e.clientX; y = e.clientY; });
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) { moved = true; clear(); } });
  if (onLong) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      fired = false;
      el.classList.add('pressing');
      timer = window.setTimeout(fire, HOLD_MS);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(ev, clear);
    // Android Chrome also sends contextmenu on a long touch; whichever comes first wins, the other is ignored.
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!fired) fire(); });
    if (longLabel) el.setAttribute('aria-description', longLabel);
  } else {
    el.addEventListener('pointerdown', () => el.classList.add('pressing'));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(ev, () => el.classList.remove('pressing'));
  }
  el.addEventListener('click', (e) => {
    if (fired || moved) { fired = false; moved = false; e.preventDefault(); e.stopPropagation(); return; }
    onTap?.();
  });
  el.addEventListener('keydown', (e) => {
    // Keyboard and switch users: Shift+Enter or the context-menu key does the long press.
    if ((e.key === 'Enter' && e.shiftKey) || e.key === 'ContextMenu') { e.preventDefault(); onLong?.(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap?.(); }
  });
  return el;
}

/** Round icon button. */
export function iconBtn(name: string, label: string, onClick: () => void, tint = 'var(--keyText)'): HTMLButtonElement {
  const b = h('button', { class: 'icon-btn', 'aria-label': label, title: label, style: `color:${tint}` }, icon(name));
  b.addEventListener('click', onClick);
  return b;
}

export function companyColor(co: Company) { return co === 'KMB' ? 'var(--kmb)' : 'var(--ctb)'; }

export function secondName(n: Names, lang: Lang, cls: string): HTMLElement | null {
  const x = extra(n, lang);
  return x ? h('div', { class: cls }, x) : null;
}

export function header(text: string): HTMLElement { return h('div', { class: 'section-header', role: 'heading', 'aria-level': '2' }, text); }

/** The route number in a pill tinted with the operator's colour. */
export function routeBadge(route: string, co: Company): HTMLElement { return h('div', { class: `route-badge co-${co}` }, route); }

/** A small operator tag: "KMB" in red, "CTB" in yellow. */
/** A stop's operator dot: red for KMB, yellow for Citybus, half of each at a stand both share. */
export function stopDot(cos: Company[]): HTMLElement {
  const bg = cos.length > 1 ? `linear-gradient(90deg, ${companyColor(cos[0])} 50%, ${companyColor(cos[1])} 50%)` : companyColor(cos[0]);
  return h('span', { class: 'co-dot', style: `background:${bg}` });
}
/** "KMB / LWB", "Citybus", or both at a shared stand. */
export function companiesName(cos: Company[]): string { return cos.map(companyName).join(' · '); }

export function companyTag(co: Company): HTMLElement { return h('span', { class: `co-tag co-${co}`, title: companyName(co) }, co); }

export function segmented(options: string[], selected: number, onSelect: (i: number) => void, label: string): HTMLElement {
  return h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    ...options.map((o, i) => {
      const b = h('button', { class: i === selected ? 'seg sel' : 'seg', role: 'radio', 'aria-checked': String(i === selected) }, o);
      b.addEventListener('click', () => onSelect(i));
      return b;
    }));
}

export function sortBar(options: string[], selected: number, onTap: (i: number) => void): HTMLElement {
  return h('div', { class: 'sort-bar' }, h('span', { class: 'sort-label' }, tr('SORT', '排序')),
    ...options.map((o, i) => {
      const b = h('button', { class: i === selected ? 'chip sel' : 'chip', 'aria-pressed': String(i === selected) }, o);
      b.addEventListener('click', () => onTap(i));
      return b;
    }));
}

export function emptyState(title: string, body: string, action?: string, onAction?: () => void): HTMLElement {
  const btn = action ? h('button', { class: 'pill-btn' }, action) : null;
  if (btn && onAction) btn.addEventListener('click', onAction);
  return h('div', { class: 'empty' }, h('div', { class: 'empty-title' }, title), h('div', { class: 'empty-body' }, body), btn);
}

/** Rows shaped like the list that's on its way (a badge or dot, two lines, a figure on the right), instead of "Loading…". */
export function skeletonRows(count = 4, badge = true): HTMLElement {
  const widths = [[70, 40], [55, 50], [80, 35], [60, 45]];
  return h('div', { class: 'skeleton', 'aria-label': tr('Loading', '載入中'), role: 'status' },
    ...Array.from({ length: count }, (_, i) => h('div', { class: 'sk-row' },
      h('div', { class: badge ? 'sk sk-badge' : 'sk sk-dot' }),
      h('div', { class: 'sk-lines' }, h('div', { class: 'sk sk-l1', style: `width:${widths[i % 4][0]}%` }), h('div', { class: 'sk sk-l2', style: `width:${widths[i % 4][1]}%` })),
      h('div', { class: 'sk sk-fig' }))));
}

export const skeletonBar = (w: number) => h('div', { class: 'sk sk-bar', style: `width:${w}px` });
export const divider = () => h('div', { class: 'divider' });
