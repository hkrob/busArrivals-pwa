/**
 * What the repositories need from the network: a GET that returns the body or throws. Faked in tests. (Http.kt)
 * Plain GETs with no custom headers, so the browser makes no CORS preflight. A 10 s timeout, as OkHttp's callTimeout:
 * a bad connection fails instead of hanging.
 */
export interface Net {
  get(url: string): Promise<string>;
  bytes(url: string): Promise<ArrayBuffer>;
}

export class HttpStatusError extends Error {
  constructor(readonly code: number, url: string) { super(`HTTP ${code} for ${url}`); }
}

export const TIMEOUT_MS = 10_000;

async function fetchOk(url: string): Promise<Response> {
  const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
  if (!r.ok) throw new HttpStatusError(r.status, url);
  return r;
}

export const http: Net = {
  async get(url) { return (await fetchOk(url)).text(); },
  async bytes(url) { return (await fetchOk(url)).arrayBuffer(); },
};

/** A fake from a function (tests). */
export function fakeNet(get: (url: string) => Promise<string> | string): Net {
  return {
    async get(url) { return get(url); },
    async bytes(url) { return new TextEncoder().encode(await get(url)).buffer as ArrayBuffer; },
  };
}

/** Runs [jobs] [limit] at a time, in order of start. */
export async function pool<T>(jobs: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out = new Array<T>(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return out;
}
