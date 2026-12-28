// The color of each folder, and the Layout choices.
import { icon } from './icons.js';

const COLORS = { Characters: '#ff8f6b', Eggs: '#f7c9e0', Pets: '#7ddf9a', Vehicles: '#ffb648', Clothing: '#c39bff', 'Pictures and signs': '#ff8fd0', 'Chests and safes': '#e0a264', Treasures: '#ffd84d', 'Doors and security': '#ff6b7d', 'Walls and floors': '#a9b4c9',
  Buildings: '#7fa8ff', Street: '#ffe08a', Seasonal: '#8fe8ff', Nature: '#5fcf6e', 'Furniture and decor': '#5fe0c8', Weapons: '#ff7a45', Gadgets: '#8ccbf5', Thumbnails: '#ff8fd0', Cutscenes: '#ff7a45', Maps: '#5fe0a2', Effects: '#c65bff', Images: '#f4d35e', UI: '#8f9bff', Music: '#ff4668', 'Sound effects': '#ff7d95', Scripts: '#45dcea' };
export const COLOR = group => COLORS[group] || '#a2a5b5';

const CHOICES = { menu: ['Menu', [['side', 'On the side'], ['top', 'On top']]], all: ['All assets as', [['folders', 'Folders'], ['rows', 'Rows']]], size: ['Size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]] };
const PICTURE = { side: 'side', top: 'top', folders: 'folder', rows: 'rows' };

// Returns the choices, which change in place. The app remembers them in its settings.
export async function setupLayout(changed) {
  const look = { menu: 'side', all: 'folders', size: 'm' }, saved = await window.desktop?.layout().catch(() => null) || {};
  for (const [key, [, options]] of Object.entries(CHOICES)) if (options.some(([v]) => v === saved[key])) look[key] = saved[key];
  const lib = document.getElementById('lib'), box = document.getElementById('layouts');
  const draw = () => {
    lib.dataset.menu = look.menu; lib.dataset.size = look.size;
    box.replaceChildren(...Object.entries(CHOICES).map(([key, [title, options]]) => {
      const set = document.createElement('fieldset'), name = document.createElement('legend'); name.textContent = title;
      set.append(name, ...options.map(([value, text]) => {
        const b = document.createElement('button'); b.innerHTML = PICTURE[value] ? icon(PICTURE[value], text) : `<span>${text}</span>`;
        b.setAttribute('aria-pressed', look[key] === value);
        b.onclick = () => { look[key] = value; draw(); box.querySelector(`[data-v="${value}"]`).focus(); window.desktop?.layout(look); changed(); };
        b.dataset.v = value; return b;
      }));
      return set;
    }));
  };
  draw(); return look;
}
