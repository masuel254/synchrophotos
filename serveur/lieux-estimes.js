// Lieu des photos reçues (WhatsApp…) : ces copies perdent leur position. Si la même image, prise ce jour-là, a un lieu, la copie le reçoit, marqué « estimé » (le: 1).
// Il faut la même image, pas seulement la même scène. Plusieurs lieux possibles, ou un doute : rien n'est mis. Un lieu mis à la main n'est jamais remplacé,
// un lieu estimé que l'on retire ne revient pas (ls: 1), et aucune photo n'est modifiée ni enlevée.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), { SANS_DATE } = require('./meta'), { CHAMPS } = require('./lieux'), { pareilles, grise } = require('./semblables');
const REGLE = 1, J = 864e5, AVANT = 7, PRES = 0.5, SEUIL = 0.95, dors = (n) => new Promise((r) => setTimeout(r, n)), jour = (i) => Math.floor(i.t / J);
// copie reçue : son nom le dit, ou le modèle de l'appareil a disparu
const recue = (i) => /-WA\d|whatsapp/i.test(i.n) || !i.ap;
const saine = (i) => i.k === 'p' && i.m === 1 && !i.z && !i.x && !i.vd && !i.lv && !i.re && i.t !== SANS_DATE && i.dn !== 2;
const km = (a, b) => { const r = Math.PI / 180, y = (a.la - b.la) * r, x = (a.lo - b.lo) * r * Math.cos((a.la + b.la) / 2 * r); return 6371 * Math.hypot(x, y); };
// premier tri sur 24 x 24 points de couleur : de -1 à 1
function proches(a, b) { let r = 0; for (let c = 0; c < 3; c++) { let sa = 0, sb = 0, ab = 0, aa = 0, bb = 0; const n = a.length / 3; for (let i = c; i < a.length; i += 3) { sa += a[i]; sb += b[i]; ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; } const va = aa - sa * sa / n, vb = bb - sb * sb / n; if (va < 9 * n || vb < 9 * n) return -1; r += (ab - sa * sb / n) / Math.sqrt(va * vb) / 3; } return r; }
// la réduction arrondit parfois à un point près : on garde la partie commune
function meme(A, B) { if (!A || !B || Math.abs(A.w - B.w) > 2 || Math.abs(A.h - B.h) > 2) return false; const w = Math.min(A.w, B.w), h = Math.min(A.h, B.h), c = (X) => { if (X.w === w) return { w, h, g: X.g }; const g = Buffer.alloc(w * h); for (let y = 0; y < h; y++) X.g.copy(g, y * w, y * X.w, y * X.w + w); return { w, h, g }; }; return pareilles(c(A), c(B)); }

class LieuxEstimes {
  constructor(mag, { images, occupe }) {
    Object.assign(this, { mag, images, occupe }); this.f = path.join(mag.prive, 'lieux-estimes.json'); this.faits = new Map(); this.fond = -1; this.actif = false; this.fin = false;
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); if (o.regle === REGLE) this.faits = new Map(Object.entries(o.faits || {})); } catch (e) { /* jamais lancé */ }
  }
  async ecrire() { const n = this.f + '.neuf'; await fsp.writeFile(n, JSON.stringify({ regle: REGLE, faits: Object.fromEntries(this.faits) })); await fsp.rename(n, this.f); }
  // photos à situer, chacune avec celles des jours qui précèdent. « c » change quand une photo de ces jours arrive, part ou change de lieu : la copie est alors regardée de nouveau
  travail() {
    const jours = new Map(), l = []; for (const i of this.mag.items.values()) { if (!saine(i)) continue; if (i.la === undefined) { if (!i.ls && recue(i)) l.push(i); continue; } if (i.le) continue; const j = jour(i); let d = jours.get(j); if (!d) jours.set(j, d = { l: [], c: 0 }); d.l.push(i); d.c = (d.c + parseInt(i.id.slice(0, 8), 16) + Math.round(i.la * 1e4) + Math.round(i.lo * 1e4)) >>> 0; }
    return l.sort((a, b) => b.t - a.t).map((i) => { const d = []; for (let k = 0; k <= AVANT; k++) { const x = jours.get(jour(i) - k); if (x) d.push([jour(i) - k, x]); } return { i, d, c: d.map(([j, x]) => j + ':' + x.l.length + ':' + x.c).join() }; }).filter((x) => x.d.length && this.faits.get(x.i.id) !== x.c);
  }
  // le lieu d'une copie : celui de la même image. Le jour même d'abord ; sinon les jours d'avant, car une photo peut être reçue plus tard
  async chercher(x, vig) {
    const a = (await vig(jour(x.i), [x.i])).get(x.i.id); if (!a) return null; let A;
    for (const [j, { l }] of x.d) {
      const m = await vig(j, l), t = []; for (const r of l) { const b = m.get(r.id), s = b ? proches(a, b) : -1; if (s >= SEUIL) t.push([s, r]); } t.sort((p, q) => q[0] - p[0]);
      const ok = []; for (const [, r] of t.slice(0, 12)) { if (A === undefined) A = await grise(this.mag.miniature(x.i.id, 'm')); if (!A) return null; if (meme(A, await grise(this.mag.miniature(r.id, 'm')))) ok.push(r); }
      if (ok.length) return ok.every((r) => km(ok[0], r) <= PRES) ? ok[0] : null; // deux lieux possibles : on ne choisit pas
    }
    return null;
  }
  async tic() {
    if (this.actif || this.fond === this.mag.fond || this.occupe()) return; this.actif = true; const fond = this.mag.fond; let n = 0, places = 0;
    try {
      const l = this.travail(), garde = new Map(); // vignettes réduites, par jour : seulement les jours utiles restent en mémoire
      const vig = async (j, p) => { let m = garde.get(j); if (!m) garde.set(j, m = new Map()); const q = p.filter((i) => !m.has(i.id)); if (q.length) { const r = await this.images(q.map((i) => i.id)); q.forEach((i) => m.set(i.id, r.get(i.id) || null)); } return m; };
      for (const x of l) {
        while (this.occupe() && !this.fin) await dors(2000); if (this.fin) break; const t = Date.now(); for (const j of garde.keys()) if (j > jour(x.i) || j < jour(x.i) - AVANT) garde.delete(j);
        const r = await this.chercher(x, vig), i = this.mag.items.get(x.i.id);
        if (r && i && saine(i) && i.la === undefined && !i.ls && r.la !== undefined && !r.x && !r.z) { CHAMPS.forEach((k) => { if (r[k] !== undefined) i[k] = r[k]; }); i.le = 1; this.mag.ecrire([i]); places++; } else this.faits.set(x.i.id, x.c);
        if (++n % 200 === 0) await this.ecrire(); await dors(Math.min(2000, Date.now() - t)); // la moitié du temps au plus
      }
      for (const id of this.faits.keys()) { const i = this.mag.items.get(id); if (!i || i.z || i.la !== undefined) this.faits.delete(id); } if (n) await this.ecrire(); if (!this.fin) this.fond = places ? this.mag.fond : fond;
    } catch (e) { console.error('Lieux estimés :', e.message); } finally { this.actif = false; }
  }
}
module.exports = { LieuxEstimes, meme, recue, saine, jour, km };
