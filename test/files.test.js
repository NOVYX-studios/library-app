import test from 'node:test';
import assert from 'node:assert/strict';
import { groupFiles, typesFor } from '../public/files.js';
import { groupOf } from '../public/sort.js';

const f = (...names) => names.map(name => ({ name }));
test('files with the same name become one asset, sounds and 3D files stay alone', () => {
  const { rows, refused } = groupFiles(f('menu.png', 'menu.rbxm', 'pop.wav', 'pop.png', 'menu.jpg', 'pop.fbx', 'van.glb', 'noext', 'x.exe', 'Clic_doux.ogg'));
  assert.deepEqual(rows.map(r => [r.name, Object.keys(r.roles).join()]), [['menu', 'image,roblox'], ['pop', 'sound'], ['pop 2', 'image'], ['menu 2', 'image'], ['pop 3', 'shape'], ['van', 'shape'], ['Clic doux', 'sound']]);
  assert.deepEqual(refused, ['noext', 'x.exe']);
});
test('the first type is the best guess', () => {
  assert.equal(typesFor(['image'], 'sky')[0], 'Image'); assert.equal(typesFor(['image'], 'bouton rouge')[0], 'UI'); assert.equal(typesFor(['image'], 'Miniature 3')[0], 'Thumbnail');
  assert.equal(typesFor(['image', 'roblox'], 'x')[0], 'UI'); assert.equal(typesFor(['code'], 'menu')[0], 'Script'); assert.equal(typesFor(['sound'])[0], 'Sound'); assert.equal(typesFor(['blend'], 'Map toits')[0], 'Map');
});
test('long sounds are music', () => {
  const s = (name, seconds) => groupOf({ name, type: 'Sound', versions: [{ v: 1, seconds }] });
  assert.equal(s('lobby', 94), 'Music'); assert.equal(s('pop', .2), 'Sound effects'); assert.equal(s('Musique du menu'), 'Music');
});
