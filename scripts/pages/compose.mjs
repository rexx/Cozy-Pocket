import assert from 'node:assert/strict';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const read = path => readFileSync(path, 'utf8');
const root = '/Cozy-Pocket/';

function validate(dir, channel) {
  const base = root + (channel === 'staging' ? 'staging/' : channel ? 'preview/' + channel + '/' : '');
  const manifest = JSON.parse(read(join(dir, 'manifest.json')));
  for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], base);
  const html = read(join(dir, 'index.html'));
  const sw = read(join(dir, 'sw.js'));
  assert(html.includes('src="' + base + 'assets/index-'));
  assert(html.includes('<title>' + manifest.short_name + '</title>'));
  assert(sw.includes('cacheName:"cozy-pocket-static' + (channel ? '-' + channel : '') + '"'));
  assert(!sw.includes('cleanupOutdatedCaches'));
  if (channel) {
    assert(html.includes("connect-src 'self'"));
    assert.notEqual(manifest.short_name, 'Cozy Pocket');
  } else {
    assert(sw.includes('(staging|preview)'));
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
  if (action === 'bootstrap') assert(!existsSync(site));
  else validate(site, '');
  if (action === 'production') {
    assert.equal(read(staged), sha, 'Release must match the current verified staging build');
    validate(join(site, 'staging'), 'staging');
  }
  const target = preview ? join(site, 'preview', channel) : join(site, channel);
  if (action === 'remove') {
    rmSync(target, { recursive: true, force: true });
    return;
  }
  // Only public build assets may enter the generated branch. No nested
  // releases, Git control files, links, source maps or environment files.
  for (const file of readdirSync(dist, { recursive: true })) {
    const stat = lstatSync(join(dist, file));
    if (file === 'assets' && stat.isDirectory()) continue;
    assert(stat.isFile() && /^(?:assets\/)?[a-zA-Z0-9_-][\w.-]*\.(js|css|png|ico|svg|html|json)$/.test(file), file);
  }
  validate(dist, channel);
  mkdirSync(target, { recursive: true });
  for (const file of readdirSync(target)) {
    if (!channel && ['staging', 'preview'].includes(file)) continue;
    rmSync(join(target, file), { recursive: true });
  }
  cpSync(dist, target, { recursive: true });
  if (action === 'staging') writeFileSync(staged, sha);
}

if (import.meta.main) compose('state', 'incoming', ...process.argv.slice(2));
