/** [summary] is the entry's "> " line: a few words that stand for the whole release once it's no longer the newest. (Changelog.kt) */
export interface Release { version: string; items: string[]; summary: string | null }

export function parseChangelog(markdown: string): Release[] {
  const out: Release[] = [];
  let version: string | null = null;
  let items: string[] = [];
  let summary: string | null = null;
  const flush = () => {
    if (version !== null && items.length) out.push({ version, items, summary });
    items = [];
    summary = null;
  };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('## ')) { flush(); version = line.slice(3).trim().replace(/^v/, ''); }
    else if (version !== null && line.startsWith('>') && items.length === 0) summary = line.slice(1).trim() || null;
    else if (version !== null && (line.startsWith('- ') || line.startsWith('* '))) items.push(line.slice(2).trim());
    // A wrapped bullet continues on the next line.
    else if (version !== null && line !== '' && items.length && !line.startsWith('#')) items[items.length - 1] += ' ' + line;
  }
  flush();
  return out;
}
