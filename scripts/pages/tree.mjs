import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const asset = /^(?:assets\/[\w.-]+\.(?:js|css)|workbox-[\w-]+\.js|sw\.js|index\.html|manifest\.json|[\w.-]+\.(?:png|ico|svg))$/;
const metadata = ['run', 'live', 'last-good', 'staged-sha'];

function allowed(file, state) {
  if (!state) return asset.test(file);
  if (metadata.includes(file)) return true;
  const match = /^site\/(?:staging\/|preview\/pr-[1-9]\d{0,8}\/)?(.+)$/.exec(file);
  return match && asset.test(match[1]);
}

// Never descend through a link, even if it points back into this tree.
export function inspect(dir, state = false) {
  let parent = '/';
  for (const part of resolve(dir).split(sep).filter(Boolean)) {
    parent = join(parent, part);
    assert(lstatSync(parent).isDirectory(), parent);
  }
  function walk(prefix) {
    for (const name of readdirSync(join(dir, prefix))) {
      const file = prefix + name;
      const stat = lstatSync(join(dir, file));
      if (state && file === '.git' && stat.isDirectory()) continue;
      if (stat.isDirectory()) {
        assert(state ? /^(?:site|site\/preview|site\/(?:staging|preview\/pr-[1-9]\d{0,8})|site\/(?:staging\/|preview\/pr-[1-9]\d{0,8}\/)?assets)$/.test(file) : file === 'assets', file);
        walk(file + '/');
      } else {
        assert(stat.isFile() && stat.nlink === 1 && allowed(file, state), file);
      }
    }
  }
  walk('');
}

const git = (...args) => execFileSync('git', ['-C', 'state', ...args], { encoding: 'utf8' });
if (import.meta.main) {
  const [ref, action, channel] = process.argv.slice(2);
  for (const entry of git('ls-tree', '-rz', ref).split('\0').filter(Boolean)) {
    const match = /^100644 blob [a-f0-9]{40}\t(.+)$/.exec(entry);
    assert(match && allowed(match[1], true), entry);
  }
  if (action && action !== 'bootstrap') {
    for (const path of git('diff', '--no-renames', '--name-only', '-z', 'HEAD', ref).split('\0').filter(Boolean)) {
      if (path === 'live' || path === 'run' || path === 'last-good' || action === 'rollback') continue;
      if (action === 'staging') assert(path === 'staged-sha' || path.startsWith('site/staging/'));
      else if (action === 'production') assert(path.startsWith('site/') && asset.test(path.slice(5)));
      else assert(['preview', 'remove'].includes(action) && path.startsWith('site/preview/' + channel + '/'));
    }
  }
}
