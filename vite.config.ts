import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import fs from 'fs/promises';
import { execSync } from 'child_process';
import crypto from 'crypto';
import { buildProvenancePlugin } from './tools/build-provenance.mjs';
import { injectCsp } from './tools/csp.mjs';

function getBuildHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();
  } catch {
    return crypto.createHash('sha256').update(new Date().toISOString()).digest('hex').slice(0, 7);
  }
}

// Changes on every build. Used to give the service worker a fresh URL each
// deploy — see swRegisterInlinePlugin.
const BUILD_TIME = new Date().toISOString();
const BUILD_ID   = Date.now().toString(36);

// This origin also hosts independent projects (for example /about). Keep the
// SPA fallback restricted to paths owned by Echo so its service worker
// never supplies index.html for another project's navigation.
const APP_NAVIGATION_ALLOWLIST = [
  /^\/$/,
  /^\/(?:onboarding|home|communities|spaces|create|create-community|create-poll|profile|settings|network|chain-explorer|search|resilience|claim-username|chatrooms)(?:\/|$)/,
  /^\/(?:community|poll|post|user|u|vote|results|receipt|chat|chatroom|join)(?:\/|$)/,
  /^\/auth\/callback(?:\/|$)/,
];

/**
 * Registers the service worker from an inline <script> in index.html, at a
 * per-build URL (`/sw.js?v=<BUILD_ID>`).
 *
 * Why not vite-plugin-pwa's injectRegister: the host (Hostinger/LiteSpeed
 * behind Cloudflare) serves every .js with `max-age=31536000, immutable`,
 * including sw.js and registerSW.js — our .htaccess overrides are not applied.
 * Cloudflare then pins both at the edge for a year, so new builds are never
 * fetched and the old service worker keeps serving its old precache forever.
 *
 * index.html is the one entry point the host sends `no-cache` for (and CF
 * leaves uncached), so the registration must live inside it, and the SW URL
 * must differ per build — CF's cache key includes the query string, so a new
 * ?v= is a guaranteed cache miss.
 *
 * updateViaCache: 'none' additionally stops the browser's own HTTP cache from
 * satisfying update checks with the immutable copy.
 */
function swRegisterInlinePlugin() {
  return {
    name: 'sw-register-inline',
    apply: 'build' as const,
    transformIndexHtml() {
      if (isNativeBuild) return;
      return [{
        tag: 'script',
        injectTo: 'body' as const,
        children: [
          `if ('serviceWorker' in navigator) {`,
          `  window.addEventListener('load', function () {`,
          `    navigator.serviceWorker`,
          `      .register('/sw.js?v=${BUILD_ID}', { scope: '/', updateViaCache: 'none' })`,
          `      .then(function (r) { r.update(); })`,
          `      .catch(function () {});`,
          `  });`,
          `}`,
        ].join('\n'),
      }];
    },
  };
}

/**
 * bip39 ships ten wordlists (czech, chinese, korean, french, italian, spanish,
 * japanese, portuguese, english…) via a CommonJS `_wordlists` module, so none of
 * them can be tree-shaken. The app only ever uses the default (English) list —
 * cryptoService/mnemonicHelper never pass a wordlist or call setDefaultWordlist —
 * so the other nine were dead weight in the crypto chunk.
 *
 * bip39's own source documents this pattern ("Bundles may remove wordlists they
 * don't need"; the default is whichever is present, English being last). The
 * replacement exposes the identical shape with English only, so mnemonics,
 * validation and seed derivation are bit-for-bit unchanged.
 *
 * If you ever need another language, delete this plugin.
 */
function bip39EnglishOnlyPlugin() {
  return {
    name: 'bip39-english-only',
    enforce: 'pre' as const,
    load(id: string) {
      if (!/node_modules[\\/]bip39[\\/]src[\\/]_wordlists\.js$/.test(id)) return null;
      return [
        '"use strict";',
        'Object.defineProperty(exports, "__esModule", { value: true });',
        'const english = require("./wordlists/english.json");',
        'exports.wordlists = { english, EN: english };',
        'exports._default = english;',
      ].join('\n');
    },
  };
}
// yep, this is a hack. Vite's dev server doesn't support SPA fallback out of the box 
function spaRouteFallbackPlugin() {
  const blockedPrefixes = ['/src/', '/node_modules/', '/@vite/', '/@fs/', '/assets', '/public/'];
  return {
    name: 'spa-route-fallback',
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        const url     = req.url?.split('?')[0] ?? '/';
        const accepts = String(req.headers?.accept || '');
        if (
          !url || url === '/' || req.method !== 'GET' ||
          !accepts.includes('text/html') ||
          blockedPrefixes.some(p => url.startsWith(p)) ||
          path.extname(url)
        ) { next(); return; }
        try {
          const html        = await fs.readFile(path.resolve(__dirname, 'index.html'), 'utf8');
          const transformed = await server.transformIndexHtml(url, html, req.originalUrl);
          res.setHeader('Content-Type', 'text/html');
          res.statusCode = 200;
          res.end(transformed);
        } catch (e) { next(e); }
      });
    },
  };
}

const isNativeBuild = process.env.CAP_BUILD === '1';
const isTauriBuild = !!process.env.TAURI_ENV_PLATFORM;

/**
 * Content-Security-Policy for the web build (see tools/csp.mjs). Runs last so it
 * hashes the exact inline scripts that ship. Native shells inject their own
 * bridge scripts and are left alone.
 */
