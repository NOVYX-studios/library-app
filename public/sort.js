// Puts every asset in a group by itself. Used by the app, the notes and Claude.
// Order matters: the first group with a matching word wins. Words are French and English, without accents;
// a word also matches its plural.
const RULES = {
  Characters: 'character personnage voleur policier garde guard thief npc pnj main hand avatar boss',
  Eggs: 'oeuf egg incubateur incubator',
  Pets: 'pet pigeon chien dog raton hibou souris hamster lapin renard dragon drone clone animal',
  Vehicles: 'van voiture car police camion truck moto bike avion plane bateau boat helicoptere vehicle train velo',
  Clothing: 'atour tenue outfit clothing hat chapeau casquette couronne crown aureole lunettes cape basket shoe moustache masque mask sac sacoche valise backpack cintre accessory accessories',
  'Pictures and signs': 'tableau painting portrait paysage affiche poster enseigne sign panneau neon embleme logo',
  'Chests and safes': 'coffre chest safe coffret mallette',
  Treasures: 'tresor treasure tas diamant diamond bague ring collier lingot gold vase statuette buste calice fossile sceptre',
  'Doors and security': 'porte door portail gate laser alarme alarm bouton button protection camera cage projecteur boitier',
  'Walls and floors': 'mur wall sol floor plafond ceiling pilier pillar pilastre colonne poutre arche montant fenetre window',
  Buildings: 'building immeuble maison house banque bank etage rez toit roof tower tour kiosque verriere antenne climatiseur conduit',
  Street: 'street rue lampadaire banc bench poubelle borne barriere plaque jardiniere trottoir flaque cordon road route',
  Seasonal: 'season noel christmas halloween citrouille pumpkin sapin cadeau gift neige snow fantome chaudron',
  Nature: 'arbre tree plante plant haie fleur flower rocher rock palmier fontaine herbe grass',
  'Furniture and decor': 'furniture meuble bureau desk table chaise chair canape sofa lit bed lampe lamp etagere shelf bibliotheque armoire tapis rug vitrine miroir mirror socle frigo tele piano jukebox trone vestiaire',
  Weapons: 'arme weapon epee sword pistolet gun matraque taser flechette arc bow couteau knife bouclier shield',
  Gadgets: 'gadget outil tool telecommande grappin fumigene talkie montre watch badge gomme caisse gobelet cafe',
};
// Groups whose names came with the old models: the closest group here.
const OLD = { Paintings: 'Pictures and signs', 'Eggs and pet stands': 'Eggs', Pigeon: 'Pets', 'Lobby and van extras': 'Vehicles', Outfits: 'Clothing', 'Hats and accessories': 'Clothing',
  'Loot and safes': 'Chests and safes', Chests: 'Chests and safes', 'Small treasures': 'Treasures', 'Big treasures': 'Treasures', 'Doors, buttons and lasers': 'Doors and security', 'Display cases and protections': 'Doors and security',
  'Walls, ceilings and floors': 'Walls and floors', 'City and bank buildings': 'Buildings', 'Ground and street details': 'Street', 'Season decorations': 'Seasonal', 'Hideout furniture': 'Furniture and decor', 'Hideout upgrades': 'Furniture and decor',
  'Loft hideout': 'Furniture and decor', 'Ruined hideout': 'Furniture and decor', 'Manor, garden and lab furniture': 'Furniture and decor', 'Museum room': 'Furniture and decor', 'Collection room': 'Furniture and decor', 'Gadgets and guard gear': 'Gadgets', Vans: 'Vehicles' };
const BY_TYPE = { Thumbnail: 'Thumbnails', Cutscene: 'Cutscenes', Map: 'Maps', Effect: 'Effects', Image: 'Images', UI: 'UI', Sound: 'Sound effects', Script: 'Scripts', Animation: 'Animations' };
const OTHER = 'Not sorted';
const MUSIC = 'Music', SONG = 20; // seconds: longer sounds count as music
export const GROUPS = [...Object.keys(RULES), ...Object.values(BY_TYPE).flatMap(g => g === BY_TYPE.Sound ? [MUSIC, g] : [g]), OTHER];

const words = text => (text || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe').split(/[^a-z0-9]+/).filter(Boolean);
const rules = Object.entries(RULES).map(([group, list]) => [group, new Set(list.split(' '))]);
const match = text => { const found = words(text); return rules.find(([, set]) => found.some(w => set.has(w) || set.has(w.replace(/[sx]$/, ''))))?.[0]; };

// Folders you added or deleted. Type folders, Music and Not sorted cannot be deleted.
export const LOCKED = [...Object.values(BY_TYPE), MUSIC, OTHER];
export function groupsWith({ added = [], removed = [] } = {}) {
  return [...GROUPS.filter(g => g !== OTHER && !removed.includes(g)), ...added, OTHER];
}
export function groupOf(asset, own) {
  const groups = groupsWith(own);
  if (groups.includes(asset.group)) return asset.group;
  const found = sorted(asset);
  return groups.includes(found) ? found : OTHER;
}

// Your own choice first, then the type, the name, and last what the notes say about it.
function sorted(asset) {
  if (asset.type === 'Sound' && (asset.versions.at(-1).seconds >= SONG || words(asset.name).some(w => ['music', 'musique', 'song', 'theme', 'soundtrack'].includes(w)))) return MUSIC;
  if (BY_TYPE[asset.type]) return BY_TYPE[asset.type];
  const notes = asset.versions.map(v => v.notes || ''), old = notes.map(n => /^Group: (.+)$/m.exec(n)?.[1]).findLast(Boolean);
  const byName = match(asset.name);
  // Rooms were groups by place, not by kind, so there the name knows better.
  const place = /hideout|room|city|manor|extras|protections|supplies|heist/i.test(old || '');
  return (place && byName) || OLD[old] || (GROUPS.includes(old) && old) || byName || match(notes.join(' ')) || OTHER;
}
