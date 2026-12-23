// Reprend l'ancien dossier « Photos » de la Freebox dans SynchroPhotos : une COPIE, avec un album par sous-dossier.
// L'ancien dossier n'est ouvert qu'en lecture : rien n'y est modifié, déplacé ou effacé.
// Une photo déjà présente n'est pas copiée deux fois, elle rejoint seulement l'album. Coupée, la copie reprend où elle en était.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto');
const meta = require('./meta'), { IGNORE, nu } = require('./comparer');
const dors = (n) => new Promise((r) => setTimeout(r, n)), GRAVES = ['ENOSPC', 'EIO', 'EROFS', 'ENOTCONN', 'ESTALE'];
const MOIS = ['jan', 'fev', 'mar', 'avr', 'mai', 'juin', 'juil', 'aou', 'sep', 'oct', 'nov', 'dec'], an = (t) => new Date(t).getUTCFullYear();

// Date écrite dans un nom de dossier : « 2010-08-14 Mer », « 14.08.2010 », « Août 2010 », « Noël 2008-2009 », « 1986 ». Rend les années possibles et une date.
function dateDossier(nom) {
  const s = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), ans = [...s.matchAll(/(?<![0-9])(?:19|20)\d\d(?![0-9])/g)].map((m) => +m[0]).filter((a) => a <= new Date().getFullYear());
  const c = !ans.length && /(?<![0-9])((?:19|20)\d\d)([01]\d)([0-3]\d)(?![0-9])/.exec(s); if (c) ans.push(+c[1]); if (!ans.length) return null; // 20100814
  const a = Math.min(...ans), b = Math.max(...ans); let y = a, m = 1, j = 1, r;
  if (c) [, y, m, j] = c.map(Number);
  else if ((r = /(?<![0-9])([0-3]?\d)[-_./ ]([01]?\d)[-_./ ]((?:19|20)\d\d)(?![0-9])/.exec(s)) && +r[2] >= 1 && +r[2] <= 12) [j, m, y] = [+r[1], +r[2], +r[3]];
  else if ((r = /(?<![0-9])((?:19|20)\d\d)[-_./ ]([01]\d)(?![0-9])(?:[-_./ ]([0-3]\d)(?![0-9]))?/.exec(s)) && +r[2] >= 1 && +r[2] <= 12) [y, m, j] = [+r[1], +r[2], +(r[3] || 1)];
  else { const k = MOIS.findIndex((x) => new RegExp('(?<![a-z])' + x + '[a-z]*\\.?[ _-]*' + a).test(s)); if (k >= 0) { m = k + 1; r = new RegExp('(?<![0-9])([0-3]?\\d)(?:er)?[ _-]+' + MOIS[k]).exec(s); if (r) j = +r[1]; } }
  if (!(j >= 1 && j <= 31)) j = 1; return { a, b, t: Date.UTC(y, m - 1, j, 12) };
}
// Photo sans date, ou date impossible (scanner, appareil mal réglé) : le nom du dossier fait foi. « dn » : date incertaine, à vérifier.
function dater(m, nom, dossiers, mtime, rang) {
  let F = null; for (const d of [...dossiers].reverse()) if ((F = dateDossier(d))) break;
  const t = m.t || meta.dateNom(nom), bonne = (x) => x && x < Date.now() + 864e5 && (!F || (an(x) >= F.a - 1 && an(x) <= F.b + 1)); if (bonne(t)) return { t };
  const f = meta.murale(mtime); if (!F) return { t: f, dn: 1 }; return { t: an(f) >= F.a && an(f) <= F.b ? f : F.t + (rang % 36000) * 1000, dn: 1, dossier: true };
}

