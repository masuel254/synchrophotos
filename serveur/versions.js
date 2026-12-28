// La même photo peut arriver deux fois avec un contenu différent : l'original de l'iPhone et la copie compressée ou convertie par Google.
// On garde les deux fichiers, mais une seule s'affiche : la meilleure. L'autre porte « vd » (version de) : l'identifiant de la photo affichée.
// Il faut tout à la fois : même nom, même seconde de prise de vue, mêmes proportions ET même image. Au moindre doute, les deux s'affichent.
'use strict';
const fs = require('fs'), path = require('path'), meta = require('./meta'), { lancer, reduire } = require('./image'), { CHAMPS } = require('./lieux');
const C = 96;

// l'image réduite à 96 x 96 points de couleur, droite et en couleurs ordinaires
async function empreinte(f, k, tmp) {
  let src = f; const t = tmp + '.ppm';
  try {
    if (k === 'p') { if (!await reduire(f, t, 1600, C + 'x' + C + '!')) return null; src = t; }
    const b = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '1', '-i', src, '-frames:v', '1', '-vf', `scale=${C}:${C}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
    return b && b.length === C * C * 3 ? b : null;
  } finally { fs.rmSync(t, { force: true }); }
}
// écart moyen, et écart du carré le plus différent (une retouche locale se voit là)
function ecart(a, b) {
  const N = 12, g = C / N, z = new Float64Array(N * N); let s = 0;
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) { const p = (y * C + x) * 3, d = Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]); s += d; z[Math.floor(y / g) * N + Math.floor(x / g)] += d; }
  return { moyen: s / (C * C * 3), pire: Math.max(...z) / (g * g * 3) };
}
const pareilles = (a, b) => { if (!a || !b) return false; const e = ecart(a, b); return e.moyen < 2.5 && e.pire < 4; };

class Versions {
  constructor(mag) { this.mag = mag; this.de = new Map(); for (const i of mag.items.values()) if (i.vd && !i.z) this.noter(i); }
  noter(i) { const l = this.de.get(i.vd); if (l) { if (!l.includes(i.id)) l.push(i.id); } else this.de.set(i.vd, [i.id]); }
  principale(i) { return (i && i.vd && this.mag.items.get(i.vd)) || i; }
  autres(i) { return (this.de.get(i.id) || []).map((id) => this.mag.items.get(id)).filter((x) => x && !x.z && x.vd === i.id); }
  // cherche la photo déjà affichée dont « n » est une autre version
  async chercher(n, cles) {
    if (n.dn || n.lv) return null; const vus = new Set(); let dn, en; const f = this.mag.chemin(n);
    for (const c of cles) for (const id of this.mag.noms.get(c) || []) {
      if (id === n.id || vus.has(id)) continue; vus.add(id); const i = this.mag.items.get(id);
      if (!i || i.z || i.x || i.vd || i.dn || i.lv || i.sv || i.k !== n.k || i.t !== n.t || (n.k === 'v' && !(Math.abs((n.d || 0) - (i.d || -9)) < 0.3))) continue;
      const g = this.mag.chemin(i); if (dn === undefined) dn = await meta.dimensions(f); const di = await meta.dimensions(g); if (!dn || !di) continue;
      const r = (d) => Math.max(...d) / Math.min(...d); if (Math.abs(r(dn) - r(di)) > 0.02) continue;
      const tmp = path.join(this.mag.tmp, 'emp-' + n.id); if (en === undefined) en = await empreinte(f, n.k, tmp); if (!pareilles(en, await empreinte(g, i.k, tmp))) continue;
      return { i, mieux: Versions.mieux(n, dn, i, di) };
    }
    return null;
  }
  // photo sans date sûre : la même image, du même nom, dont on connaît déjà la date
  async jumelle(n) {
    const f = this.mag.chemin(n), r = (d) => Math.max(...d) / Math.min(...d), tmp = path.join(this.mag.tmp, 'jum-' + n.id); let dn, en, mieux = null;
    for (const id of this.mag.noms.get(this.mag.constructor.cle(n.n)) || []) {
      const i = this.mag.items.get(id); if (!i || i.id === n.id || i.z || i.x || i.lv || i.k !== n.k || i.t === meta.SANS_DATE || (n.dn && i.dn && i.q === 'depot') || (mieux && i.dn)) continue;
      if (n.k === 'v' && !(Math.abs((n.d || 0) - (i.d || -9)) < 0.3)) continue;
      const g = this.mag.chemin(i); if (dn === undefined) dn = await meta.dimensions(f); const di = await meta.dimensions(g); if (!dn || !di || Math.abs(r(dn) - r(di)) > 0.02) continue;
      if (en === undefined) en = await empreinte(f, n.k, tmp); if (!pareilles(en, await empreinte(g, i.k, tmp))) continue;
      mieux = i; if (!i.dn) break;
    }
    return mieux;
  }
  static mieux(a, da, b, db) { // a est-elle meilleure que b ? la définition d'abord, puis le format d'origine de l'iPhone, puis le poids
    const pa = da[0] * da[1], pb = db[0] * db[1]; if (Math.abs(pa - pb) > 0.02 * Math.max(pa, pb)) return pa > pb;
    const h = (i) => /\.(heic|heif|dng)$/i.test(i.n); if (h(a) !== h(b)) return h(a); return a.s > b.s;
  }
  // réunit deux versions ; rend les fiches à écrire. Rien n'est effacé.
  reunir(garde, cache) {
    const ch = new Set([garde, cache]); this.autres(cache).forEach((x) => { x.vd = garde.id; this.noter(x); ch.add(x); }); this.de.delete(cache.id); delete garde.vd; cache.vd = garde.id; this.noter(cache); this.completer(garde, cache);
    for (const a of this.mag.albums.values()) if (!a.z && a.ids.includes(cache.id)) { a.ids = [...new Set(a.ids.map((x) => (x === cache.id ? garde.id : x)))]; if (a.couv === cache.id) a.couv = garde.id; ch.add(a); }
    return [...ch];
  }
  completer(g, c) { let ch = false; if ((g.la === undefined || (g.le && !c.le)) && c.la !== undefined) { CHAMPS.forEach((k) => { if (c[k] !== undefined) g[k] = c[k]; else delete g[k]; }); ch = true; } if (!g.ds && c.ds) { g.ds = c.ds; ch = true; } if (c.f && !g.f) { g.f = 1; ch = true; } return ch; }
  separer(i) { const l = this.autres(i); l.forEach((x) => { delete x.vd; x.sv = 1; }); this.de.delete(i.id); if (l.length) i.sv = 1; return l; }
}
module.exports = { Versions, empreinte, ecart, pareilles };
