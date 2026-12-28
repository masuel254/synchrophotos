// Lieu des photos sans position, d'après les photos du même jour qui en ont une.
// Même paysage (nombres déjà calculés par la reconnaissance des images), ou prise entre deux photos du même appareil faites au même endroit : le lieu précis (le: 2).
// Sinon, si toutes les photos situées de la journée sont dans la même ville ou la même île : ce lieu général seulement (le: 3, position approximative).
// Un doute, ou une journée dans plusieurs endroits : rien. Une position estimée ne sert jamais à en estimer une autre, et un lieu mis ou retiré à la main n'est jamais touché.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), { CHAMPS, chercher } = require('./lieux'), { FICHE } = require('./objets'), { recue, saine, jour, km } = require('./lieux-estimes');
const REGLE = 1, SUR = 0.78, AUSSI = 0.7, ECART = 0.08, AIR = 0.5, PRES = 1, LARGE = 40, MIN = 6e4, DIM = 512, dors = (n) => new Promise((r) => setTimeout(r, n));
const ecran = (i) => /screen ?shot|capture/i.test(i.n) || (/\.png$/i.test(i.n) && !i.ap), sure = (i) => saine(i) && !i.dn && !ecran(i);
// estimée ici, et pas corrigée depuis (le: 4 : le nom a été choisi à la main)
const revu = (i) => i.le === 2 || i.le === 3;
const cos = (a, b) => { let s = 0, x = 0, y = 0; for (let k = 0; k < a.length; k++) { s += a[k] * b[k]; x += a[k] * a[k]; y += b[k] * b[k]; } return x && y ? s / Math.sqrt(x * y) : 0; };

// « l » : les photos situées du jour ; « ress » : ressemblance avec chacune, de -1 à 1, ou undefined si une photo n'a pas encore été regardée
function deviner(i, l, ress) {
  const n = l.map((r) => [ress(r), r]).filter((x) => x[0] !== undefined && !x[1].pa).sort((a, b) => b[0] - a[0]);
  if (n.length && n[0][0] >= SUR) { const [s, r] = n[0]; if (n.every(([z, x]) => km(r, x) <= PRES || (z < AUSSI && z < s - ECART))) return { r, le: 2 }; }
  // le même appareil, donc la même horloge : juste avant et juste après, au même endroit
  if (i.ap) { let a, b; for (const r of l) { if (r.ap !== i.ap || r.pa) continue; if (r.t <= i.t && (!a || r.t > a.t)) a = r; if (r.t >= i.t && (!b || r.t < b.t)) b = r; } if (a && b && i.t - a.t <= 20 * MIN && b.t - i.t <= 20 * MIN && km(a, b) <= 0.3) return { r: i.t - a.t < b.t - i.t ? a : b, le: 2 }; }
  if (l.length < 2) return null; const g = l.map((r) => chercher(r.la, r.lo)); if (!g[0] || !g.every((x) => x && x.v === g[0].v && x.c === g[0].c)) return null;
  const c = { la: l.reduce((s, r) => s + r.la, 0) / l.length, lo: l.reduce((s, r) => s + r.lo, 0) / l.length }; if (l.some((r) => km(c, r) > LARGE)) return null;
  // une photo reçue peut venir d'ailleurs : il faut au moins un air de ressemblance ; une photo de l'appareil, elle, doit être prise pendant la sortie
  const air = l.some((r) => ress(r) >= AIR), t = l.map((r) => r.t); if (!air && (recue(i) || i.t < Math.min(...t) - 180 * MIN || i.t > Math.max(...t) + 180 * MIN)) return null;
  const m = l.reduce((p, r) => (km(c, r) < km(c, p) ? r : p)), { v, c: pays, vr } = g[0]; return { r: { la: m.la, lo: m.lo, v, c: pays, vr, pa: 1 }, le: 3 };
}

