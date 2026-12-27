import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = 'dist';
const assets = join(dist, 'assets');
const chunks = readdirSync(assets).filter(name => /\.(js|css)$/.test(name)).sort();
const entries = chunks.filter(name => /^index-.*\.js$/.test(name));
if (entries.length !== 1) throw new Error('Expected one index JS chunk. Run npm run build first.');

const sizes = chunks.map(name => {
  const data = readFileSync(join(assets, name));
  return { name, raw: data.length, gzip: gzipSync(data).length };
});
const main = sizes.find(chunk => chunk.name === entries[0]);

// Read only the generated Workbox manifest. Fail closed if its format changes.
const worker = readFileSync(join(dist, 'sw.js'), 'utf8');
const manifest = worker.match(/\.precacheAndRoute\(\[([^\]]+)\]/)?.[1];
const urls = Array.from(manifest?.matchAll(/\{url:"([^"]+)",revision:(?:"[^"]+"|null)\}/g) ?? []);
if (!manifest || urls.map(match => match[0]).join(',') !== manifest) {
  throw new Error('Unexpected Workbox manifest. Check dist/sw.js before updating the parser.');
}
const precache = urls.reduce((sum, [, url]) => sum + statSync(join(dist, url)).size, 0);
console.table(sizes);
console.log(`Precache: ${urls.length} entries, ${precache} bytes (${(precache / 1024).toFixed(2)} KiB)`);

const limits = { raw: 304000, gzip: 84900, precache: 1098000 };
for (const [key, value] of Object.entries({ raw: main.raw, gzip: main.gzip, precache })) {
  if (value > limits[key]) {
    console.error(`${key} exceeds budget: ${value} > ${limits[key]} bytes`);
    process.exitCode = 1;
  }
}
