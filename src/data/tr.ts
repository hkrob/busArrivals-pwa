/** The language of the app's own words (Tr.kt). Stop names have their own setting ([Lang]). */
export type UiLang = 'Auto' | 'En' | 'Zh';
export const UI_LANGS: UiLang[] = ['Auto', 'En', 'Zh'];
export const UI_LANG_LABEL: Record<UiLang, string> = { Auto: 'Auto 自動', En: 'English', Zh: '中文' };

function browserIsChinese(): boolean {
  const l = (typeof navigator !== 'undefined' && navigator.language) || 'en';
  return l.toLowerCase().split('-')[0] === 'zh';
}

let zh = browserIsChinese();

export const Tr = {
  get zh() { return zh; },
  apply(l: UiLang) { zh = l === 'Auto' ? browserIsChinese() : l === 'Zh'; },
  browserIsChinese,
};

/** [en] or [zh], whichever the app is speaking. */
export function tr(en: string, zhText: string): string { return zh ? zhText : en; }
