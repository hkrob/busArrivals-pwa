# Bus Arrivals (web)

Live arrival times for Hong Kong's KMB, Long Win and Citybus buses, as an installable web app. A port of the
[Android app](https://github.com/hkrob/busArrivals): same screens, same data, same look.

- Plain TypeScript, Vite and Leaflet. No framework and no server: the browser calls the government open-data feeds,
  which allow it (CORS `*`).
- Offline: a service worker (vite-plugin-pwa / Workbox) keeps the app shell, fonts and map tiles. The arrival feeds are
  never cached by the service worker; the app keeps the last times per stop itself and says when it's showing them.
- Bus stops come from the snapshot at `https://hkbus.robcloud.org/stops-v1.json.gz` (built by the Android project's
  job), with the per-company feeds as a fallback.

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # the ported logic: parsing, merging, name casing, status text
npm run build      # typecheck + production build into dist/
npx vite preview --port 4173
python3 scripts/browser_check.py OUT_DIR light en   # Playwright run against the preview (live feeds)
```

`scripts/make_icons.py` renders the PNG icons from `public/icons/icon.svg`.

## Layout

- `src/data/` — the ported Kotlin data layer (`feeds`, `stops`, `eta`, `routeDetail`, `nameCase`, `stopMerge`, …).
- `src/app/model.ts` — the view model (MainViewModel).
- `src/ui/` — screens, map, status text, search, feedback.
- `tests/` — Vitest, with the Android app's feed fixtures.

## Deploy

Cloudflare Pages, `dist/` as the output folder; `public/_headers` sets the caching rules.
