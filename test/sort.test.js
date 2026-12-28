import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { groupOf } from '../public/sort.js';
import { saveFiles, setGroup } from '../store.js';
import { listAssets } from '../server.js';

const group = (name, more = {}) => groupOf({ name, type: 'Model', versions: [{ v: 1, ...more }], ...more });
test('sorts by name, in French and English, with accents and plurals', () => {
  assert.equal(group('Épée de feu'), 'Weapons'); assert.equal(group('Dragon egg'), 'Eggs'); assert.equal(group('Œuf doré'), 'Eggs');
  assert.equal(group('Police cars'), 'Vehicles'); assert.equal(group('Mur banque'), 'Walls and floors');
});
test('uses the type, then the notes, and says when it does not know', () => {
  assert.equal(group('Dragon', { type: 'Sound' }), 'Sound effects'); assert.equal(group('Zorblax', { notes: 'a small pet that follows you' }), 'Pets');
  assert.equal(group('Zorblax'), 'Not sorted'); assert.equal(group('Banane', { notes: 'Group: Small treasures' }), 'Treasures');
});
test('your choice wins, survives a new version, and can be undone', async () => {
  const lib = await fs.mkdtemp(path.join(os.tmpdir(), 'sort ')), now = async () => (await listAssets(lib)).assets[0];
  try {
    await saveFiles(lib, { name: 'Dragon', type: 'Model', code: 'x' }); assert.equal((await now()).group, 'Pets');
    await setGroup(lib, 'dragon', 'Characters'); await saveFiles(lib, { name: 'Dragon', type: 'Model', code: 'y' });
    assert.equal((await now()).group, 'Characters'); assert.equal((await now()).versions.length, 2);
    await setGroup(lib, 'dragon', ''); assert.equal((await now()).group, 'Pets');
    await assert.rejects(setGroup(lib, 'dragon', 'Nope')); await assert.rejects(setGroup(lib, '../dragon', 'Pets')); await assert.rejects(setGroup(lib, 'missing', 'Pets'));
  } finally { await fs.rm(lib, { recursive: true }); }
});
