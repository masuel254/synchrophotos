// « Depot Google » : un dossier de la Freebox où l'on pose, petit à petit, les photos téléchargées à la main depuis Google Photos.
// Photos en vrac, dossiers (un dossier = un album) ou .zip de Google : tout est rangé, puis retiré du dépôt. Dossier vide = tout est rangé.
// Un fichier n'est retiré du dépôt qu'une fois sa copie écrite, relue dans le catalogue et présente sur le disque à la bonne taille.
// L'appli ne peut pas voir ce qui reste chez Google : elle montre ce qui a été déposé, et c'est le propriétaire qui dit quand un mois est terminé.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto');
const zip = require('./zip'), meta = require('./meta'), { horsAlbum } = require('./takeout'), { dater } = require('./reprise'), { IGNORE, nu } = require('./comparer');
const dors = (n) => new Promise((r) => setTimeout(r, n)), GRAVES = ['ENOSPC', 'EIO', 'EROFS', 'ENOTCONN', 'ESTALE'], RANGES = 'Zip ranges';
const PARTIEL = /\.(crdownload|part|partial|tmp|download|opdownload)$/i, APPAREIL = /^(img|dsc|dscn|dscf|pxl|vid|mvi|gopr|mov|p\d{7})[-_ ]?\d+/i;
const nfc = (s) => String(s).normalize('NFC'), tige = (n) => n.slice(0, n.length - path.extname(n).length).toLowerCase(), mois = (t) => new Date(t).toISOString().slice(0, 7);
const MOIS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre';
// Un dossier qui n'est qu'une date ou un nom passe-partout (« 2015 », « 2015-08 », « Août 2015 », « Nouveau dossier ») ne devient pas un album.
function nomAlbum(d) {
  const n = nfc(d).trim(), s = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!n || horsAlbum(n) || /^(19|20)\d\d([-_. ][01]?\d)?$/.test(s) || new RegExp('^([01]?\\d[-_. ]+)?(' + MOIS + ')([-_. ]+(19|20)\\d\\d)?$').test(s) || new RegExp('^(19|20)\\d\\d[-_. ]+(' + MOIS + ')$').test(s)) return '';
  if (/^(nouveau dossier|new folder|google|telechargements?|downloads?|images?|photos?|google photos|depot|divers|vrac)([-_ ]*\(?\d+\)?)*$/.test(s)) return ''; return n;
}
// Google nomme ses .zip « Photos-001.zip » pour une sélection et « Nom de l'album-001.zip » pour un album
function albumZip(nom, dedans) {
  const n = nfc(nom).replace(/\.zip$/i, '').replace(/ ?\(\d+\)$/, '').replace(/-\d{3}$/, '').replace(/-\d{8}T\d{6}Z(-\d+)?$/, '').trim();
  return APPAREIL.test(n) || dedans.has(n.toLowerCase()) ? '' : nomAlbum(n);
}

// copie depuis l'ordinateur coupée en route : le fichier a la bonne taille, mais sa fin n'est que du vide
async function creux(f, n) { const T = 1 << 18; if (n < 4 * T) return false; const fh = await fsp.open(f, 'r'); try { const b = Buffer.alloc(T), { bytesRead } = await fh.read(b, 0, T, n - T); return bytesRead === T && b.every((v) => v === 0); } finally { await fh.close(); } }

