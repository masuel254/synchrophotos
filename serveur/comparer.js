// Compare un ancien dossier de photos de la Freebox (« Photos », à côté de SynchroPhotos) avec ce qui est déjà dans SynchroPhotos.
// LECTURE SEULE : ce fichier n'ouvre les anciennes photos qu'en lecture. Il ne copie, ne déplace et n'efface rien.
// Au moindre doute, une photo est comptée comme absente : mieux vaut en garder une de trop.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path');
const { Magasin, hacher } = require('./magasin'), meta = require('./meta');
const IGNORE = /^(\.|@|#|~\$|thumbs\.db$|desktop\.ini$|picasa\.ini$|zbthumbnail\.info$)/i, dors = (n) => new Promise((r) => setTimeout(r, n));

const nu = (s) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, ''); // « 2010/08 Mer » et « 2010-08 - Mer » : même nom

class Comparer {
  constructor(mag, dossier) {
    this.mag = mag; this.dossier = dossier; this.journal = path.join(mag.prive, 'comparaison.jsonl'); this.lus = new Map(); this.dims = new Map(); this.actif = false; this.stop = false;
    this.etat = { fait: 0, total: 0, fini: 0, message: '' }; this.vus = null; this.autres = {}; this.dossiers = []; this.calcul = false;
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) {}
    t.split('\n').forEach((l) => { let o; try { o = JSON.parse(l); } catch (e) { return; } if (o.fin) { this.etat.fini = o.fin; this.vus = o.vus; this.autres = o.autres || {}; } else if (o.p) this.lus.set(o.p, o); });
  }
  present() { try { return fs.statSync(this.dossier).isDirectory(); } catch (e) { return false; } }
  demander(o) { if (!o.lancer) { this.stop = true; return; } if (this.actif || !this.present()) return; this.actif = true; this.stop = false; this.etat.message = ''; this.tourner().catch((e) => { this.etat.message = 'Lecture interrompue : ' + e.message; console.error('Comparaison :', e.message); }).finally(() => { this.actif = false; }); }
  async lister() { // un dossier illisible arrête tout : un rapport incomplet ne doit pas passer pour complet
    const out = [], autres = {}, voir = async (rel) => {
      for (const d of await fsp.readdir(path.join(this.dossier, rel), { withFileTypes: true })) {
        if (IGNORE.test(d.name)) continue; const p = rel ? rel + '/' + d.name : d.name;
        if (d.isDirectory()) await voir(p); else if (d.isFile() && meta.type(d.name)) out.push(p); else { const g = p.includes('/') ? p.split('/')[0] : ''; autres[g] = (autres[g] || 0) + 1; }
      }
    };
    await voir(''); return { out: out.sort(), autres };
  }
  async tourner() {
    const { out, autres } = await this.lister(); this.etat.total = out.length; this.etat.fait = 0; const vus = [];
    for (const p of out) {
      if (this.stop) return; const f = path.join(this.dossier, p), t0 = Date.now(); let o = { p, e: 1 };
      try {
        const s = await fsp.stat(f), v = this.lus.get(p);
        if (v && !v.e && v.s === s.size && v.d === s.mtimeMs) o = v;
        else { const m = await meta.lire(f, p), h = await hacher(f); o = { p, s: s.size, d: s.mtimeMs, h: h.slice(0, 20), t: m.t || undefined, u: m.d, w: meta.type(p) === 'p' ? await meta.dimensions(f) : undefined }; this.noter(o); await dors(Math.min(3000, 10 + (Date.now() - t0) * 0.5)); } // laisser le disque aux caméras
      } catch (e) { console.error('Comparaison : un fichier illisible,', e.code || e.message); if (['EIO', 'ENOTCONN', 'ESTALE'].includes(e.code)) throw e; this.lus.set(p, o); }
      vus.push(p); this.etat.fait++;
    }
    this.vus = vus; this.autres = autres; this.etat.fini = Date.now(); this.noter({ fin: this.etat.fini, vus, autres });
  }
  noter(o) { if (o.p) this.lus.set(o.p, o); fs.appendFileSync(this.journal, JSON.stringify(o) + '\n'); }
  async dim(i) { if (!this.dims.has(i.id)) this.dims.set(i.id, await meta.dimensions(this.mag.chemin(i))); return this.dims.get(i.id); }
  // « i » : même fichier à l'octet près. « s » : même nom, même seconde, même forme. « a » : pas retrouvée.
  async juger(o) {
    if (o.e) return { c: 'e' };
    const j = this.mag.items.get(o.h); if (j && !j.z && !j.x) return { c: 'i', i: j };
    if (!o.t) return { c: 'a' };
    for (const id of this.mag.noms.get(Magasin.cle(path.basename(o.p).normalize('NFC'))) || []) {
      const i = this.mag.items.get(id); if (!i || i.z || i.x || i.vd || i.dn || i.t !== o.t || i.k !== meta.type(o.p)) continue;
      if (i.k === 'v') { if (o.u && i.d && Math.abs(o.u - i.d) < 0.5) return { c: 's', i, moins: i.s < o.s * 0.95 }; continue; }
      const a = o.w, b = await this.dim(i); if (!a || !b) continue;
      const A = Math.max(...a) / Math.min(...a), B = Math.max(...b) / Math.min(...b); if (Math.abs(A - B) > 0.02) continue; // recadrée : ce n'est plus la même
      return { c: 's', i, moins: Math.max(...b) < Math.max(...a) * 0.98 || i.s < o.s * 0.95 };
    }
    return { c: 'a' };
  }
  // Le calcul se fait à part : la page reçoit tout de suite le dernier résultat connu.
  rapport() {
    if (!this.present()) return { present: false };
    const k = this.mag.fond + '|' + this.etat.fini;
    if (this.vus && !this.actif && !this.calcul && k !== this.cleR && (!this.quand || !this.dossiers.length || Date.now() - this.quand > 20000)) { this.calcul = true; this.calculer().then((d) => { this.dossiers = d; this.cleR = k; this.quand = Date.now(); }).catch((e) => console.error('Comparaison :', e)).finally(() => { this.calcul = false; }); }
    return { present: true, actif: this.actif, calcul: this.calcul || (!!this.vus && k !== this.cleR), fait: this.etat.fait, total: this.etat.total, fini: this.etat.fini, message: this.etat.message, dossiers: this.dossiers };
  }
  async calculer() {
    const g = new Map(), de = new Map(); for (const a of this.mag.albums.values()) if (!a.z) a.ids.forEach((id) => { const l = de.get(id); if (l) l.push(a); else de.set(id, [a]); });
    const dos = (n) => { if (!g.has(n)) g.set(n, { nom: n, n: 0, i: 0, s: 0, moins: 0, a: 0, e: 0, autres: this.autres[n] || 0, absentes: [], al: new Map() }); return g.get(n); };
    Object.keys(this.autres).forEach(dos);
    for (const p of this.vus) {
      const o = this.lus.get(p); if (!o) continue; const x = p.indexOf('/'), d = dos(x < 0 ? '' : p.slice(0, x)), v = await this.juger(o); d.n++; d[v.c]++; if (v.moins) d.moins++;
      if (v.c === 'a' || v.c === 'e') { if (d.absentes.length < 300) d.absentes.push(p.slice(x + 1)); } else (de.get(this.mag.versions.principale(v.i).id) || []).forEach((a) => d.al.set(a, (d.al.get(a) || 0) + 1));
    }
    const parNom = new Map(); for (const a of this.mag.albums.values()) if (!a.z && nu(a.nom) && !parNom.has(nu(a.nom))) parNom.set(nu(a.nom), a);
    return [...g.values()].map(({ al, ...d }) => { // l'album du même nom, sinon celui où sont le plus de photos du dossier
      const a = parNom.get(nu(d.nom)) || ([...al].sort((x, y) => y[1] - x[1])[0] || [])[0]; if (!a) return d;
      return Object.assign(d, { album: a.nom, albumN: a.ids.filter((id) => { const i = this.mag.items.get(id); return i && !i.z && !i.x; }).length, dansAlbum: al.get(a) || 0 });
    }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  }
}
module.exports = { Comparer };
