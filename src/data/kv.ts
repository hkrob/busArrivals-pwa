import { get, set, del } from 'idb-keyval';

/** Where large data lives (the stop list, the route list, last arrivals): IndexedDB in the browser, a Map in tests. */
export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export const idb: KV = {
  async get<T>(key: string) { try { return (await get(key)) as T | undefined; } catch { return undefined; } },
  async set(key, value) { try { await set(key, value); } catch { /* storage full or blocked: keep working from memory */ } },
  async del(key) { try { await del(key); } catch { /* ignore */ } },
};

export function memoryKV(): KV {
  const m = new Map<string, unknown>();
  return {
    async get<T>(key: string) { return structuredClone(m.get(key)) as T | undefined; },
    async set(key, value) { m.set(key, structuredClone(value)); },
    async del(key) { m.delete(key); },
  };
}
