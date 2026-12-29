import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HERE = import.meta.dirname;
export const DATA = path.join(process.env.APPDATA || os.homedir(), 'Library');

// Your own choices in the app win; config.json next to the app is the starting point.
export function readConfig(data = DATA) {
  const all = { library: path.join(os.homedir(), 'Documents', 'Library assets'), notes: '' };
  for (const dir of [HERE, data]) {
    try { Object.assign(all, JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'))); }
    catch (e) { if (e.code !== 'ENOENT') console.error(`${dir}: ${e.message}`); }
  }
  return all;
}

// The only links the Claude button may keep and open.
export function claudeLink(text) {
  try { const u = new URL(String(text).trim()); return u.protocol === 'https:' && u.hostname === 'claude.ai' ? u.href : ''; }
  catch { return ''; }
}

export function writeConfig(change, data = DATA) {
  let own = {};
  try { own = JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')); } catch { /* none yet */ }
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...own, ...change }));
}
