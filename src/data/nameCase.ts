/**
 * KMB sends its English names in capitals ("SHEK TONG TSUI UC COMPLEX"); Citybus writes them in mixed case.
 * This puts a capitals name into the same style ("Shek Tong Tsui UC Complex"), keeping abbreviations and
 * brand names as they are written. A name that is already mostly lower case is left alone. (NameCase.kt)
 */
const KEEP = new Set([
  'AM', 'PM', 'BBI', 'CAD', 'CCC', 'CLP', 'CNT', 'DB', 'DHC', 'DHL', 'EKCC', 'EMSD', 'GTC', 'HK', 'HKCEC', 'HKCECE',
  'HKSYU', 'HKU', 'HKUST', 'HQ', 'HSBC', 'HSR', 'HZMB', 'IFC', 'II', 'III', 'IV', 'IVE', 'JPC', 'KMB', 'LOHAS',
  'KLN', 'LWB', 'MOKO', 'MTR', 'MUSEA', 'NOVO', 'OSH', 'PTI', 'RTHK', 'SPCA', 'TKO', 'UC', 'WKCD', 'WM', 'YMCA', 'YOHO', 'YWCA',
]);
/** Written in a particular way. */
const SPECIAL: Record<string, string> = { MEGABOX: 'MegaBox', SKYCITY: 'SkyCity', APM: 'apm' };
/** Lower case inside a name ("Mayfair by the Sea"), never first. Not "ON", "TO", "SO" or "A": those are Cantonese names. */
const SMALL = new Set(['OF', 'AND', 'THE', 'BY', 'FOR', 'AT']);

const WORD = /[A-Za-z]+(?:'[A-Za-z]+)?/g;
const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;
const DIGIT = /\p{Nd}/u;

function count(s: string, re: RegExp): number {
  let n = 0;
  for (const c of s) if (re.test(c)) n++;
  return n;
}

const cache = new Map<string, string>();

export function tidy(s: string): string {
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  const out = tidyUncached(s);
  if (cache.size > 50_000) cache.clear();
  cache.set(s, out);
  return out;
}

function tidyUncached(s: string): string {
  const letters = count(s, LETTER);
  if (letters === 0) return s;
  // Mostly capitals: KMB's style. A Citybus name with one capitals word ("LOHAS Park") is left as written.
  if (count(s, LOWER) * 3 > letters) return s;
  let first = true;
  return s.replace(WORD, (w: string, offset: number) => {
    const start = first;
    first = false;
    const prev = offset > 0 ? s[offset - 1] : undefined;
    if (LOWER.test(w)) return w;
    if (w.length === 1) return w;
    // "1ST" is one token to a reader: "1st".
    if (prev !== undefined && DIGIT.test(prev)) return w.toLowerCase();
    if (KEEP.has(w)) return w;
    if (w in SPECIAL) return SPECIAL[w];
    if (!start && SMALL.has(w)) {
      // Small words start each part too: "Argyle Street, The Astrid", "(The Mall)".
      const before = s.substring(0, offset).trimEnd();
      const last = before[before.length - 1];
      if (last !== undefined && (LETTER_OR_DIGIT.test(last) || last === '.')) return w.toLowerCase();
    }
    return w[0] + w.substring(1).toLowerCase();
  });
}
