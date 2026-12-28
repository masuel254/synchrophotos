// Photos presque identiques : prises à moins d'une minute d'écart, même cadrage, mêmes personnes, même pose. Dans le doute, une photo n'est pas proposée.
// Rien n'est effacé ici : l'appli montre les groupes, leur propriétaire choisit. Deux étapes : un premier tri rapide sur 24 x 24 points, puis une comparaison sévère sur 256 points.
// Le travail se fait au calme, à partir des petites vignettes déjà prêtes : ffmpeg en lit une cinquantaine d'un coup et en rend une image de 24 x 24 points.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { SANS_DATE } = require('./meta');
const REGLE = 2, N = 24, T = N * N * 3, ECART = 60e3, LOT = 48, SEUIL = 0.88, DECALE = 3, dors = (n) => new Promise((r) => setTimeout(r, n));

// ressemblance de deux petites images, de -1 à 1, sans tenir compte de la lumière ; la meilleure parmi de petits décalages, car la main bouge entre deux photos
function ressemble(a, b, seuil = SEUIL) {
  let m = -1;
  for (let e = 0; e <= DECALE; e++) for (let dy = -e; dy <= e; dy++) for (let dx = -e; dx <= e; dx++) { // du centre vers les bords : souvent, le premier essai suffit
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== e) continue; const x0 = Math.max(0, dx), x1 = N + Math.min(0, dx), y0 = Math.max(0, dy), y1 = N + Math.min(0, dy), n = (x1 - x0) * (y1 - y0); let ab = 0, aa = 0, bb = 0;
    for (let c = 0; c < 3; c++) { let sa = 0, sb = 0, sab = 0, saa = 0, sbb = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = a[(y * N + x) * 3 + c], q = b[((y - dy) * N + x - dx) * 3 + c]; sa += p; sb += q; sab += p * q; saa += p * p; sbb += q * q; } ab += sab - sa * sb / n; aa += saa - sa * sa / n; bb += sbb - sb * sb / n; }
    if (aa / (3 * n) < 9 || bb / (3 * n) < 9) { if (!e) return -1; continue; } // image unie (nuit, doigt sur l'objectif) : on ne juge pas
    const r = ab / Math.sqrt(aa * bb); if (r > m) m = r; if (m >= seuil) return m;
  }
  return m;
}
// Comparaison sévère de deux images grises de même taille. D'abord le décalage d'ensemble : plus de 5 %, et ce n'est plus le même cadrage.
// Ensuite chaque petit carré de 16 points (un sur deux se chevauche) doit se retrouver dans l'autre image, à 4 points près : un seul carré différent, et ce ne sont pas les mêmes photos.
function compare(p, q, L, x0, x1, y0, y1, dx, dy) {
  let sa = 0, sb = 0, ab = 0, aa = 0, bb = 0; const n = (x1 - x0) * (y1 - y0); for (let y = y0; y < y1; y++) for (let x = x0, i = y * L + x0, j = (y + dy) * L + x0 + dx; x < x1; x++, i++, j++) { const u = p[i], v = q[j]; sa += u; sb += v; ab += u * v; aa += u * u; bb += v * v; }
  const va = aa / n - (sa / n) ** 2, vb = bb / n - (sb / n) ** 2; return { r: va > 0 && vb > 0 ? (ab / n - sa / n * sb / n) / Math.sqrt(va * vb) : 0, va, vb, ma: sa / n, mb: sb / n };
}
function pareilles(A, B) {
  if (!A || !B || A.w !== B.w || A.h !== B.h) return false; const { w: W, h: H } = A, a = A.g, b = B.g, C = 16, J = 4, G = Math.round(Math.max(W, H) * 0.05), w = W >> 2, h = H >> 2; if (w < 16 || h < 16) return false;
  const reduite = (s) => { const r = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) t += s[(y * 4 + j) * W + x * 4 + i]; r[y * w + x] = t / 16; } return r; };
  const p = reduite(a), q = reduite(b), g = Math.ceil(G / 4) + 1, bords = (L, T, dx, dy) => [Math.max(0, -dx), Math.min(L, L - dx), Math.max(0, -dy), Math.min(T, T - dy), dx, dy]; let m = { r: -2 };
  for (let dy = -g; dy <= g; dy++) for (let dx = -g; dx <= g; dx++) { const r = compare(p, q, w, ...bords(w, h, dx, dy)).r; if (r > m.r) m = { r, dx, dy }; }
  if (m.r < 0.9 || Math.max(Math.abs(m.dx), Math.abs(m.dy)) * 4 > G) return false; const X = m.dx * 4, Y = m.dy * 4, T = compare(a, b, W, ...bords(W, H, X, Y)), gain = Math.sqrt(T.va / Math.max(1, T.vb)); // la lumière peut changer un peu
  for (let y = 0; y + C <= H; y += C / 2) for (let x = 0; x + C <= W; x += C / 2) {
    if (x + X < J || y + Y < J || x + C + X + J > W || y + C + Y + J > H) continue; let bon = false;
    for (let d = 0; d <= J && !bon; d++) for (let j = -d; j <= d && !bon; j++) for (let i = -d; i <= d && !bon; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== d) continue; const k = compare(a, b, W, x, x + C, y, y + C, X + i, Y + j), l = k.ma - T.ma - gain * (k.mb - T.mb), ecart = Math.sqrt(Math.max(0, k.va + gain * gain * k.vb - 2 * gain * k.r * Math.sqrt(k.va * k.vb)) + l * l); bon = k.r >= 0.8 || ecart <= 8; }
    if (!bon) return false;
  }
  return true;
}
// l'image d'écran en gris, 256 points au plus grand côté
const grise = (f) => new Promise((ok) => {
  const c = spawn('nice', ['-n', '19', 'ffmpeg', '-nostdin', '-v', 'error', '-threads', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', f, '-frames:v', '1', '-vf', "scale='if(gte(iw,ih),256,-1)':'if(gte(iw,ih),-1,256)':flags=area,format=gray", '-c:v', 'pgm', '-f', 'image2pipe', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }), s = [], t = setTimeout(() => c.kill('SIGKILL'), 60e3);
  c.stdout.on('data', (b) => s.push(b)); c.on('error', () => { clearTimeout(t); ok(null); }); c.on('close', () => { clearTimeout(t); const b = Buffer.concat(s), m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(b.subarray(0, 40).toString('latin1')); ok(m && b.length >= m[0].length + m[1] * m[2] ? { w: +m[1], h: +m[2], g: b.subarray(m[0].length) } : null); });
});
// plusieurs JPEG à la suite dans un seul ffmpeg ; rend null si le compte n'y est pas
const lire = (l) => new Promise((ok) => {
  const c = spawn('nice', ['-n', '19', 'ffmpeg', '-nostdin', '-v', 'error', '-threads', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-', '-vf', `scale=${N}:${N}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['pipe', 'pipe', 'ignore'] }), s = [], t = setTimeout(() => c.kill('SIGKILL'), 60e3);
  c.stdout.on('data', (b) => s.push(b)); c.on('error', () => { clearTimeout(t); ok(null); }); c.on('close', () => { clearTimeout(t); const b = Buffer.concat(s); ok(b.length === l.length * T ? l.map((x, k) => b.subarray(k * T, (k + 1) * T)) : null); });
  c.stdin.on('error', () => {}); c.stdin.end(Buffer.concat(l));
});

class Semblables {
  constructor(mag, { occupe, paquet }) {
    Object.assign(this, { mag, occupe, paquet }); this.f = path.join(mag.prive, 'semblables.json'); this.faits = new Map(); this.gardes = new Set(); this.actif = false; this.fin = false; this.fond = -1; this.l = [];
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); if (o.regle === REGLE) this.faits = new Map(Object.entries(o.faits || {})); /* sinon, tout est regardé de nouveau */ this.gardes = new Set(o.gardes || []); } catch (e) { /* jamais lancé */ }
  }
  async ecrire() { const n = this.f + '.neuf'; await fsp.writeFile(n, JSON.stringify({ regle: REGLE, faits: Object.fromEntries(this.faits), gardes: [...this.gardes] })); await fsp.rename(n, this.f); }
  // les photos prises coup sur coup, 40 au plus ensemble. « c » change dès que le groupe change : il est alors regardé de nouveau
  suites() {
    if (this.fond === this.mag.fond) return this.l; this.fond = this.mag.fond; const l = []; for (const i of this.mag.items.values()) if (i.k === 'p' && i.m === 1 && !i.z && !i.x && !i.vd && !i.lv && i.t !== SANS_DATE && i.dn !== 2) l.push(i);
    l.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)); const o = []; let g = []; const clore = () => { if (g.length > 1) { const ids = g.map((i) => i.id); o.push({ c: crypto.createHash('sha1').update(ids.join()).digest('hex').slice(0, 14), ids }); } g = []; };
    for (const i of l) { if (g.length && (i.t - g[g.length - 1].t > ECART || g.length >= 40)) clore(); g.push(i); } clore(); return (this.l = o.reverse());
  }
  async vignette(id) { let b = null; try { b = (this.paquet && await this.paquet.lire(id)) || await fsp.readFile(this.mag.miniature(id, 's')); } catch (e) { return null; } return b.length > 200 && b[0] === 0xff && b[1] === 0xd8 ? b : null; }
  async images(ids) {
    const m = new Map(), v = []; for (const id of ids) { const b = await this.vignette(id); if (b) v.push([id, b]); }
    for (let k = 0; k < v.length; k += LOT) { const p = v.slice(k, k + LOT); let r = await lire(p.map((x) => x[1])); if (!r) { r = []; for (const x of p) r.push(((await lire([x[1]])) || [null])[0]); } r.forEach((x, n) => { if (x) m.set(p[n][0], x); }); } // une vignette abîmée ne décale pas les autres
    return m;
  }
  static grouper(ids, m) { const g = []; for (const id of ids) { const a = m.get(id); if (!a) continue; const d = g.find((x) => ressemble(m.get(x[0]), a) >= SEUIL); if (d) d.push(id); else g.push([id]); } return g.filter((x) => x.length > 1); }
  // parmi celles qui se ressemblent, seulement les photos pareilles deux à deux : chacune est comparée à toutes les autres du groupe
  async trier(ids) {
    const g = [], v = new Map(); for (const id of ids) { const i = this.mag.items.get(id), f = this.mag.miniature(id, 'm'); if (this.fin) return null; if (!i || i.re || !fs.existsSync(f)) continue; const a = await grise(f); if (!a) continue; v.set(id, a); const d = g.find((x) => x.every((y) => pareilles(v.get(y), a))); if (d) d.push(id); else g.push([id]); await dors(5); }
    return g.filter((x) => x.length > 1);
  }
  async tic() {
    if (this.actif || this.occupe()) return; const S = this.suites(); let l = S.filter((s) => !this.faits.has(s.c)); if (!l.length) return; this.actif = true; let n = 0;
    try {
      while (l.length && !this.fin) {
        if (this.occupe()) { await dors(2000); continue; } const p = []; for (let q = 0; l.length && (q < LOT || !p.length);) { const s = l.shift(); p.push(s); q += s.ids.length; }
        const t = Date.now(), m = await this.images(p.flatMap((s) => s.ids)); for (const s of p) { const r = []; for (const x of Semblables.grouper(s.ids, m)) { while (this.occupe() && !this.fin) await dors(2000); r.push(...(await this.trier(x) || [])); } if (this.fin) break; this.faits.set(s.c, r); await dors(0); } if (++n % 60 === 0) await this.ecrire(); await dors(Math.min(3000, Date.now() - t)); // la moitié du temps au plus
      }
      const vifs = new Set(this.suites().map((s) => s.c)); for (const c of this.faits.keys()) if (!vifs.has(c)) this.faits.delete(c); await this.ecrire();
    } catch (e) { console.error('Photos semblables :', e.message); } finally { this.actif = false; }
  }
  resume() {
    const par = new Map(); for (const k of this.gardes) { const l = k.split(','), e = new Set(l); for (const x of l) { if (!par.has(x)) par.set(x, []); par.get(x).push(e); } } const garde = (x) => (par.get(x[0]) || []).some((e) => x.every((y) => e.has(y))); // « Tout garder » vaut aussi pour une partie du groupe
    const S = this.suites(), g = []; let faits = 0; for (const s of S) { const r = this.faits.get(s.c); if (!r) continue; faits++; for (const x of r) if (!garde(x)) g.push(x); }
    return { regle: REGLE, groupes: g, faits, total: S.length };
  }
  garder(ids) { this.gardes.add(ids.join()); if (this.gardes.size > 20000) this.gardes.delete(this.gardes.values().next().value); return this.ecrire(); }
}
module.exports = { Semblables, ressemble, pareilles, grise };
