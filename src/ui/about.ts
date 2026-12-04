import { LANGS, LANG_LABEL, THEME_MODES, themeLabel } from '../data/models';
import { tr, UI_LANGS, UI_LANG_LABEL } from '../data/tr';
import type { Model } from '../app/model';
import type { Release } from './changelog';
import { h, header, icon, segmented } from './dom';
import type { FeedbackDetails } from './feedback';
import { FEEDBACK_EMAIL, feedbackBody, feedbackLines, mailtoUrl } from './feedback';
import { stopsUpdatedLabel } from './status';

export const SOURCE_URL = 'https://github.com/hkrob/busArrivals-pwa';
export const ANDROID_URL = 'https://github.com/hkrob/busArrivals';
/** Always the latest release's APK (the release workflow uploads it under this fixed name too). */
export const ANDROID_APK_URL = `${ANDROID_URL}/releases/latest/download/busArrivals.apk`;
export const DATA_URL = 'https://data.gov.hk/en-data/dataset/hk-td-tis_21-etakmb';

export interface AboutEnv {
  version: string;
  releases: Release[];
  feedback: FeedbackDetails;
  /** Set when the browser offers to install the app. */
  install: (() => void) | null;
  checkForUpdate: () => Promise<boolean>;
  updateState: 'idle' | 'checking' | 'latest' | 'failed' | 'updating';
  setUpdateState: (s: AboutEnv['updateState']) => void;
}