class LieuxJour {
  constructor(mag, { occupe, dossier }) {
    Object.assign(this, { mag, occupe, dossier }); this.f = path.join(mag.prive, 'lieux-jour.json'); this.faits = new Map(); this.fond = -1; this.actif = false; this.fin = false;
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); if (o.regle === REGLE) this.faits = new Map(Object.entries(o.faits || {})); } catch (e) { /* jamais lancé */ }
  }
  async ecrire() { const n = this.f + '.neuf'; await fsp.writeFile(n, JSON.stringify({ regle: REGLE, faits: Object.fromEntries(this.faits) })); await fsp.rename(n, this.f); }
  // où sont les nombres de chaque photo, et leur moyenne : ce que toutes les photos ont en commun ne compte pas
  async index() {
    const o = new Map(), m = new Float64Array(DIM); let h, n = 0; try { h = await fsp.open(path.join(this.dossier, 'vecteurs.bin'), 'r'); } catch (e) { if (e.code === 'ENOENT') return { o, m, h: null }; throw e; }
    const b = Buffer.alloc(FICHE * 400); for (let p = 0; ;) { let q = 0; while (q < b.length) { const { bytesRead } = await h.read(b, q, b.length - q, p + q); if (!bytesRead) break; q += bytesRead; } for (let a = 0; a + FICHE <= q; a += FICHE) { o.set(b.toString('latin1', a, a + 20), p + a); for (let k = 0; k < DIM; k++) m[k] += b.readInt8(a + 24 + k); n++; } if (q < b.length) break; p += q; await dors(1); }
    if (n) for (let k = 0; k < DIM; k++) m[k] /= n; return { o, m, h };
  }
  async tic() {
    if (this.actif || this.fond === this.mag.fond || this.occupe()) return; this.actif = true; const fond = this.mag.fond; let x = null, change = false;
    try {
      const jours = new Map(), d = (i) => { const j = jour(i); let y = jours.get(j); if (!y) jours.set(j, y = { l: [], a: [], c: 0 }); return y; };
      for (const i of this.mag.items.values()) { if (!sure(i)) continue; if (i.la === undefined) { if (!i.ls) d(i).a.push(i); } else if (revu(i)) d(i).a.push(i); else if (!i.le) { const y = d(i); y.l.push(i); y.c = (y.c + parseInt(i.id.slice(0, 8), 16) + Math.round(i.la * 1e4) + Math.round(i.lo * 1e4) + (i.pa || 0)) >>> 0; } }
      x = await this.index(); const lire = async (i, y) => { const p = x.o.get(i.id); if (p === undefined) return; const b = Buffer.alloc(DIM); await x.h.read(b, 0, DIM, p + 24); const v = new Float32Array(DIM); for (let k = 0; k < DIM; k++) v[k] = b.readInt8(k) - x.m[k]; y.set(i.id, v); };
      for (const y of [...jours.values()].reverse()) {
        const vus = y.l.reduce((n, i) => n + (x.o.has(i.id) ? 1 : 0), 0), cle = (i) => y.l.length + ':' + y.c + ':' + vus + ':' + (x.o.has(i.id) ? 1 : 0), a = y.a.filter((i) => (y.l.length || i.le) && this.faits.get(i.id) !== cle(i)); if (!a.length) continue;
        while (this.occupe() && !this.fin) await dors(2000); if (this.fin) break; const v = new Map(), t = Date.now(); for (const i of [...a, ...y.l]) await lire(i, v); const e = [];
        for (const i of a) {
          if (this.mag.items.get(i.id) !== i || !sure(i) || i.ls || (i.la !== undefined && !revu(i))) continue; const w = v.get(i.id), r = y.l.length ? deviner(i, y.l, (z) => { const u = v.get(z.id); return w && u ? cos(w, u) : undefined; }) : null, avant = CHAMPS.map((k) => i[k]).join('|');
          CHAMPS.forEach((k) => { delete i[k]; }); if (r) { CHAMPS.forEach((k) => { if (r.r[k] !== undefined) i[k] = r.r[k]; }); i.le = r.le; } if (CHAMPS.map((k) => i[k]).join('|') !== avant) e.push(i); this.faits.set(i.id, cle(i)); change = true; await dors(0);
        }
        if (e.length) this.mag.ecrire(e); await dors(Math.min(2000, Date.now() - t));
      }
      for (const id of this.faits.keys()) { const i = this.mag.items.get(id); if (!i || i.z || (i.la !== undefined && !i.le)) { this.faits.delete(id); change = true; } } if (change) await this.ecrire(); if (!this.fin) this.fond = change ? -1 : fond;
    } catch (e) { console.error('Lieux du jour :', e.message); } finally { if (x && x.h) await x.h.close().catch(() => {}); this.actif = false; }
  }
}
module.exports = { LieuxJour, deviner };
