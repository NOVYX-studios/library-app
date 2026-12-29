import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { syncNotes } from '../notes.js';
import { listAssets } from '../server.js';
import { saveFiles, slug } from '../store.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lib été ')), library = path.join(root, 'library'), vault = path.join(root, 'vault', 'Assets');
await fs.mkdir(library);
const file = async (name, text) => { await fs.writeFile(path.join(root, name), text); return path.join(root, name); };
const png = await file('fuite.PNG', 'image one'), png2 = await file('titre.png', 'image two'), blend = await file('fuite.blend', 'blend');
const read = (...p) => fs.readFile(path.join(library, ...p), 'utf8');
test.after(() => fs.rm(root, { recursive: true }));

test('saving again adds a version and never changes the old one', async () => {
  const one = await saveFiles(library, { name: 'La Fuite à deux', type: 'Thumbnail', game: '30 Seconds', files: [png, blend], notes: 'x' });
  assert.deepEqual([one.id, one.v], ['la-fuite-a-deux', 1]);
  assert.equal((await saveFiles(library, { name: 'La Fuite à deux', type: 'Thumbnail', game: '30 Seconds', files: [png2] })).v, 2);
  assert.equal(await read(one.id, 'v1', 'image.png'), 'image one');
  assert.equal(await read(one.id, 'v2', 'image.png'), 'image two');
  assert.equal((await saveFiles(library, { name: 'La Fuite à deux', type: 'Thumbnail', game: 'Autre', files: [png] })).id, 'la-fuite-a-deux-autre');
});
test('a refused save changes nothing', async () => {
  const before = await fs.readdir(library, { recursive: true }), ok = { name: 'Neuf', type: 'Thumbnail', files: [png] };
  for (const bad of [{ name: ' ' }, { type: 'Nope' }, { step: 'Nope' }, { files: [] }, { files: [png, png2] }, { files: [path.join(root, 'absent.png')] }, { files: [path.join(root, 'x.exe')] }, { name: 'La Fuite à deux', game: '30 Seconds', type: 'Model' }])
    await assert.rejects(saveFiles(library, { ...ok, ...bad }), JSON.stringify(bad));
  await fs.mkdir(path.join(library, 'abime')); await fs.writeFile(path.join(library, 'abime', 'asset.json'), '{ broken');
  await assert.rejects(saveFiles(library, { ...ok, name: 'Abimé' }));
  await fs.rm(path.join(library, 'abime'), { recursive: true });
  assert.deepEqual(await fs.readdir(library, { recursive: true }), before);
});
test('notes: yours are kept, other notes are left alone', async () => {
  await fs.mkdir(vault, { recursive: true });
  const mine = path.join(vault, 'La Fuite à deux.md'); await fs.writeFile(mine, 'a note that was already here');
  const sync = async () => { const { assets } = await listAssets(library); await syncNotes(vault, library, assets); return assets.find(a => a.id === 'la-fuite-a-deux'); };
  let a = await sync();
  assert.equal(await fs.readFile(mine, 'utf8'), 'a note that was already here');
  assert.equal(path.basename(a.note), 'La Fuite à deux (30-seconds).md');
  assert.deepEqual(a.tags, ['asset', 'miniature', '30-seconds']);
  const moved = path.join(vault, 'Renommée.md'); await fs.rename(a.note, moved);
  await fs.writeFile(moved, (await fs.readFile(moved, 'utf8')).replace('  - asset', '  - asset\n  - préférée') + 'Refaire le ciel.\n');
  await saveFiles(library, { name: 'La Fuite à deux', type: 'Thumbnail', game: '30 Seconds', files: [png], notes: 'a | b' });
  a = await sync();
  assert.equal(a.note, moved); assert.equal(a.own, 'Refaire le ciel.'); assert.ok(a.tags.includes('préférée'));
  const text = await fs.readFile(moved, 'utf8');
  assert.match(text, /Version 3 du/); assert.match(text, /a \\\| b/); assert.match(text, /Refaire le ciel\./);
  const { mtimeMs } = await fs.stat(moved); await sync(); assert.equal((await fs.stat(moved)).mtimeMs, mtimeMs, 'nothing new, nothing written');
  assert.equal((await fs.readdir(vault)).filter(f => f.endsWith('.md')).length, 4);
  const index = path.join(vault, 'Assets.md');
  assert.match(await fs.readFile(index, 'utf8'), /\[\[Assets\/Renommée\|La Fuite à deux\]\]/);
  await fs.appendFile(index, 'à moi'); await fs.writeFile(moved, (await fs.readFile(moved, 'utf8')).replace('categorie: "[[Assets]]"\n', ''));
  await sync(); assert.match(await fs.readFile(index, 'utf8'), /à moi$/); assert.equal((await fs.readFile(moved, 'utf8')).match(/^categorie: "\[\[Assets\]\]"$/gm).length, 1);
});
test('Claude can search, open and save', async () => {
  const data = path.join(root, 'data'); await fs.mkdir(data); await fs.writeFile(path.join(data, 'config.json'), JSON.stringify({ library, notes: vault }));
  const claude = new Client({ name: 'test', version: '1' });
  await claude.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(import.meta.dirname, '..', 'mcp.js')], env: { ...process.env, LIBRARY_DATA: data } }));
  const call = async (name, args) => { const r = await claude.callTool({ name, arguments: args }); return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
  try {
    assert.match(claude.getInstructions(), /call search/);
    assert.deepEqual((await call('search', { query: 'PREFEREE ciel' })).assets.map(a => a.id), ['la-fuite-a-deux']);
    assert.equal((await call('search', { query: 'dragon' })).found, 0);
    const o = await call('open', { id: 'la-fuite-a-deux', version: 1 });
    assert.equal(await fs.readFile(o.files.image, 'utf8'), 'image one'); assert.match(o.to_blender, /bring\(.*, 1\)/);
    assert.match((await call('open', { id: '../..' })).error, /No asset/);
    assert.match((await call('save', { name: 'X', type: 'Script', game: '', files: ['x.lua'] })).error, /absolute/);
    assert.equal((await call('save', { name: 'Porte', type: 'Script', game: '30 Seconds', code: 'print(1)' })).saved.v, 1);
    assert.equal((await call('open', { id: 'porte' })).code, 'print(1)');
  } finally { await claude.close(); }
});
test('names give the same folder as in Blender', () => assert.deepEqual(['Van d\'été', '日本', ' --A  b!'].map(slug), ['van-d-ete', 'asset', 'a-b']));