function linkRow(iconName: string, title: string, sub: string, href: string | null, onClick?: () => void): HTMLElement {
  const inner = [h('span', { class: 'link-icon' }, icon(iconName, 22)), h('div', { class: 'grow' }, h('div', { class: 'link-title' }, title), h('div', { class: 'sub' }, sub))];
  if (href) return h('a', { class: 'link-row', href, target: '_blank', rel: 'noopener' }, ...inner);
  const b = h('button', { class: 'link-row' }, ...inner);
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

export function aboutScreen(m: Model, env: AboutEnv, openFeedback: () => void): HTMLElement[] {
  const s = m.settings;
  const features = [
    tr("A map of the bus stops around you, on the Lands Department's own map", '以地政總署地圖顯示你附近的巴士站'),
    tr('Live arrival times for every route at a stop, soonest first', '巴士站每條路線的實時到站時間，最快的排先'),
    tr("KMB, Long Win and Citybus, straight from the government's open data", '九巴、龍運及城巴，資料直接來自政府開放數據'),
    tr('Favourite stops and buses, with their next times at a glance', '收藏巴士站及路線，一眼看到下一班車'),
  ];
  const out: HTMLElement[] = [
    h('div', { class: 'about-intro' },
      h('div', { class: 'sub14 bold' }, tr('Bus Arrivals ', '巴士到站 ') + env.version),
      h('p', { class: 'lead' }, tr("When's the next bus? Hong Kong's bus stops on a map, and live arrival times from the operators.", '下一班車幾時到？在地圖上找香港的巴士站，查看巴士公司提供的實時到站時間。')),
      h('ul', { class: 'bullets' }, ...features.map((f) => h('li', null, f)))),
    linkRow('mail', tr('Send feedback', '提供意見'), tr('Report a problem or suggest an idea', '報告問題或提出建議'), null, openFeedback),
  ];
  if (env.install) out.push(linkRow('download', tr('Install the app', '安裝應用程式'), tr('Add Bus Arrivals to your home screen. It opens offline too.', '將「巴士到站」加到主畫面，離線時也能開啟。'), null, env.install));

  // The Android app: what it adds over the web, and how to get it (an APK from GitHub, not Google Play).
  out.push(header(tr('Android app', 'Android 應用程式')));
  out.push(h('div', { class: 'android' },
    h('p', { class: 'android-lead' }, tr(
      'Bus Arrivals is also an Android app, with the same map, stops and favourites as here, plus what only an installed app can do:',
      '「巴士到站」亦有 Android 應用程式，地圖、巴士站及收藏與這裡相同，並加上只有安裝的應用程式才做得到的功能：')),
    h('ul', { class: 'bullets' },
      h('li', null, tr('Arrival alerts: choose 2, 5, 10 or 15 minutes and get a notification when your bus is that close, even with the app closed',
        '到站提醒：選擇 2、5、10 或 15 分鐘，巴士快到時會通知你，即使已關閉應用程式')),
      h('li', null, tr('A home-screen widget with your favourite buses and their next times', '主畫面小工具，顯示收藏路線的下一班車時間')),
      h('li', null, tr('Keeps itself up to date', '自動保持最新版本'))),
    h('p', { class: 'android-note' }, tr(
      'Free, with no accounts, ads or tracking. Android 8 or later, about 3.5 MB. It installs from GitHub rather than Google Play: open the downloaded file, and the first time Android asks you to allow installs from your browser.',
      '免費，沒有帳戶、廣告或追蹤。需要 Android 8 或以上，約 3.5 MB。應用程式從 GitHub 而非 Google Play 安裝：開啟下載的檔案；第一次安裝時，Android 會要求你允許從瀏覽器安裝。')),
    h('a', { class: 'pill-btn', href: ANDROID_APK_URL, rel: 'noopener' }, icon('download', 20), tr('Download for Android', '下載 Android 版'))));
  out.push(linkRow('openInNew', tr('Android releases', 'Android 版本發佈'), tr("What's new in each version, and each download's SHA-256", '各版本的新功能及下載檔案的 SHA-256'), `${ANDROID_URL}/releases`));

  // Updates: the service worker brings new versions; this says whether one is waiting.
  out.push(header(tr('Updates', '更新')));
  const ready = m.updateReady;
  const updating = env.updateState === 'updating';
  const status = updating ? tr('Updating…', '正在更新…')
    : ready ? tr('A new version is ready', '新版本已準備好')
    : env.updateState === 'checking' ? tr('Checking…', '檢查中…')
    : env.updateState === 'failed' ? tr("Couldn't check. Check your connection.", '無法檢查，請檢查網絡連線。')
    : env.updateState === 'latest' ? tr("You're on the latest version", '你正在使用最新版本')
    : tr('Updates install themselves the next time you open the app', '下次開啟應用程式時會自動更新');
  const btn = h('button', { class: ready ? 'pill-btn' : 'pill-btn quiet', disabled: updating || (env.updateState === 'checking' && !ready) },
    updating ? tr('Updating…', '正在更新…') : ready ? tr('Reload to update', '重新載入以更新') : env.updateState === 'latest' ? tr('Check again', '再次檢查') : tr('Check for updates', '檢查更新'));
  btn.addEventListener('click', async () => {
    if (ready) { ready(); return; }
    env.setUpdateState('checking');
    try { env.setUpdateState((await env.checkForUpdate()) ? 'idle' : 'latest'); } catch { env.setUpdateState('failed'); }
  });
  out.push(h('div', { class: 'update' }, h('div', { class: 'bold16' }, tr('Bus Arrivals ', '巴士到站 ') + env.version),
    h('div', { class: env.updateState === 'failed' ? 'sub error' : 'sub' }, status), btn));

  out.push(header(tr('App language', '應用程式語言')), segmented(UI_LANGS.map((l) => UI_LANG_LABEL[l]), UI_LANGS.indexOf(s.uiLang), (i) => m.setUiLang(UI_LANGS[i]), tr('App language', '應用程式語言')));
  out.push(header(tr('Stop names', '巴士站名稱')), segmented(LANGS.map((l) => LANG_LABEL[l]), LANGS.indexOf(s.lang), (i) => m.setLang(LANGS[i]), tr('Stop names', '巴士站名稱')));
  out.push(header(tr('Theme', '主題')), segmented(THEME_MODES.map(themeLabel), THEME_MODES.indexOf(s.theme), (i) => m.setTheme(THEME_MODES[i]), tr('Theme', '主題')));

  out.push(header(tr('Data', '資料')));
  if (m.stops.stops.length) {
    const when = m.stops.updatedAt !== null ? stopsUpdatedLabel(m.stops.updatedAt, m.now) : tr('saved in this browser', '已儲存在此瀏覽器');
    out.push(h('div', { class: 'data-row' }, h('div', { class: 'bold16' }, tr('Bus stop list', '巴士站列表')),
      h('div', { class: 'sub' }, m.stops.stops.length.toLocaleString('en-US') + tr(' stops · ', ' 個巴士站 · ') + when)));
  }
  out.push(h('p', { class: 'data-note' }, tr('Arrival times and stops: KMB/LWB and Citybus real-time ETA data from DATA.GOV.HK. Map: © Lands Department, HKSAR Government. Times are the operators\' estimates and can change.',
    '到站時間及巴士站：九巴／龍運及城巴實時到站數據，來自資料一線通 DATA.GOV.HK。地圖：© 香港特別行政區政府地政總署。時間為巴士公司的估計，可能會有變動。')));
  out.push(linkRow('openInNew', 'DATA.GOV.HK', tr('The open data behind the arrival times', '到站時間背後的開放數據'), DATA_URL));
  out.push(linkRow('openInNew', tr('Privacy', '私隱政策'), tr('No accounts or ads. Visits are counted anonymously, with no cookies. Location stays on your device.', '沒有帳戶或廣告。只以匿名方式統計瀏覽次數，不使用 cookies。位置只留在你的裝置。'), `${SOURCE_URL}/blob/main/PRIVACY.md`));
  out.push(linkRow('openInNew', 'github.com/hkrob/busArrivals-pwa', tr('Source code for this web app', '此網頁應用程式的原始碼'), SOURCE_URL));

  out.push(header(tr("What's new", '新功能')));
  if (env.releases.length === 0) out.push(h('div', { class: 'note' }, tr('No release notes available.', '沒有版本說明。')));
  env.releases.slice(0, 4).forEach((r, n) => {
    const full = n === 0 || r.summary === null;
    out.push(h('div', { class: 'release' },
      h('div', { class: 'line gap8' }, h('span', { class: 'bold16' }, r.version), r.version === env.version ? h('span', { class: 'installed' }, tr('INSTALLED', '已安裝')) : null),
      full ? h('ul', { class: 'bullets small' }, ...r.items.map((i) => h('li', null, i))) : h('div', { class: 'sub14' }, r.summary!)));
  });
  return out;
}

/** The feedback form: the message, what else is sent, then the device's mail app (or a copy, if there isn't one). */
export function openFeedbackDialog(details: FeedbackDetails, say: (t: string) => void) {
  const text = h('textarea', { class: 'fb-text', rows: '5', placeholder: tr('Your feedback', '你的意見'), 'aria-label': tr('Your feedback', '你的意見') });
  const send = h('button', { class: 'text-btn bold', disabled: true }, tr('Send', '傳送'));
  const copy = h('button', { class: 'text-btn', disabled: true }, tr('Copy', '複製'));
  const cancel = h('button', { class: 'text-btn' }, tr('Cancel', '取消'));
  const dlg = h('dialog', { class: 'feedback', 'aria-label': tr('Send feedback', '提供意見') },
    h('h2', { class: 'fb-title' }, tr('Send feedback', '提供意見')),
    h('p', { class: 'sub14' }, tr(`Tell us what's wrong or what you'd like. Your email app opens with this ready to send to ${FEEDBACK_EMAIL}.`, `告訴我們遇到的問題或你的建議。你的電郵應用程式會開啟，預備寄到 ${FEEDBACK_EMAIL}。`)),
    text,
    h('div', { class: 'sub bold' }, tr('Also included:', '同時附上：')),
    ...feedbackLines(details).map((l) => h('div', { class: 'sub' }, l)),
    h('div', { class: 'fb-actions' }, copy, h('span', { class: 'grow' }), cancel, send));
  text.addEventListener('input', () => { const empty = text.value.trim() === ''; send.disabled = empty; copy.disabled = empty; });
  cancel.addEventListener('click', () => dlg.close());
  send.addEventListener('click', () => { location.href = mailtoUrl(text.value, details); dlg.close(); });
  // A web page can't tell whether a mail app opened, so the text can also be copied and sent by hand.
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(feedbackBody(text.value, details));
      say(tr(`Copied. Send it to ${FEEDBACK_EMAIL}`, `已複製，請寄到 ${FEEDBACK_EMAIL}`));
    } catch { say(tr(`Couldn't copy. Send your feedback to ${FEEDBACK_EMAIL}`, `無法複製，請將意見寄到 ${FEEDBACK_EMAIL}`)); }
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  text.focus();
}
