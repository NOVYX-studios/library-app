# Library

Made by **NOVYX studios**.

A free Windows app that keeps all your Roblox game assets in one gallery: models, animations, maps, sounds, images, UI, thumbnails, cutscenes and scripts.

![The gallery](docs/gallery.png)

- **See everything in 3D.** Turn models around, and watch animations play live.
- **Sorted for you.** Each asset goes into a folder, such as Pets, Vehicles or Music. You can move it.
- **Nothing gets lost.** Saving an asset again adds a version. It never replaces the old one.
- **Private.** Your assets stay in a folder on your PC. No account, no upload.

![One asset](docs/asset.png)

## Install

You need Windows and [Node.js](https://nodejs.org) 22 or newer (the big "LTS" button).

1. On this page, click **Code**, then **Download ZIP**, and unzip it.
2. Open the unzipped folder. Click the address bar at the top, type `cmd` and press Enter. A black window opens.
3. Type this and press Enter. It downloads what the app needs, once:

   ```
   npm install
   ```

4. Start the app:

   ```
   npm start
   ```

The first start takes longer, because it downloads the last part (over 100 MB). Then Library asks where to keep your assets. After that, only step 4 is needed.

## Add your assets

Click **Add assets**, or drop files on the window: 3D files (`.blend`, `.glb`, `.fbx`, `.obj`, `.stl`), pictures, sounds, videos, `.rbxm` files and scripts.

3D files need [Blender](https://www.blender.org) 5 or newer, installed in its usual place.

## Extras

You can skip all of these.

### Save from Blender with one button

In Blender: Edit > Preferences > Add-ons > Install from Disk, and pick `blender/library_addon.py`. In the add-on's settings, choose the same folder as in the app. Then press N in the 3D view and open the Library tab.

### Use it with Claude

With [Claude Code](https://claude.com/claude-code), Claude can search, open, save and sort your assets. Replace the path with yours:

```
claude mcp add --scope user library -- node "C:/path/to/library-app/mcp.js"
```

If Claude is also connected to Roblox Studio, it can carry models between Library and the place you have open. Nothing is uploaded to Roblox.

### Notes in Obsidian

In the app's settings (top right), choose a folder in your vault. Each asset gets its own note.

## If something goes wrong

- **"npm is not recognized"**: install Node.js, then open a new black window.
- **A 3D file cannot be added**: check that Blender 5 or newer is installed.
- **Your assets are gone**: open the settings and check that the folder is the right one. The app never deletes assets.

## For developers

`npm test` runs the tests. The Blender part: `blender -b --factory-startup --python test/addon_test.py`

## License

[MIT](LICENSE): free to use, change and share.

Library is an independent project by NOVYX studios. It is not affiliated with, or endorsed by, Roblox Corporation, the Blender Foundation, Anthropic or Obsidian.
