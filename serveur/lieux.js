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
module.exports = { chercher };
