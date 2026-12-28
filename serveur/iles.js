// Sur quelle île se trouve une position, d'après le tracé des côtes. Sans aucun service extérieur.
// iles.bin : contours des îles de 1 à 30 000 km² et, tout près d'elles, la côte du continent (données GSHHG, Wessel et Smith, licence LGPL, simplifiées à 150 m).
// Chaque tracé : aire en km² (0 : continent), premier point et écarts, en dix-millièmes de degré. iles.tsv : le nom français des îles connues ; les autres noms viennent de noms.js.
'use strict';
const fs = require('fs'), path = require('path');
const LARGE = 2.5; // une photo en bateau ou sur la plage : jusqu'à 2,5 km du rivage, si aucune autre côte n'est plus proche
let D = null;
function charger() {
  const b = fs.readFileSync(path.join(__dirname, 'iles.bin')), l = [], G = new Map(); D = { b, l, G, noms: new Map() };
  for (let p = 0; p < b.length;) {
    const o = { a: b.readFloatLE(p), x: b.readInt32LE(p + 4), y: b.readInt32LE(p + 8), n: b.readUInt32LE(p + 12), p: p + 16 }; let x = o.x, y = o.y; o.x0 = o.x1 = x; o.y0 = o.y1 = y;
    for (let k = 1, q = o.p; k < o.n; k++, q += 4) { x += b.readInt16LE(q); y += b.readInt16LE(q + 2); if (x < o.x0) o.x0 = x; else if (x > o.x1) o.x1 = x; if (y < o.y0) o.y0 = y; else if (y > o.y1) o.y1 = y; }
    p = o.p + (o.n - 1) * 4; const k = l.push(o) - 1; for (let i = Math.floor(o.x0 / 1e4); i <= Math.floor(o.x1 / 1e4); i++) for (let j = Math.floor(o.y0 / 1e4); j <= Math.floor(o.y1 / 1e4); j++) { const c = i + ',' + j; if (G.has(c)) G.get(c).push(k); else G.set(c, [k]); }
  }
  for (const s of fs.readFileSync(path.join(__dirname, 'iles.tsv'), 'utf8').split('\n')) { const [v, la, lo, c] = s.split('\t'); if (!c) continue; let k = dedans(+la, +lo); if (k < 0) k = voisins(+la, +lo, LARGE).filter((x) => x.d <= LARGE && D.l[x.k].a).sort((x, y) => x.d - y.d)[0]?.k ?? -1; if (k >= 0 && !D.noms.has(k)) D.noms.set(k, { v, c }); }
}
// distance au tracé en km, et si l'on est à l'intérieur
function mesurer(o, X, Y, cx) {
  const { b } = D; let x = o.x, y = o.y, m = Infinity, dans = false;
  for (let k = 1, q = o.p; k < o.n; k++, q += 4) {
    const u = x + b.readInt16LE(q), v = y + b.readInt16LE(q + 2); if ((y > Y) !== (v > Y) && X < (u - x) * (Y - y) / (v - y) + x) dans = !dans;
    const ex = (u - x) * cx, ey = v - y, px = (X - x) * cx, py = Y - y, t = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(px - t * ex, py - t * ey); if (d < m) m = d; x = u; y = v;
  }
  return { d: m * 0.01112, dans: dans && o.a > 0 };
}
function voisins(la, lo, marge) {
  const r = marge / 111.2 * 1e4, cx = Math.cos(la * Math.PI / 180) || 0.01, X = lo * 1e4, Y = la * 1e4, vus = new Set(), rx = r / cx;
  for (let i = Math.floor((X - rx) / 1e4); i <= Math.floor((X + rx) / 1e4); i++) for (let j = Math.floor((Y - r) / 1e4); j <= Math.floor((Y + r) / 1e4); j++) for (const k of D.G.get((i < -180 ? i + 360 : i > 179 ? i - 360 : i) + ',' + j) || []) { const o = D.l[k]; if (X >= o.x0 - rx && X <= o.x1 + rx && Y >= o.y0 - r && Y <= o.y1 + r) vus.add(k); }
  return [...vus].map((k) => ({ k, ...mesurer(D.l[k], X, Y, cx) }));
}
// le numéro de l'île qui contient ce point, ou -1
function dedans(la, lo) { if (!D) charger(); const l = voisins(la, lo, 0).filter((x) => x.dans); return l.length ? l.sort((a, b) => D.l[a.k].a - D.l[b.k].a)[0].k : -1; }
// l'île d'une photo : { k, a, v, c }, sans « v » si son nom n'est pas connu ; null sur le continent ou en pleine mer
function chercher(la, lo, noms) {
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null; if (!D) charger(); const k0 = dedans(la, lo); let k = k0;
  if (k < 0) { const l = voisins(la, lo, LARGE).filter((x) => x.d <= LARGE).sort((a, b) => a.d - b.d); if (!l.length || !D.l[l[0].k].a) return null; k = l[0].k; }
  return { k, a: D.l[k].a, ...(D.noms.get(k) || (noms && noms[k]) || {}) };
}
const connue = (k) => { if (!D) charger(); return D.noms.has(k); }, liste = () => { if (!D) charger(); return [...D.noms].map(([k, x]) => ({ k, ...x, a: D.l[k].a, la: (D.l[k].y0 + D.l[k].y1) / 2e4, lo: (D.l[k].x0 + D.l[k].x1) / 2e4 })); };
module.exports = { chercher, dedans, connue, liste };
