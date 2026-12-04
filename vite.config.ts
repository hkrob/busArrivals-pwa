import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Cloudflare Web Analytics (no cookies), only in the live build: Cloudflare Pages builds of main, or BEACON=1 to test
 * it. Local runs and preview branches don't report. Cloudflare adds its own copy to pages it serves; this one is in the
 * page itself so opens from the service worker's saved copy count too, while the device is online (offline, the
 * script can't load or report).
 */
const beacon = {
  name: 'cf-beacon',
  apply: 'build' as const,
  transformIndexHtml(html: string) {
    if (process.env.CF_PAGES_BRANCH !== 'main' && process.env.BEACON !== '1') return html;
    return html.replace('</body>', `    <script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "a4c73506178b4e1ab161d6fab138c5e9", "spa": false}'></script>\n  </body>`);
  },
};

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', sourcemap: true },
  test: { include: ['tests/**/*.test.ts'] },
  plugins: [
    beacon,
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Bus Arrivals 巴士到站',
        short_name: 'Bus Arrivals',
        description: "Hong Kong's bus stops on a map, with live KMB/LWB and Citybus arrival times.",
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['travel', 'navigation', 'utilities'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The app shell and fonts. The arrival feeds are never cached here: the app keeps the last times itself,
        // so it knows they're old and can show the red X.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname === 'mapapi.geodata.gov.hk',
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 2000, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
});
