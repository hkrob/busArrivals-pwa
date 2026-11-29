import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Real responses captured from the government feeds (trimmed), copied from the Android app's test resources. */
export const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
export const fixtureBytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))));

export const HK = 'Asia/Hong_Kong';
/** A wall-clock time in Hong Kong (UTC+8, no DST). */
export const hk = (y: number, mo: number, d: number, h: number, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h - 8, mi, s);
