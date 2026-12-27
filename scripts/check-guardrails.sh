#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../services"

# Keep private functions private. Compile a disposable module from the real
# service and the checks below, without writing to the repository.
{
  cat cloudSyncService.ts
  cat <<'TEST'

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTags, joinTags } from './tagService';

const fixture = Object.freeze({
  id: 'synthetic', type: '支出', amount: 25, currency: 'TWD',
  categoryId: 'food', name: 'Demo', paymentMethod: 'cash',
  timestamp: 1700000040, updatedAt: 1700000040000, version: 2,
});

test('version wins even against a later update', () => {
  const older = { ...fixture, version: 1, updatedAt: fixture.updatedAt + 1000 };
  assert.equal(compareLocalAndCloud(fixture, older), 'local');
  assert.equal(compareLocalAndCloud(older, fixture), 'cloud');
});

test('updatedAt breaks a version tie', () => {
  const newer = { ...fixture, updatedAt: fixture.updatedAt + 1 };
  assert.equal(compareLocalAndCloud(fixture, newer), 'cloud');
  assert.equal(compareLocalAndCloud(newer, fixture), 'local');
});

test('equal revisions compare persisted content only and favor cloud on drift', () => {
  assert.equal(compareLocalAndCloud(fixture, { ...fixture, amount: 30 }), 'cloud');
  assert.equal(compareLocalAndCloud(fixture, {
    ...fixture, readableDateTime: 'different display', syncStatus: 'error',
  }), 'same');
});

test('upload strips local-only fields and normalizes millisecond timestamps', () => {
  const payload = toPayloadItem({
    ...fixture, timestamp: 1700000040000, syncStatus: 'error', lastSyncError: 'local',
  });
  assert.equal(payload.timestamp, fixture.timestamp);
  assert.equal(payload.id, fixture.id);
  assert.equal(Object.hasOwn(payload, 'syncStatus'), false);
  assert.equal(Object.hasOwn(payload, 'lastSyncError'), false);
});

test('epoch conversion respects the inclusive millisecond threshold', () => {
  assert.equal(toEpochSeconds(999999999999), 999999999999);
  assert.equal(toEpochSeconds(1000000000000), 1000000000);
  assert.equal(toEpochSeconds(1000000000999), 1000000000);
  assert.equal(toEpochSeconds(NaN), 0);
});

test('splitTags strips hash prefixes and ignores empty tokens', () => {
  assert.deepEqual(splitTags(' #tea   ##food\t#  tea\n'), ['tea', 'food', 'tea']);
  assert.deepEqual(splitTags(), []);
});

test('joinTags canonicalizes duplicates and keeps stable code point order', () => {
  assert.equal(joinTags(['#tea', 'Z', 'tea', '##', '  apple ']), 'Z apple tea');
});
TEST
} | ../node_modules/.bin/esbuild --loader=ts --bundle --platform=node --format=esm --packages=external |
  node --input-type=module
