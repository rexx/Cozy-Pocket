import { inspect } from './tree.mjs';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const read = path => readFileSync(path, 'utf8');
const root = '/Cozy-Pocket/';

function validate(dir, channel) {
  const base = root + (channel === 'staging' ? 'staging/' : channel ? 'preview/' + channel + '/' : '');
  const manifest = JSON.parse(read(join(dir, 'manifest.json')));
  for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], base);
  const html = read(join(dir, 'index.html'));
  const sw = read(join(dir, 'sw.js'));
  const entries = Array.from(sw.matchAll(/\{url:"([^"]+)"/g), match => match[1]);
  assert(entries.includes('manifest.json') && entries.includes('index.html'));
  for (const file of entries) {
    assert(/^(?:assets\/)?[\w-][\w.-]*$/.test(file) && existsSync(join(dir, file)), file);
  }
  const runtime = sw.match(/"\.\/(workbox-[\w-]+)"/);
  assert(runtime && existsSync(join(dir, runtime[1] + '.js')));
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert(url.startsWith(base) || url.startsWith('./'));
    const file = url.slice(url.startsWith('./') ? 2 : base.length);
    assert(/^(?:assets\/)?[\w.-]+$/.test(file) && !file.startsWith('.') && existsSync(join(dir, file)), file);
  }
  assert(html.includes('src="' + base + 'assets/index-'));
  assert(html.includes('<title>' + manifest.short_name + '</title>'));
  assert(sw.includes('cacheName:"cozy-pocket-static' + (channel ? '-' + channel : '') + '"'));
  assert(!sw.includes('cleanupOutdatedCaches'));
  if (channel) {
    const hosts = channel === 'staging' ? ' https://script.google.com https://script.googleusercontent.com' : '';
    assert(html.includes(`content="connect-src 'self'${hosts}; script-src 'self'"`));
    assert.notEqual(manifest.short_name, 'Cozy Pocket');
  } else {
    assert(sw.includes('(staging|preview)'));
  }
}

export function validateState(state) {
  inspect(state, true);
  const site = join(state, 'site');
  validate(site, '');
  const staged = join(state, 'staged-sha');
  assert.equal(existsSync(staged), existsSync(join(site, 'staging')));
  if (existsSync(staged)) {
    assert(/^[a-f0-9]{40}$/.test(read(staged)));
    validate(join(site, 'staging'), 'staging');
  }
  const previews = join(site, 'preview');
  if (existsSync(previews)) {
    for (const channel of readdirSync(previews)) validate(join(previews, channel), channel);
  }
}

export function compose(state, dist, action, channel, sha) {
  assert(/^[a-f0-9]{40}$/.test(sha));
  const site = join(state, 'site');
  const staged = join(state, 'staged-sha');
  const preview = action === 'preview' || action === 'remove';
  if (preview) assert(/^pr-[1-9][0-9]{0,8}$/.test(channel));
  else if (action === 'staging') assert.equal(channel, 'staging');
  else {
    assert(['bootstrap', 'production'].includes(action));
    assert.equal(channel, '');
  }
  inspect(state, true);
  if (action === 'bootstrap') assert(!existsSync(site));
  else validateState(state);
  if (action === 'production') {
    assert.equal(read(staged), sha, 'Release must match the current verified staging build');
    validate(join(site, 'staging'), 'staging');
  }
  const target = preview ? join(site, 'preview', channel) : join(site, channel);
  if (action === 'remove') {
    rmSync(target, { recursive: true, force: true });
    return;
  }
  inspect(dist);
  validate(dist, channel);
  mkdirSync(target, { recursive: true });
  for (const file of readdirSync(target)) {
    if (!channel && ['staging', 'preview'].includes(file)) continue;
    rmSync(join(target, file), { recursive: true });
  }
  cpSync(dist, target, { recursive: true });
  if (action === 'staging') writeFileSync(staged, sha);
}

if (import.meta.main) {
  if (process.argv[2] !== 'check') compose('state', 'incoming', ...process.argv.slice(2));
  validateState('state');
}