class Reprise {
  // ecran() : des vignettes sont attendues à l'écran, elles passent avant la copie
  // occupe() : un envoi de l'iPhone ou un import Google est en cours, on lui laisse la place
  constructor(mag, minis, comp, { reserve, occupe, ecran }) {
    Object.assign(this, { mag, minis, comp, reserve, occupe, ecran, dossier: comp.dossier }); this.journal = path.join(mag.prive, 'reprise.jsonl'); this.etatF = path.join(mag.prive, 'reprise-etat.json');
    this.faits = new Map(); this.albums = new Map(); this.sales = new Set(); this.actif = ''; this.stop = false; this.pause = false;
    this.etat = { demande: false, fini: 0, mesure: null, fait: 0, total: 0, octets: 0, copiees: 0, deja: 0, dates: 0, erreurs: [], message: '' };
    try { Object.assign(this.etat, JSON.parse(fs.readFileSync(this.etatF, 'utf8'))); } catch (e) { /* jamais lancée */ }
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { /* jamais lancée */ } t.split('\n').forEach((l) => { try { this.appliquer(JSON.parse(l)); } catch (e) { /* ligne coupée par une panne */ } });
  }
  appliquer(o) { if (o.p) this.faits.set(o.p, o); else if (o.d !== undefined) this.albums.set(o.d, o.a); }
  noter(l) { if (!l.length) return; l.forEach((o) => this.appliquer(o)); fs.appendFileSync(this.journal, l.map((o) => JSON.stringify(o)).join('\n') + '\n'); }
  sauver() { const n = this.etatF + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.etat)); fs.renameSync(n, this.etatF); }
  resume() { return this.comp.present() ? Object.assign({ present: true, actif: this.actif, pause: this.pause, libre: this.mag.libre(), reserve: this.reserve }, this.etat, { erreurs: this.etat.erreurs.slice(0, 300), nErreurs: this.etat.erreurs.length }) : { present: false }; }
  demander(o) {
    if (o.arreter) { this.etat.demande = false; this.stop = true; this.sauver(); return; } if (this.actif || !this.comp.present()) return;
    if (o.lancer) { if (!this.etat.mesure) return; this.etat.demande = true; } this.lancer(o.lancer ? 'copie' : 'mesure');
  }
  tic() { if (this.etat.demande && !this.actif && this.comp.present()) this.lancer('copie'); } // après un redémarrage
  lancer(quoi) {
    this.actif = quoi; this.stop = false; this.etat.message = '';
    (quoi === 'copie' ? this.copier() : this.mesurer()).catch((e) => { this.etat.demande = false; this.etat.message = e.clair ? e.message : 'Lecture interrompue (' + (e.code || e.message) + '). Tu peux relancer, rien n\'est perdu.'; console.error('Reprise :', e.message); }).finally(() => { this.actif = ''; this.pause = false; try { this.sauver(); } catch (e) { console.error('Reprise :', e.message); } });
  }
  async lister() {
    const out = [], autres = {}, voir = async (rel) => {
      for (const d of await fsp.readdir(path.join(this.dossier, rel), { withFileTypes: true })) {
        if (IGNORE.test(d.name)) continue; const p = rel ? rel + '/' + d.name : d.name;
        if (d.isDirectory()) await voir(p); else if (d.isFile() && meta.type(d.name)) { const s = await fsp.stat(path.join(this.dossier, p)); out.push({ p, s: s.size, d: s.mtimeMs }); } else { const e = path.extname(d.name).toLowerCase().slice(0, 8) || 'sans type'; autres[e] = (autres[e] || 0) + 1; }
      }
    };
    await voir(''); out.sort((a, b) => a.p.localeCompare(b.p, 'fr', { numeric: true })); return { out, autres };
  }
  fait(o) { const f = this.faits.get(o.p); return !!f && f.s === o.s && f.m === o.d; }
  async mesurer(l) {
    const { out, autres } = l || await this.lister(), g = new Map(); let octets = 0, reste = 0, n = 0;
    for (const o of out) { const x = o.p.indexOf('/'), k = x < 0 ? '' : o.p.slice(0, x), d = g.get(k) || { nom: k, n: 0, s: 0 }; d.n++; d.s += o.s; g.set(k, d); octets += o.s; if (!this.fait(o)) { reste += o.s; n++; } }
    this.etat.mesure = { t: Date.now(), n: out.length, octets, aFaire: n, reste, autres, dossiers: [...g.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })) }; this.sauver(); return this.etat.mesure;
  }
  async copier() {
    const l = await this.lister(), m = await this.mesurer(l), E = this.etat; Object.assign(E, { fait: m.n - m.aFaire, total: m.n, octets: m.reste, erreurs: [], fini: 0 }); if (m.aFaire === m.n) Object.assign(E, { copiees: 0, deja: 0, dates: 0 });
    if (this.mag.libre() < m.reste + this.reserve) throw Object.assign(new Error('Pas assez de place sur la Freebox pour tout copier. Rien n\'a été copié.'), { clair: 1 });
    // l'album est écrit AVANT de noter la photo comme faite : après une coupure, on refait au pire 40 photos, sans doublon
    const lot = [], solder = () => { if (this.sales.size) { const s = [...this.sales]; this.sales.clear(); this.mag.ecrire(s); } this.noter(lot.splice(0)); this.sauver(); };
    try {
      for (let rang = 0; rang < l.out.length; rang++) {
        const o = l.out[rang]; if (this.fait(o)) continue;
        while (!this.stop && this.occupe()) { if (!this.pause) solder(); this.pause = true; await dors(5000); } this.pause = false; while (!this.stop && this.ecran()) await dors(300); if (this.stop) return;
        const t0 = Date.now();
        try { const r = await this.un(o, rang); this.classer(o.p, r.item); if (!r.item.m) this.minis.demander(r.item.id); if (r.nouveau || r.version) { E.copiees++; if (r.dossier) E.dates++; } else E.deja++; lot.push({ p: o.p, s: o.s, m: o.d, i: r.propre.id }); } catch (e) { if (GRAVES.includes(e.code)) throw e; E.erreurs.push(o.p); console.error('Reprise : un fichier non copié,', e.code || e.message); }
        E.fait++; E.octets -= o.s; if (lot.length >= 40) solder(); await dors(Math.min(3000, 20 + (Date.now() - t0) * 0.3)); // laisser le disque aux caméras
      }
    } finally { solder(); }
    E.demande = false; E.fini = Date.now(); await this.mesurer(l);
  }
  async un(o, rang) {
    const f = path.join(this.dossier, o.p), P = o.p.split('/'), nom = P.pop();
    const c = this.comp.lus.get(o.p), i = c && !c.e && c.s === o.s && c.d === o.d && this.mag.items.get(c.h); if (i && !i.z) return { item: this.mag.versions.principale(i), propre: i, nouveau: false }; // déjà lue par la comparaison
    if (this.mag.libre() < o.s + this.reserve) throw Object.assign(new Error('plus assez de place'), { code: 'ENOSPC' });
    const tmp = path.join(this.mag.tmp, 'rep-' + process.pid + '-' + rang), h = crypto.createHash('sha256'); let n = 0, date = null;
    try {
      const out = await fsp.open(tmp, 'w');
      try { let t = Date.now(), k = 0; for await (const b of fs.createReadStream(f, { highWaterMark: 1 << 18 })) { h.update(b); await out.write(b); n += b.length; if ((k += b.length) >= 8 << 20) { await dors(Math.min(1000, (Date.now() - t) * 0.5)); t = Date.now(); k = 0; } } await out.sync(); } finally { await out.close(); }
      if (n !== o.s) throw new Error('fichier modifié pendant la copie');
      const r = await this.mag.ranger(tmp, nom, { h: h.digest('hex'), q: 'ancien', dater: (m) => (date = dater(m, nom, P, o.d, rang)) }); return Object.assign(r, { dossier: !!(date && date.dossier) });
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  }
  classer(p, i) { // un album par sous-dossier ; s'il en existe un du même nom, on le complète
    const x = p.indexOf('/'); if (x < 0) return; const d = p.slice(0, x);
    if (!this.albums.has(d)) { let a = this.mag.albumNomme(d); if (!a) { a = this.mag.album(d.normalize('NFC')); this.mag.ecrire([a]); } this.noter([{ d, a: a.id }]); }
    const a = this.mag.albums.get(this.albums.get(d)); if (a && !a.z && !a.ids.includes(i.id)) { a.ids.push(i.id); this.sales.add(a); }
  }
}
module.exports = { Reprise, dateDossier, dater };
