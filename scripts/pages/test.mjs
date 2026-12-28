import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, renameSync, cpSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { compose } from './compose.mjs';

const temp = mkdtempSync(join(tmpdir(), 'pages-'));
const state = join(temp, 'state');
mkdirSync(state);
const site = join(state, 'site');
const sha = 'a'.repeat(40);
const build = channel => {
  if (process.argv[2]) return join(process.argv[2], channel || 'prod');
  execFileSync('node_modules/.bin/vite', ['build'], {
    stdio: 'inherit', env: { ...process.env, PAGES_CHANNEL: channel },
  });
  return 'dist';
};
const compare = (dir, name) => execFileSync('diff', ['-r', dir, join(temp, name)]);
try {
  const prod = build('');
  assert.throws(() => compose(state, prod, 'staging', 'staging', sha));
  compose(state, prod, 'bootstrap', '', sha);
  cpSync(prod, join(temp, 'prod'), { recursive: true });
  assert.throws(() => compose(state, prod, 'bootstrap', '', sha));
  assert.throws(() => compose(state, prod, 'preview', '../', sha));
  assert.throws(() => compose(state, prod, 'preview', 'pr-1', sha));
  for (const c of ['staging', 'pr-1', 'pr-2']) {
    const dist = build(c);
    compose(state, dist, c === 'staging' ? 'staging' : 'preview', c, sha);
    cpSync(dist, join(temp, c), { recursive: true });
  }
  const release = join(temp, 'prod');
  execFileSync('diff', ['-r', '-x', 'preview', '-x', 'staging', site, release]);
  assert.throws(() => compose(state, release, 'production', '', 'b'.repeat(40)));
  writeFileSync(join(site, 'workbox-obsolete.js'), '');
  compose(state, release, 'production', '', sha);
  assert(!existsSync(join(site, 'workbox-obsolete.js')));
  compare(join(site, 'staging'), 'staging');
  compare(join(site, 'preview/pr-1'), 'pr-1');
  compose(state, null, 'remove', 'pr-1', sha);
  assert(!existsSync(join(site, 'preview/pr-1')));
  compare(join(site, 'preview/pr-2'), 'pr-2');
  compose(state, join(temp, 'pr-1'), 'preview', 'pr-1', sha);
  if (process.argv[3]) cpSync(site, process.argv[3], { recursive: true });
  renameSync(join(site, 'preview'), join(temp, 'sibling'));
  symlinkSync(join(temp, 'sibling'), join(site, 'preview'));
  assert.throws(() => compose(state, null, 'remove', 'pr-1', sha));
  compare(join(temp, 'sibling/pr-1'), 'pr-1');
  symlinkSync(temp, join(temp, 'ancestor'));
  assert.throws(() => compose(join(temp, 'ancestor/state'), null, 'remove', 'pr-1', sha));
  execFileSync('bash', ['scripts/pages/test-publish.sh', temp], { stdio: 'inherit' });
  console.log('Pages composition and publication passed');
} finally {
  rmSync(temp, { recursive: true });
}
