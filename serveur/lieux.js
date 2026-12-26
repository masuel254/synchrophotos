// Nom de la commune la plus proche d'une position, sans aucun service extérieur (données GeoNames, CC BY 4.0).
'use strict';
const fs = require('fs'), path = require('path');
let G = null;
function charger() {
  G = new Map();
  fs.readFileSync(path.join(__dirname, 'lieux.tsv'), 'utf8').split('\n').forEach((l) => {
    const p = l.split('\t'); if (p.length < 5) return;
    const k = Math.floor(+p[1]) + ',' + Math.floor(+p[2]);
    const o = G.get(k); if (o) o.push(l); else G.set(k, [l]);
  });
}
function chercher(la, lo) {
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  if (!G) charger();
  let best = null, bd = 40; const c = Math.cos(la * Math.PI / 180) || 0.01;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    let x = Math.floor(lo) + j; if (x < -180) x += 360; if (x > 179) x -= 360;
    (G.get((Math.floor(la) + i) + ',' + x) || []).forEach((l) => {
      const p = l.split('\t'); let dl = Math.abs(+p[2] - lo); if (dl > 180) dl = 360 - dl;
      const km = Math.hypot((+p[1] - la) * 111.2, dl * 111.2 * c), score = km - Math.min(6, Math.sqrt(+p[4]) / 100); // une grande ville s'étend plus loin que son centre
      if (score < bd) { bd = score; best = p; }
    });
  }
  return best ? { v: best[0], c: best[3] } : null;
}
const plat = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^st /, 'saint ').replace(/^ste /, 'sainte ');
const km = (a, b, c, d) => Math.hypot((a - c) * 111.2, (b - d) * 111.2 * Math.cos(a * Math.PI / 180));
// Une ville d'après le début de son nom : le nom exact d'abord, puis la France, puis les plus grandes. « pres » : une ville plus connue, pour distinguer deux communes du même nom.
function villes(texte, max = 12) {
  const q = plat(texte); if (q.length < 2) return []; if (!G) charger(); const l = [];
  for (const c of G.values()) for (const x of c) {
    const p = x.split('\t'), n = plat(p[0]); if (!n.startsWith(q) && !n.includes(' ' + q)) continue;
    l.push({ v: p[0], c: p[3], la: +p[1], lo: +p[2], p: +p[4], s: (n === q ? 4 : n.startsWith(q) ? 1 : 0) + (p[3] === 'FR' ? 2 : 0) });
  }
  return l.sort((a, b) => b.s - a.s || b.p - a.p).slice(0, max).map(({ s, ...v }) => {
    let pres = '', d0 = 40; if (v.p < 50000) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of G.get((Math.floor(v.la) + i) + ',' + (Math.floor(v.lo) + j)) || []) { const p = x.split('\t'); if (+p[4] < 20000 || p[0] === v.v) continue; const d = km(v.la, v.lo, +p[1], +p[2]); if (d < d0) { d0 = d; pres = p[0]; } }
    return Object.assign(v, pres ? { pres } : {});
  });
}
// le nom choisi dans la liste, s'il s'agit bien d'une commune à cet endroit
function nommee(nom, la, lo) { const n = plat(nom); if (!n) return null; if (!G) charger(); for (const x of G.get(Math.floor(la) + ',' + Math.floor(lo)) || []) { const p = x.split('\t'); if (plat(p[0]) === n && km(la, lo, +p[1], +p[2]) < 3) return { v: p[0], c: p[3] }; } return null; }
module.exports = { chercher, villes, nommee };
