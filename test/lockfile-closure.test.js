// Regression for 152641b (fix: regenerate package-lock.json so npm ci
// succeeds): the checked-in lockfile was missing @colors/colors, a dependency
// of a locked package, so a clean `npm ci` failed. Guard: every dependency
// (including optional ones) of every locked package resolves to a locked
// entry using Node's nested node_modules lookup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export function unresolved(lock) {
  const pkgs = lock.packages;
  const resolve = (from, name) => {
    let base = from;
    for (;;) {
      const cand = (base ? `${base}/` : '') + `node_modules/${name}`;
      if (pkgs[cand]) return cand;
      if (!base) return null;
      const i = base.lastIndexOf('/node_modules/');
      base = i < 0 ? '' : base.slice(0, i);
    }
  };
  const missing = [];
  for (const [path, p] of Object.entries(pkgs)) {
    if (p.link) continue;
    const deps = { ...(p.dependencies || {}), ...(p.optionalDependencies || {}) };
    if (path === '') Object.assign(deps, p.devDependencies || {});
    for (const name of Object.keys(deps)) {
      if (!resolve(path, name)) missing.push(`${path || '<root>'} -> ${name}`);
    }
  }
  return missing;
}

test('lockfile resolves every dependency (covers 152641b)', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(unresolved(lock), []);
});

test('unresolved finds a missing nested dependency and honours hoisting', () => {
  const lock = {
    packages: {
      '': { dependencies: { a: '^1' } },
      'node_modules/a': { dependencies: { b: '^1', c: '^1' } },
      'node_modules/a/node_modules/b': {},
      'node_modules/c': { optionalDependencies: { d: '^1' } },
    },
  };
  assert.deepEqual(unresolved(lock), ['node_modules/c -> d']);
  lock.packages['node_modules/d'] = {};
  assert.deepEqual(unresolved(lock), []);
});