function cspPlugin() {
  return {
    name: 'content-security-policy',
    apply: 'build' as const,
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        return isNativeBuild || isTauriBuild ? html : injectCsp(html);
      },
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [
    buildProvenancePlugin(),
    vue({
      template: {
        compilerOptions: {
          // ion-icon is a genuine native custom element from the ionicons
          // package; every other <ion-*> tag (ion-modal, ion-button, ion-page,
          // …) is a real Vue component registered by @ionic/vue and must stay
          // resolvable — excluding the whole ion- prefix breaks all of Ionic.
          isCustomElement: (tag) => tag === 'ion-icon',
        },
      },
    }),
    spaRouteFallbackPlugin(),
    swRegisterInlinePlugin(),
    cspPlugin(),
    bip39EnglishOnlyPlugin(),
    ...(isNativeBuild ? [] : [
      VitePWA({
        registerType: 'autoUpdate',
        // Registration is inlined into index.html instead — the emitted
        // registerSW.js is served immutable by the host and goes stale.
        injectRegister: null,
        manifest: {
          name: 'Echo',
          short_name: 'Echo',
          description: 'Decentralized, censorship-resistant polling & discussion',
          theme_color: '#040506',
          background_color: '#040506',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: '/pwa-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          // Installed Echo appears in the phone's share sheet: sharing a headline or
          // link from any app opens "Create a poll" with it prefilled.
          share_target: {
            action: '/create-poll',
            method: 'GET',
            params: { title: 'title', text: 'text', url: 'url' },
          },
          // Long-press the app icon.
          shortcuts: [
            { name: 'New poll', short_name: 'Poll', url: '/create-poll', icons: [{ src: '/pwa-192.png', sizes: '192x192' }] },
            { name: 'Search', short_name: 'Search', url: '/search', icons: [{ src: '/pwa-192.png', sizes: '192x192' }] },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,woff2,ttf,png}'],
          navigateFallback: '/index.html',
          navigateFallbackAllowlist: APP_NAVIGATION_ALLOWLIST,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/api\/(posts|polls|communities|feed|comment-counts|trending-categories)/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'api-feed-cache',
                expiration: { maxEntries: 50, maxAgeSeconds: 60 },
              },
            },
          ],
        },
      }),
    ]),
  ],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      buffer: 'buffer',
      os:     'os-browserify/browser',
      path:   'path-browserify',
      stream: 'stream-browserify',
    },
  },

  define: {
    'process.env':      {},
    'process.platform': JSON.stringify('browser'),
    'process.versions': JSON.stringify({}),
    global:             'globalThis',
    'import.meta.env.VITE_BUILD_HASH': JSON.stringify(getBuildHash()),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(BUILD_TIME),
  },

  optimizeDeps: {
    include: [
      'vue', 'vue-router', 'pinia',
      '@ionic/vue',
      'buffer', 'os-browserify/browser',
      'ionicons/icons',
    ],
    exclude: [
      'ipfs-core',
      'libp2p-webrtc-star',
    ],
    esbuildOptions: { define: { global: 'globalThis' } },
  },

  build: {
    sourcemap: false,
    assetsDir: 'assets2',
    chunkSizeWarningLimit: 600,
    // es2022: gun-shim.ts uses top-level await to load Gun from CDN
    target: 'es2022',
    minify: 'esbuild',
    cssMinify: true,
    cssCodeSplit: true,
    reportCompressedSize: false,
    commonjsOptions: { transformMixedEsModules: true },

    rollupOptions: {
      external: (id) => {
        if (id === 'ipfs-core' || id === 'libp2p-webrtc-star') return true;
        return false;
      },

      onwarn(warning, warn) {
        if (warning.code === 'SOURCEMAP_ERROR')     return;
        if (warning.code === 'CIRCULAR_DEPENDENCY') return;
        warn(warning);
      },

      output: {
        chunkFileNames:  'assets2/[name]-[hash].js',
        entryFileNames:  'assets2/[name]-[hash].js',
        assetFileNames:  'assets2/[name]-[hash].[ext]',

        manualChunks(id) {
          if (
            id.includes('node_modules/ipfs-core') ||
            id.includes('node_modules/libp2p-webrtc-star')
          ) return 'vendor-dead';

          // Gun bundled via shim — gets its own cache key
          if (id.includes('node_modules/gun')) return 'vendor-gun';

          // Ionic UI — own cache key
          if (id.includes('node_modules/@ionic')) return 'vendor-ionic';

          // Ionicons SVG data
          if (id.includes('node_modules/ionicons')) return 'vendor-ionicons';

          // Image compression — only via dynamic import
          if (id.includes('node_modules/browser-image-compression')) return 'vendor-image';

          // Crypto / keys — signing only, already behind dynamic import()
          if (
            id.includes('node_modules/@noble') ||
            id.includes('node_modules/bip39')  ||
            id.includes('node_modules/@scure')
          ) return 'vendor-crypto';

          // Vue ecosystem — long cache lifetime
          if (
            id.includes('node_modules/vue')       ||
            id.includes('node_modules/pinia')      ||
            id.includes('node_modules/vue-router') ||
            id.includes('node_modules/@vue')       ||
            id.includes('node_modules/@intlify')   ||
            id.includes('node_modules/@unhead')
          ) return 'vendor-vue';

          // NOTE: there used to be a `signalProtocol` rule here. Forcing that file
          // into a manual chunk also dragged its dependencies (CryptoService,
          // StorageService, …) into "vendor-signal", which the entry bundle and
          // nearly every service then imported — so the chunk named "lazy" was
          // on the critical path of every page. Let Rollup split it naturally.

          // Let Rollup place other dependencies by their actual graph. A catch-all
          // vendor-misc grouped low-level Vue/i18n dependencies with Vue consumers,
          // creating a cross-chunk cycle and a production-only initialization error.
        },
      },
    },
  },

  server: {
    fs: { strict: false },
  },
});






















