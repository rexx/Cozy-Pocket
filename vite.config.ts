import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

// CI checks out shallow, so GITHUB_SHA is the only reliable source there; the
// git call covers local builds and 'unknown' covers a build from a tarball.
const resolveBuildCommit = (): string => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
};

const channel = process.env.PAGES_CHANNEL ?? '';
if (channel && !/^(staging|pr-[1-9][0-9]*)$/.test(channel)) throw new Error('Invalid Pages channel');
const base = '/Cozy-Pocket/' + (channel === 'staging' ? 'staging/' : channel ? 'preview/' + channel + '/' : '');
const title = channel === 'staging' ? 'Cozy Staging' : 'Cozy PR ' + channel.slice(3);

export default defineConfig({
  plugins: [
    react(),
    Boolean(channel) && {
      name: 'channel-installation',
      transformIndexHtml(html) {
        return html.replaceAll('Cozy Pocket', title).replace('<head>', `<head>
    <meta http-equiv="Content-Security-Policy" content="connect-src 'self'${channel === 'staging' ? ' https://script.google.com https://script.googleusercontent.com' : ''}; script-src 'self'">`);
      },
      // Vite copies public/ before writeBundle. Workbox hashes it at closeBundle.
      writeBundle({ dir }) {
        const path = dir + '/manifest.json';
        const manifest = JSON.parse(readFileSync(path, 'utf8'));
        writeFileSync(path, JSON.stringify({
          ...manifest, id: base, start_url: base, scope: base, name: title, short_name: title,
        }));
      },
    },
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // public/manifest.json is the single source of truth, so the plugin must
      // not emit a competing one.
      manifest: false,
      // No includeAssets: Vite already copies public/ into dist, where
      // globPatterns below picks the icons up. Listing them again would put
      // duplicate entries in the precache manifest.
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json}'],
        // Workbox's outdated-cache cleanup uses substring matching on scope.
        // The root worker would delete every nested installation's precache.
        cleanupOutdatedCaches: false,
        navigateFallbackDenylist: channel ? [] : [/^\/Cozy-Pocket\/(staging|preview)(?:[/?]|$)/],
        runtimeCaching: [
          {
            urlPattern: channel
              ? ({ url }) => url.href.startsWith(new URL('.', self.location.href).href)
              : ({ url }) => url.href.startsWith(new URL('.', self.location.href).href)
                && !/^\/Cozy-Pocket\/(staging|preview)(?:[/?]|$)/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: channel ? 'cozy-pocket-static-' + channel : 'cozy-pocket-static',
            },
          },
        ],
      },
    }),
  ],
  // Keep base aligned with manifest identity and
  // the icon paths in index.html. A mismatch installs fine but makes an offline
  // cold start request a URL the service worker never cached.
  // Every build gets a fresh __BUILD_TIME__, so the main chunk hash always
  // changes and the service worker precache revision always advances.
  define: {
    __CHANNEL__: JSON.stringify(channel),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_COMMIT__: JSON.stringify(resolveBuildCommit()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  base,
  build: {
    minify: 'terser',
    terserOptions: { maxWorkers: 2 },
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;

          if (id.includes('/react/') || id.includes('/react-dom/')) {
            return 'react-vendor';
          }
          if (id.includes('/@google/genai/')) {
            return 'ai-vendor';
          }
          if (id.includes('/date-fns/')) {
            return 'date-vendor';
          }
          if (id.includes('/dexie/')) {
            return 'db-vendor';
          }
          if (id.includes('/lucide-react/')) {
            return 'icons-vendor';
          }

          return undefined;
        },
      },
    },
  }
});
