// Sounds as waves and scripts as colored text, for the tiles and the big view.
const kept = new Map(); // a saved version never changes, so each file is read once
let queue = Promise.resolve(); // one sound at a time: a long song takes a lot of memory while it is read
const read = async url => { const r = await fetch(url); if (!r.ok) throw new Error('missing'); return r; };
const keep = (url, make) => { if (!kept.has(url)) { const p = make(); kept.set(url, p); p.catch(() => kept.delete(url)); } return kept.get(url); };

export const codeText = url => keep(url, async () => (await read(url)).text());

const BARS = 240;
export const waveOf = url => keep(url, () => {
  const job = queue.then(async () => {
    const sound = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await (await read(url)).arrayBuffer());
    const data = sound.getChannelData(0), bars = Array.from({ length: BARS }, (_, i) => { let top = 0; const to = Math.max((i + 1) * data.length / BARS, i * data.length / BARS + 1); for (let k = Math.floor(i * data.length / BARS); k < to; k++) top = Math.max(top, Math.abs(data[k] || 0)); return top; });
    const high = Math.max(...bars) || 1;
    return { seconds: sound.duration, bars: bars.map(b => b / high) };
  });
  queue = job.catch(() => {});
  return job;
});

export function drawWave(canvas, bars, done = 1) {
  const g = canvas.getContext('2d'), w = canvas.width / bars.length, mid = canvas.height / 2;
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = getComputedStyle(canvas).getPropertyValue('--aura');
  bars.forEach((b, i) => { const h = Math.max(3, b * canvas.height * .8); g.globalAlpha = i / bars.length < done ? 1 : .3; g.fillRect(i * w, mid - h / 2, Math.max(1, w * .6), h); });
  g.globalAlpha = 1;
}
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const TOKEN = /(--\[\[[\s\S]*?\]\]|--.*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\[\[[\s\S]*?\]\])|\b(and|break|continue|do|else|elseif|end|false|for|function|if|in|local|nil|not|or|repeat|return|then|true|until|while|self|export|type)\b|\b(\d[\w.]*)\b/g;
// Returns nodes, never HTML, so a script cannot put anything of its own on the page.
export function colored(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    out.push(text.slice(at, m.index));
    out.push(Object.assign(document.createElement('span'), { className: ['c-note', 'c-text', 'c-word', 'c-number'][m.slice(1).findIndex(Boolean)], textContent: m[0] }));
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}
