// What can be saved, shared by the app's window and store.js.
export const TYPES = ['Model', 'Animation', 'Thumbnail', 'Cutscene', 'Map', 'Effect', 'Image', 'UI', 'Sound', 'Script'];
export const ROLE = { png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image', mp4: 'video', webm: 'video', mp3: 'sound', ogg: 'sound', wav: 'sound', flac: 'sound',
  glb: 'model', blend: 'blend', rbxm: 'roblox', rbxmx: 'roblox', lua: 'code', luau: 'code', py: 'code', txt: 'code' };
const SOLID = { glb: 'shape', fbx: 'shape', obj: 'shape', stl: 'shape', blend: 'blend' }; // these go through Blender, which makes the 3D view, the picture and the animations
export const UPLOADS = Object.keys({ ...ROLE, ...SOLID });
export const slug = text => text.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
export const roleOf = name => { const at = name.lastIndexOf('.'); return at < 0 ? undefined : ROLE[name.slice(at + 1).toLowerCase()]; };
export const nameOf = file => file.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim();

// The types that fit the files of one asset. The first is the best guess.
const FITS = { blend: ['Model', 'Map', 'Effect', 'Cutscene'], shape: ['Model', 'Map', 'Effect'], sound: ['Sound'], video: ['Cutscene', 'Effect'], roblox: ['UI', 'Effect', 'Script', 'Map'], code: ['Script', 'UI', 'Effect'], image: ['Image', 'UI', 'Thumbnail', 'Effect'] };
export function typesFor(roles, name = '') {
  const fits = FITS[Object.keys(FITS).find(r => roles.includes(r))], words = slug(name).split('-');
  const guess = words.includes('map') ? 'Map' : roles.length > 1 && fits.includes('UI') ? 'UI' : !roles.includes('image') ? '' : words.some(w => /^(thumbnail|miniature)s?$/.test(w)) ? 'Thumbnail' : words.some(w => /^(ui|hud|menu|button|bouton|icon|icone|cadre|frame)s?$/.test(w)) ? 'UI' : '';
  return fits.includes(guess) ? [guess, ...fits.filter(t => t !== guess)] : fits;
}

// One row per future asset. Files with the same name belong together, like menu.png and menu.rbxm; sounds and 3D files stay alone.
export function groupFiles(files, rows = []) {
  const refused = [], alone = role => ['sound', 'shape', 'blend'].includes(role);
  for (const file of files) {
    const role = SOLID[file.name.split('.').at(-1).toLowerCase()] || roleOf(file.name), name = nameOf(file.name);
    if (!role) { refused.push(file.name); continue; }
    const mate = !alone(role) && rows.find(r => r.base === name && !Object.keys(r.roles).some(alone) && !r.roles[role]);
    if (mate) mate.roles[role] = file;
    else {
      let own = name, n = 1;
      while (rows.some(r => slug(r.name) === slug(own))) own = `${name} ${++n}`;
      rows.push({ base: name, name: own, roles: { [role]: file } });
    }
  }
  return { rows, refused };
}
