// Photos presque identiques : prises à moins d'une minute d'écart, avec presque la même image. Rien n'est effacé ici : l'appli montre les groupes, leur propriétaire choisit.
// Le travail se fait au calme, à partir des petites vignettes déjà prêtes : ffmpeg en lit une cinquantaine d'un coup et en rend une image de 24 x 24 points.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process'), { SANS_DATE } = require('./meta');
const N = 24, T = N * N * 3, ECART = 60e3, LOT = 48, SEUIL = 0.88, DECALE = 3, dors = (n) => new Promise((r) => setTimeout(r, n));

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
// plusieurs JPEG à la suite dans un seul ffmpeg ; rend null si le compte n'y est pas
const lire = (l) => new Promise((ok) => {
  const c = spawn('nice', ['-n', '19', 'ffmpeg', '-nostdin', '-v', 'error', '-threads', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-', '-vf', `scale=${N}:${N}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['pipe', 'pipe', 'ignore'] }), s = [], t = setTimeout(() => c.kill('SIGKILL'), 60e3);
  c.stdout.on('data', (b) => s.push(b)); c.on('error', () => { clearTimeout(t); ok(null); }); c.on('close', () => { clearTimeout(t); const b = Buffer.concat(s); ok(b.length === l.length * T ? l.map((x, k) => b.subarray(k * T, (k + 1) * T)) : null); });
  c.stdin.on('error', () => {}); c.stdin.end(Buffer.concat(l));
});

class Semblables {
  constructor(mag, { occupe, paquet }) {
    Object.assign(this, { mag, occupe, paquet }); this.f = path.join(mag.prive, 'semblables.json'); this.faits = new Map(); this.gardes = new Set(); this.actif = false; this.fin = false; this.fond = -1; this.l = [];
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); this.faits = new Map(Object.entries(o.faits || {})); this.gardes = new Set(o.gardes || []); } catch (e) { /* jamais lancé */ }
  }
  async ecrire() { const n = this.f + '.neuf'; await fsp.writeFile(n, JSON.stringify({ faits: Object.fromEntries(this.faits), gardes: [...this.gardes] })); await fsp.rename(n, this.f); }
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
  async tic() {
    if (this.actif || this.occupe()) return; const S = this.suites(); let l = S.filter((s) => !this.faits.has(s.c)); if (!l.length) return; this.actif = true; let n = 0;
    try {
      while (l.length && !this.fin) {
        if (this.occupe()) { await dors(2000); continue; } const p = []; for (let q = 0; l.length && (q < LOT || !p.length);) { const s = l.shift(); p.push(s); q += s.ids.length; }
        const t = Date.now(), m = await this.images(p.flatMap((s) => s.ids)); for (const s of p) { this.faits.set(s.c, Semblables.grouper(s.ids, m)); await dors(0); } if (++n % 60 === 0) await this.ecrire(); await dors(Math.min(3000, Date.now() - t)); // la moitié du temps au plus
      }
      const vifs = new Set(this.suites().map((s) => s.c)); for (const c of this.faits.keys()) if (!vifs.has(c)) this.faits.delete(c); await this.ecrire();
    } catch (e) { console.error('Photos semblables :', e.message); } finally { this.actif = false; }
  }
  resume() { const S = this.suites(), g = []; let faits = 0; for (const s of S) { const r = this.faits.get(s.c); if (!r) continue; faits++; for (const x of r) if (!this.gardes.has(x.join())) g.push(x); } return { groupes: g, faits, total: S.length }; }
  garder(ids) { this.gardes.add(ids.join()); if (this.gardes.size > 20000) this.gardes.delete(this.gardes.values().next().value); return this.ecrire(); }
}
module.exports = { Semblables, ressemble };
