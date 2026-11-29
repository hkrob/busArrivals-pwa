/** Feedback by email (Feedback.kt), with the web's version of the "about this phone" lines. */
export const FEEDBACK_EMAIL = 'busarrivals@robcloud.org';

export interface FeedbackDetails { version: string; device: string; browser: string; language: string }

export const feedbackLines = (d: FeedbackDetails) =>
  [`App: Bus Arrivals ${d.version} (web)`, `Device: ${d.device}`, `Browser: ${d.browser}`, `Language: ${d.language}`];

/** "Samsung SM-S948B"; the model alone when it already starts with the maker ("Google Pixel 6" stays as is). */
export function deviceName(maker: string | null | undefined, model: string | null | undefined): string {
  const m = (model ?? '').trim();
  const mk0 = (maker ?? '').trim();
  const mk = mk0 ? mk0[0].toUpperCase() + mk0.slice(1) : '';
  if (m === '') return mk || 'Unknown';
  if (mk === '' || m.toLowerCase().startsWith(mk.toLowerCase())) return m;
  return `${mk} ${m}`;
}

export const feedbackSubject = (version: string) => `Bus Arrivals ${version} feedback`;
export const feedbackBody = (message: string, d: FeedbackDetails) => message.trim() + '\n\n---\n' + feedbackLines(d).join('\n') + '\n';

export function mailtoUrl(message: string, d: FeedbackDetails): string {
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(feedbackSubject(d.version))}&body=${encodeURIComponent(feedbackBody(message, d))}`;
}

interface UAData {
  brands?: { brand: string; version: string }[];
  platform?: string;
  getHighEntropyValues?(hints: string[]): Promise<{ model?: string; platformVersion?: string; fullVersionList?: { brand: string; version: string }[] }>;
}

/** What the browser will say about itself. Chromium gives the model on Android; Safari and Firefox only the UA string. */
export async function browserDetails(): Promise<{ device: string; browser: string }> {
  const ua = navigator.userAgent;
  const data = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
  let os = /Android ([\d.]+)/.exec(ua)?.[0] ?? /(iPhone|iPad).*? OS ([\d_]+)/.exec(ua)?.slice(1).join(' ').replace(/_/g, '.') ??
    (/Windows NT/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS');
  let model = '';
  let browser = /Edg\/([\d]+)/.exec(ua) ? `Edge ${/Edg\/([\d]+)/.exec(ua)![1]}` :
    /Firefox\/([\d]+)/.exec(ua) ? `Firefox ${/Firefox\/([\d]+)/.exec(ua)![1]}` :
    /Chrome\/([\d]+)/.exec(ua) ? `Chrome ${/Chrome\/([\d]+)/.exec(ua)![1]}` :
    /Version\/([\d.]+).*Safari/.exec(ua) ? `Safari ${/Version\/([\d.]+)/.exec(ua)![1]}` : 'Unknown browser';
  if (data?.getHighEntropyValues) {
    try {
      const h = await data.getHighEntropyValues(['model', 'platformVersion', 'fullVersionList']);
      model = h.model ?? '';
      if (data.platform && h.platformVersion) os = `${data.platform} ${h.platformVersion}`;
      const b = h.fullVersionList?.find((x) => !/Not.?A.?Brand|Chromium/i.test(x.brand));
      if (b) browser = `${b.brand} ${b.version.split('.')[0]}`;
    } catch { /* keep the UA string's answer */ }
  }
  const standalone = matchMedia('(display-mode: standalone)').matches ? ', installed' : '';
  return { device: [model, os].filter(Boolean).join(' · '), browser: browser + standalone };
}