class Depot {
  constructor(mag, minis, { reserve, occupe, ecran, imports, calme = 45e3 }) {
    Object.assign(this, { mag, minis, reserve, occupe, ecran, imports, calme }); this.dossier = path.join(mag.racine, 'Depot Google'); fs.mkdirSync(this.dossier, { recursive: true });
    this.journal = path.join(mag.prive, 'depot.jsonl'); this.etatF = path.join(mag.prive, 'depot-etat.json');
    this.poses = new Map(); this.lots = []; this.vus = new Map(); this.refus = new Map(); this.videsApres = new Map(); this.actif = false; this.pause = false; this.encours = null; this.copie = 0; this.message = '';
    this.etat = { debut: '', finis: {} }; try { Object.assign(this.etat, JSON.parse(fs.readFileSync(this.etatF, 'utf8'))); } catch (e) { /* jamais servi */ }
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { /* jamais servi */ } t.split('\n').forEach((l) => { try { this.appliquer(JSON.parse(l)); } catch (e) { /* ligne coupée par une panne */ } });
    if (t && !t.endsWith('\n')) fs.appendFileSync(this.journal, '\n');
  }
  appliquer(o) { if (o.i) { this.poses.delete(o.i); this.poses.set(o.i, o.j); } else if (o.lot) { this.lots.push(o.lot); if (this.lots.length > 12) this.lots.shift(); } }
  noter(l) { if (!l.length) return; l.forEach((o) => this.appliquer(o)); fs.appendFileSync(this.journal, l.map((o) => JSON.stringify(o)).join('\n') + '\n'); }
  sauver() { const n = this.etatF + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.etat)); fs.renameSync(n, this.etatF); }

  // ---------- Le repère ----------
  debut() { // sans choix du propriétaire : le mois où s'arrête l'ancien dossier, sinon la photo la plus ancienne
    if (this.etat.debut) return this.etat.debut; let a = 0, b = Infinity; for (const i of this.mag.items.values()) { if (i.z || i.dn) continue; if (i.q === 'ancien') a = Math.max(a, i.t); if (i.t < b) b = i.t; } return mois(a || (b < Infinity ? b : Date.now()));
  }
  resume() {
    const m = {}, der = []; let sansDate = 0;
    for (const id of this.poses.keys()) { const p = this.mag.items.get(id), i = p && this.mag.versions.principale(p); if (!i || i.z || i.x || i.lv) continue; der.push(i.id); if (i.dn) { sansDate++; continue; } const k = mois(i.t), e = m[k] = m[k] || [0, i.t, i.t]; e[0]++; if (i.t < e[1]) e[1] = i.t; if (i.t > e[2]) e[2] = i.t; }
    let zn = 0, zs = 0; for (const z of this.zips()) { zn++; zs += z.s; }
    return { dossier: 'SynchroPhotos/Depot Google', actif: this.actif, pause: this.pause, encours: this.encours, copie: this.copie, message: this.message, refus: [...this.refus].slice(0, 200).map(([p, r]) => ({ p, r: r.r })), zips: { n: zn, s: zs }, lots: this.lots.slice().reverse(), mois: m, sansDate, derniers: [...new Set(der.reverse())].slice(0, 10), debut: this.debut(), finis: Object.keys(this.etat.finis).sort(), libre: this.mag.libre() };
  }
  regler(o) {
    const bon = (x) => /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(x || '');
    if (bon(o.debut)) this.etat.debut = o.debut;
    if (bon(o.mois)) { if (o.fini === false) delete this.etat.finis[o.mois]; else { this.etat.finis[o.mois] = Date.now(); if (o.avant) for (let k = this.debut(); k < o.mois; k = Depot.suivant(k)) this.etat.finis[k] = this.etat.finis[k] || Date.now(); } }
    if (o.supprimerZips) for (const z of this.zips()) fs.unlinkSync(z.f);
    if (o.relire) { this.refus.clear(); this.message = ''; } this.sauver();
  }
  static suivant(k) { const [a, m] = k.split('-').map(Number); return m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0'); }
  zips() { const d = path.join(this.dossier, RANGES); try { return fs.readdirSync(d).filter((n) => /\.zip$/i.test(n)).map((n) => { const f = path.join(d, n); return { f, s: fs.statSync(f).size }; }); } catch (e) { return []; } }

  // ---------- Le rangement ----------
  async lister() { // ce qui est posé, et ce qui ne bouge plus depuis un moment (une copie depuis l'ordinateur peut durer)
    const out = []; let copie = 0; const presents = new Set(), t = Date.now(), voir = async (rel) => {
      for (const d of await fsp.readdir(path.join(this.dossier, rel), { withFileTypes: true })) {
        const p = rel ? rel + '/' + d.name : d.name; if (IGNORE.test(d.name) || p === RANGES) continue; if (d.isDirectory()) { await voir(p); continue; } if (!d.isFile()) continue;
        if (PARTIEL.test(d.name)) { try { if (t - (await fsp.stat(path.join(this.dossier, p))).mtimeMs < 10 * 60e3) copie++; } catch (e) { /* téléchargement terminé entre-temps */ } continue; } if (/\.(json|txt|ini|html?)$/i.test(d.name)) continue; let s; try { s = await fsp.stat(path.join(this.dossier, p)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
        presents.add(p); const g = s.size + '|' + s.mtimeMs + '|' + s.ctimeMs, v = this.vus.get(p); if (!v || v.g !== g) { this.vus.set(p, { g, t }); this.refus.delete(p); copie++; continue; } if (this.refus.has(p)) continue; if (t - v.t < this.calme) { copie++; continue; }
        const z = /\.zip$/i.test(d.name); if (!z && !meta.type(d.name)) { this.refus.set(p, { r: 'ni photo, ni vidéo, ni .zip' }); continue; } if (!s.size) { this.refus.set(p, { r: 'fichier vide' }); continue; }
        out.push({ p, z, s: s.size, m: s.mtimeMs, g });
      }
    };
    await voir(''); for (const p of [...this.vus.keys()]) if (!presents.has(p)) { this.vus.delete(p); this.refus.delete(p); }
    this.copie = copie; return out.sort((a, b) => a.p.localeCompare(b.p, 'fr', { numeric: true }));
  }
  tic() {
    if (this.actif) return; this.actif = 'lecture';
    this.passer().catch((e) => { this.message = e.code === 'ENOSPC' ? 'Pas assez de place sur la Freebox : le rangement attend.' : 'Rangement interrompu (' + (e.code || e.message) + '). Il reprendra tout seul.'; console.error('Dépôt :', e.message); }).finally(() => { this.actif = false; this.pause = false; this.encours = null; });
  }
  async souffler() { while (this.occupe()) { this.pause = true; await dors(3000); } this.pause = false; while (this.ecran()) await dors(300); }
  async passer() {
    fs.mkdirSync(this.dossier, { recursive: true }); const l = await this.lister(); this.vider(); if (!l.length) return; this.actif = 'rangement'; this.message = ''; this.encours = { fait: 0, total: l.length, zip: '' };
    const T = { lot: [], albums: new Map(), sales: new Set(), bilans: new Map() }, tiges = new Set(l.filter((o) => !o.z && meta.type(o.p) === 'p').map((o) => tige(o.p)));
    try {
      for (const o of l) {
        await this.souffler(); const t0 = Date.now(), P = o.p.split('/'), nom = P.pop(), f = path.join(this.dossier, o.p);
        try {
          if (o.z) await this.archive(o, f, nom, P, T);
          else { await this.un(T, { nom, taille: o.s, flux: () => fs.createReadStream(f, { highWaterMark: 1 << 18 }), dossiers: P, date: o.m, album: P.length ? nomAlbum(P[0]) : '', lv: meta.type(nom) === 'v' && tiges.has(tige(o.p)), source: { f, o } }); }
        } catch (e) { if (GRAVES.includes(e.code)) throw e; this.refus.set(o.p, { r: e.clair ? e.message : 'fichier illisible' }); console.error('Dépôt : un fichier non rangé,', e.code || e.message); }
        this.encours.fait++; if (T.lot.length >= 20) this.solder(T); await dors(Math.min(2000, 10 + (Date.now() - t0) * 0.3)); // laisser le disque aux caméras
      }
    } finally { this.solder(T); const j = Date.now(); this.noter([...T.bilans].map(([a, b]) => ({ lot: Object.assign({ j, a }, b) }))); }
    this.vider();
  }
  async un(T, x) {
    if (this.mag.libre() < x.taille + this.reserve) throw Object.assign(new Error('plus assez de place'), { code: 'ENOSPC' });
    const tmp = path.join(this.mag.tmp, 'dep-' + process.pid + '-' + crypto.randomBytes(4).toString('hex')), h = crypto.createHash('sha256'); let n = 0, r;
    try {
      const out = await fsp.open(tmp, 'w'); try { for await (const b of await x.flux()) { h.update(b); await out.write(b); n += b.length; } await out.sync(); } finally { await out.close(); }
      if (n !== x.taille || (x.source && await creux(tmp, n))) throw Object.assign(new Error('copie incomplète, à reposer'), { clair: 1 });
      r = await this.mag.ranger(tmp, x.nom, { h: h.digest('hex'), q: 'depot', restaurer: true, lv: x.lv, dater: (m) => (m.t || meta.dateNom(x.nom) ? { t: m.t || meta.dateNom(x.nom) } : dater(m, x.nom, x.dossiers, x.date, T.lot.length)) });
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    const i = r.item, p = r.propre; let s = -1; try { s = fs.statSync(this.mag.chemin(p)).size; } catch (e) { /* vérifié juste après */ } if (s !== p.s) throw Object.assign(new Error('déjà connue, mais son fichier manque sur le disque'), { clair: 1 });
    if (p.lv && p.d > 4) { delete p.lv; this.mag.ecrire([p]); } // même nom qu'une photo, mais trop longue pour une Live Photo : c'est une vraie vidéo
    if (!i.m) this.minis.demander(i.id); if (x.album && !p.lv) this.classer(T, x.album, i);
    const b = T.bilans.get(x.album) || { n: 0, neuf: 0, de: Infinity, au: 0 }; if (!p.lv) { b.n++; if (r.nouveau) b.neuf++; if (!i.dn) { b.de = Math.min(b.de, i.t); b.au = Math.max(b.au, i.t); } T.bilans.set(x.album, b); }
    T.lot.push({ i: p.id, source: x.source });
  }
  async archive(o, f, nom, P, T) {
    let tout; try { tout = await zip.sommaire(f); } catch (e) { if (GRAVES.includes(e.code)) throw e; throw Object.assign(new Error('.zip incomplet ou illisible, à télécharger de nouveau'), { clair: 1 }); }
    tout.forEach((e) => { e.nom = nfc(e.nom); });
    if (tout.some((e) => /^takeout\//i.test(e.nom))) { const c = path.join(this.imports, nom); if (fs.existsSync(c)) throw Object.assign(new Error('export Google déjà présent dans « Import Google »'), { clair: 1 }); fs.renameSync(f, c); this.message = nom + ' est un export complet de Google : il est passé dans « Import Google ». Lance l\'import depuis sa page.'; return; }
    const med = tout.filter((e) => { const b = path.posix.basename(e.nom); return meta.type(b) && !b.startsWith('._') && e.us; }); if (!med.length) throw Object.assign(new Error('.zip sans photo ni vidéo'), { clair: 1 });
    const tiges = new Set(med.filter((e) => meta.type(e.nom) === 'p').map((e) => tige(e.nom))), noms = new Set(med.map((e) => tige(path.posix.basename(e.nom)))), az = albumZip(nom, noms); let rates = 0; Object.assign(this.encours, { zip: nom, zf: 0, zt: med.length });
    for (const e of med) {
      await this.souffler(); const t0 = Date.now(), D = e.nom.split('/'), b = D.pop(), a = (P.length && nomAlbum(P[0])) || (D.length && nomAlbum(D[D.length - 1])) || az;
      try { await this.un(T, { nom: b, taille: e.us, flux: () => zip.ouvrir(f, e), dossiers: [...P, nom.replace(/\.zip$/i, ''), ...D], date: Date.now(), album: a, lv: meta.type(b) === 'v' && tiges.has(tige(e.nom)) }); } catch (x) { if (GRAVES.includes(x.code)) throw x; rates++; console.error('Dépôt : un fichier du .zip non rangé,', x.message); }
      this.encours.zf++; if (T.lot.length >= 20) this.solder(T); await dors(Math.min(2000, 10 + (Date.now() - t0) * 0.3));
    }
    this.solder(T); this.encours.zip = ''; if (rates) throw Object.assign(new Error(rates + ' sur ' + med.length + ' non rangés, .zip à télécharger de nouveau'), { clair: 1 });
    const d = path.join(this.dossier, RANGES); fs.mkdirSync(d, { recursive: true }); let c = path.join(d, nom); for (let k = 2; fs.existsSync(c); k++) c = path.join(d, nom.replace(/\.zip$/i, '') + ' (' + k + ').zip'); fs.renameSync(f, c); this.apres(P);
  }
  classer(T, nom, i) {
    let a = this.mag.albums.get(T.albums.get(nom)); if (!a || a.z) { const k = nu(nom); a = this.mag.albumNomme(nom) || [...this.mag.albums.values()].find((x) => !x.z && (x.nom === nom || (k && nu(x.nom) === k))); if (!a) { a = this.mag.album(nom); this.mag.ecrire([a]); } T.albums.set(nom, a.id); }
    if (!a.ids.includes(i.id)) { a.ids.push(i.id); T.sales.add(a); }
  }
  solder(T) { // dans l'ordre : l'album, le repère, et seulement ensuite le fichier du dépôt
    if (T.sales.size) { const s = [...T.sales]; T.sales.clear(); this.mag.ecrire(s); } const l = T.lot.splice(0), j = Date.now(); this.noter(l.map((x) => ({ i: x.i, j })));
    for (const { source: s } of l) { if (!s) continue; try { const q = fs.statSync(s.f); if (q.size === s.o.s && q.mtimeMs === s.o.m) { fs.unlinkSync(s.f); this.vus.delete(s.o.p); this.apres(s.o.p.split('/').slice(0, -1)); } } catch (e) { if (e.code !== 'ENOENT') { this.refus.set(s.o.p, { r: 'rangée, mais impossible à retirer du dépôt' }); console.error('Dépôt :', e.message); } } }
  }
  apres(P) { for (let k = P.length; k > 0; k--) this.videsApres.set(P.slice(0, k).join('/'), Date.now()); }
  vider() { // les dossiers dont tout a été rangé disparaissent, s'ils sont restés vides dix minutes
    for (const [d, t] of [...this.videsApres].sort((a, b) => b[0].length - a[0].length)) { if (Date.now() - t < 10 * 60e3) continue; this.videsApres.delete(d); try { fs.rmdirSync(path.join(this.dossier, d)); } catch (e) { /* pas vide, ou déjà parti */ } }
  }
}
module.exports = { Depot, nomAlbum, albumZip };
