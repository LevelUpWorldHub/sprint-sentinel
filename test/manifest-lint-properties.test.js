// Property backfill for fix commit 2a4421d ("forge: record registered app id and fix
// manifest lint for deploy"). The fix restored three deploy invariants in manifest.yml:
//   1. app.id is the registered Forge app ARI, not the all-zero placeholder.
//   2. timeoutSeconds appears only on functions that support custom timeouts, i.e.
//      functions used by scheduledTrigger (or consumer) modules, never on functions
//      used by trigger or action modules.
//   3. The api.x.ai egress entry declares no "category: analytics", which is not a
//      pre-approved analytics domain.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as fc from 'fast-check';
import { parse } from 'yaml';

const REGISTERED_APP_ID = 'ari:cloud:ecosystem::app/0c44d8ab-6ff2-43ea-975d-40830d7b0eb7';
const PLACEHOLDER_APP_ID = 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001';
const APP_ID_PATTERN = /^ari:cloud:ecosystem::app\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIMEOUT_CAPABLE_MODULES = ['scheduledTrigger', 'consumer'];

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));

function entriesOf(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function functionKeysUsedBy(moduleNames) {
  const keys = new Set();
  for (const name of moduleNames) {
    for (const entry of entriesOf(manifest.modules[name])) {
      if (entry && typeof entry.function === 'string') keys.add(entry.function);
    }
  }
  return keys;
}

function egressBackends() {
  const external = manifest.permissions?.external ?? {};
  const backends = [];
  for (const group of Object.values(external)) {
    for (const list of Object.values(group ?? {})) {
      for (const backend of entriesOf(list)) {
        if (backend && typeof backend === 'object') backends.push(backend);
      }
    }
  }
  return backends;
}

test('app.id is the registered Forge app id, not the placeholder (covers 2a4421d)', () => {
  const id = manifest.app?.id;
  assert.equal(id, REGISTERED_APP_ID);
  assert.match(id, APP_ID_PATTERN);
  assert.notEqual(id, PLACEHOLDER_APP_ID);
});

test('timeoutSeconds only on scheduledTrigger or consumer functions (covers 2a4421d)', async () => {
  const functions = entriesOf(manifest.modules.function);
  assert.ok(functions.length > 0);
  const allowed = functionKeysUsedBy(TIMEOUT_CAPABLE_MODULES);
  await fc.assert(
    fc.property(fc.constantFrom(...functions), (fn) => {
      if (fn.timeoutSeconds === undefined) return true;
      return allowed.has(fn.key);
    }),
    { numRuns: 200 },
  );
});

test('egress backends never declare category analytics (covers 2a4421d)', async () => {
  const backends = egressBackends();
  assert.ok(backends.some((backend) => backend.address === 'api.x.ai'), 'api.x.ai egress is declared');
  await fc.assert(
    fc.property(fc.constantFrom(...backends), (backend) => backend.category !== 'analytics'),
    { numRuns: 100 },
  );
});