test('only claude.ai links are kept for the Claude button', async () => {
  const { claudeLink } = await import('../config.js');
  assert.equal(claudeLink(' https://claude.ai/chat/abc '), 'https://claude.ai/chat/abc');
  for (const bad of ['http://claude.ai/chat/a', 'https://claude.ai.evil.com/', 'file:///c:/x', 'hello', ''])
    assert.equal(claudeLink(bad), '');
});

test('folders can be created and deleted without touching assets', async () => {
  const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path');
  const { editFolder, readFolders } = await import('../store.js'), { groupOf, groupsWith } = await import('../public/sort.js');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lib-'));
  await editFolder(dir, 'Bosses', true);
  await editFolder(dir, 'Pets', false);
  let own = await readFolders(dir);
  assert.ok(groupsWith(own).includes('Bosses') && !groupsWith(own).includes('Pets'));
  assert.equal(groupOf({ name: 'Dog', type: 'Model', versions: [{}] }, own), 'Not sorted');
  for (const [name, add] of [['bosses', true], ['<b>', true], ['Maps', false], ['Not sorted', false]]) await assert.rejects(editFolder(dir, name, add));
  await editFolder(dir, 'pets', true); await editFolder(dir, 'Bosses', false);
  own = await readFolders(dir);
  assert.deepEqual(own, { added: [], removed: [] });
  await fs.rm(dir, { recursive: true });
});
