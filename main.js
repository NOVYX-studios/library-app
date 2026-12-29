import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { claudeLink, readConfig, writeConfig } from './config.js';
import { createServer } from './server.js';
import { editFolder, saveFiles, setGroup } from './store.js';
import { runBlender } from './studio.js';

const HERE = import.meta.dirname, icon = path.join(HERE, 'public', 'icon.ico'), APP_ID = 'library.app';
let win;

async function start() {
  const data = app.getPath('userData'), config = readConfig(data);
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);
  const server = createServer(() => config.library, () => config.notes);
  await new Promise((ok, no) => server.on('error', no).listen(0, '127.0.0.1', ok));
  const home = `http://127.0.0.1:${server.address().port}`;

  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 640, minHeight: 520, show: false, title: 'Library',
    backgroundColor: '#030305', icon,
    webPreferences: { preload: path.join(HERE, 'preload.cjs') },
  });
  // The taskbar takes its name and icon from here: electron.exe stays the official, unmodified file,
  // because Windows Smart App Control blocks a renamed or re-iconed copy.
  win.setAppDetails({ appId: APP_ID, appIconPath: icon, appIconIndex: 0, relaunchDisplayName: 'Library', relaunchCommand: `"${process.execPath}" "${HERE}"` });
  win.once('ready-to-show', () => win.show());
  // The window only ever shows the app itself.
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== home) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https|obsidian):/.test(url)) shell.openExternal(url); return { action: 'deny' }; });

  ipcMain.handle('choose', async (_, key) => {
    const title = { library: 'Choose your library folder', notes: 'Choose a folder of your Obsidian vault for the asset notes' }[key];
    if (!title) return false;
    const pick = await dialog.showOpenDialog(win, { title, defaultPath: config[key] || undefined, properties: ['openDirectory', 'createDirectory'] });
    if (pick.canceled) return false;
    config[key] = pick.filePaths[0];
    writeConfig({ [key]: config[key] }, data);
    return true;
  });
  ipcMain.handle('create', async () => { await fs.mkdir(config.library, { recursive: true }); }); // the first start: the folder does not exist yet
  ipcMain.handle('layout', (_, wanted) => {
    if (wanted) { config.layout = { menu: String(wanted.menu), all: String(wanted.all), size: String(wanted.size) }; writeConfig({ layout: config.layout }, data); }
    return config.layout;
  });
  ipcMain.handle('copy-claude', () => clipboard.writeText(`claude mcp add --scope user library -- node "${path.join(HERE, 'mcp.js')}"`));
  ipcMain.handle('chat', (_, link) => {
    if (link === undefined) return claudeLink(config.chat);
    if (link && !claudeLink(link)) return null;
    config.chat = claudeLink(link);
    writeConfig({ chat: config.chat }, data);
    return config.chat;
  });
  ipcMain.handle('folder', (_, name, add) => editFolder(config.library, String(name), !!add));
  ipcMain.handle('group', (_, id, group) => setGroup(config.library, String(id), String(group)));
  ipcMain.handle('add', (_, { name, type, game, notes, files, code, seconds, solid }) => solid
    ? runBlender({ do: 'file', library: config.library, file: files[0], name, type, game, notes }, 15)
    : saveFiles(config.library, { name, type, game, notes, files, code, seconds }));
  await win.loadURL(home);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch(e => { dialog.showErrorBox('Library could not start', e.message); app.quit(); });
}
