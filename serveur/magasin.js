// Le catalogue : une ligne JSON par changement, gardée sur le disque de la Freebox et relue au démarrage.
// Les photos restent de simples fichiers rangés par année et par mois : lisibles sans cette appli.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const meta = require('./meta'), lieux = require('./lieux'), { Versions } = require('./versions');

const nu = (s) => String(s).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, ''); // « 2010/08 Mer » et « 2010-08 - Mer » : même nom
// Les dates des noms d'albums toujours avec des barres : « 2015-07 - Mer » devient « 2015/07 - Mer ». Le tiret avant le titre reste. (la même règle est dans l'appli, albums.js)
const barres = (n) => String(n).replace(/(^|[^\d\/_.–-])((?:19|20)\d\d)[-–_.\/]([01]?\d)(?:[-–_.\/]([0-3]?\d))?(?!\d)(?![-–_.\/]\d)/g, (t, x, a, m, j) => (+m < 1 || +m > 12 || (j !== undefined && !+j) || +j > 31 ? t : x + a + '/' + m + (j ? '/' + j : ''))).replace(/(^|[^\d\/_.–-])(?:([0-3]?\d)[-–_.\/])?([01]?\d)[-–_.\/]((?:19|20)\d\d)(?!\d)(?![-–_.\/]\d)/g, (t, x, j, m, a) => (+m < 1 || +m > 12 || (j !== undefined && !+j) || +j > 31 ? t : x + (j ? j + '/' : '') + m + '/' + a));

// Les noms d'albums toujours sous la forme « Année/Mois - Titre » : « 12/2031 - Bal », « 2031-12 Bal » et « Bal 12/2031 » deviennent « 2031/12 - Bal ». Sans mois dans le nom, l'année seule reste.
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const forme = (nom) => {
  const n = barres(String(nom).normalize('NFC')).replace(/\s+/g, ' ').trim(), s = [...n].map((c) => c.normalize('NFD')[0]).join('').toLowerCase(); let r;
  const ecrit = (a, m, t) => { t = t.replace(/^[\s\-–—_:,]+/, '').replace(/[\s\-–—_:,]+$/, ''); return a + (m ? '/' + String(+m).padStart(2, '0') : '') + (t ? ' - ' + t : ''); }, bon = (m) => +m >= 1 && +m <= 12;
  if ((n.match(/(19|20)\d\d\/\d|\d\/(19|20)\d\d/g) || []).length > 1) return n; // « du … au … » : laissé tel quel
  if ((r = /^((?:19|20)\d\d)\/(\d\d?)(?:\/\d\d?)?(?![\d\/])(.*)$/.exec(n))) return bon(r[2]) ? ecrit(r[1], r[2], r[3]) : n;
  if ((r = /^(?:\d\d?\/)?(\d\d?)\/((?:19|20)\d\d)(?![\d\/])(.*)$/.exec(n))) return bon(r[1]) ? ecrit(r[2], r[1], r[3]) : n;
  if ((r = new RegExp('^(?:\\d\\d? )?(' + MOIS.join('|') + ') ((?:19|20)\\d\\d)(?!\\d)').exec(s))) return ecrit(r[2], MOIS.indexOf(r[1]) + 1, n.slice(r[0].length));
  if ((r = /^(.*?)[\s(–-]+(?:\d\d?\/)?(\d\d?)\/((?:19|20)\d\d)\)?$/.exec(n)) && bon(r[2])) return ecrit(r[3], r[2], r[1]);
  if ((r = /^(.*?)[\s(–-]+((?:19|20)\d\d)\/(\d\d?)(?:\/\d\d?)?\)?$/.exec(n)) && bon(r[3])) return ecrit(r[2], r[3], r[1]);
  if ((r = /^((?:19|20)\d\d)(?![-–_.\/]?\d)(.*)$/.exec(n))) return ecrit(r[1], 0, r[2]);
  return n;
};
const AVEC_MOIS = /^(19|20)\d\d\/\d\d( - |$)/, VAGUE = /\b(divers|vrac|administratif|documents?|papiers|a trier)\b/, cleAlbum = (n) => nu(forme(n));
// Le mois manque : pris dans les photos si toutes ont une date sûre, du même mois, et de l'année du nom. Sinon rien n'est inventé.
// Pas sûres : estimées, déplacées en bloc, ou à midi pile (date donnée à la main ou lue dans un nom de dossier).
const moisPhotos = (nom, l) => {
  if (!l.length || AVEC_MOIS.test(nom) || VAGUE.test(nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) || /\d\/\d/.test(nom)) return nom;
  const m = new Set(); for (const i of l) { if (i.dn || i.es || i.t === meta.SANS_DATE || i.t % 864e5 === 432e5) return nom; m.add(new Date(i.t).toISOString().slice(0, 7)); if (m.size > 1) return nom; }
  const [q] = m, an = /(?:^|\D)((?:19|20)\d\d)(?!\d)/.exec(nom); if (an && an[1] !== q.slice(0, 4)) return nom; return q.replace('-', '/') + ' - ' + nom.replace(/^(19|20)\d\d( - |$)/, '').trim();
};

class Magasin {
  constructor(racine) {
    this.racine = racine; this.prive = path.join(racine, '.synchro');
    this.tmp = path.join(this.prive, 'tmp'); this.mini = path.join(this.prive, 'mini'); this.fichier = path.join(this.prive, 'catalogue.jsonl');
    this.items = new Map(); this.albums = new Map(); this.rev = 0; this.fond = 0; this.noms = new Map(); this.verrou = Promise.resolve();
    [this.prive, this.tmp, this.mini, path.join(racine, 'Photos'), path.join(racine, 'Corbeille')].forEach((d) => fs.mkdirSync(d, { recursive: true }));
    this.charger(); this.versions = new Versions(this);
  }
  charger() {
    let t = ''; try { t = fs.readFileSync(this.fichier, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    let lignes = 0;
    for (let a = 0; a < t.length;) {
      let b = t.indexOf('\n', a); if (b < 0) b = t.length;
      const l = t.slice(a, b); a = b + 1; if (!l) continue; lignes++;
      let o; try { o = JSON.parse(l); } catch (e) { continue; } // dernière ligne coupée par une panne de courant
      if (o.alb) this.albums.set(o.alb.id, o.alb); else if (o.id) this.items.set(o.id, o);
      const r = (o.alb || o).r || 0; if (r > this.rev) this.rev = r;
    }
    t = null;
    const utile = this.items.size + this.albums.size;
    if (lignes > utile * 1.5 + 100) { // réécriture au propre, sans jamais laisser un fichier à moitié écrit
      const n = this.fichier + '.neuf', fd = fs.openSync(n, 'w');
      for (const a of this.albums.values()) fs.writeSync(fd, JSON.stringify({ alb: a }) + '\n');
      let buf = ''; for (const i of this.items.values()) { buf += JSON.stringify(i) + '\n'; if (buf.length > 1 << 20) { fs.writeSync(fd, buf); buf = ''; } }
      fs.writeSync(fd, buf); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(n, this.fichier);
    } else if (lignes && fs.statSync(this.fichier).size) { // repartir sur une ligne propre
      const fd = fs.openSync(this.fichier, 'r'), b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, fs.fstatSync(fd).size - 1); fs.closeSync(fd);
      if (b[0] !== 10) fs.appendFileSync(this.fichier, '\n');
    }
    for (const i of this.items.values()) this.indexer(i);
  }
  indexer(i) { for (const n of [i.n, i.tn]) { if (!n) continue; const k = Magasin.cle(n), l = this.noms.get(k); if (!l) this.noms.set(k, [i.id]); else if (!l.includes(i.id)) l.push(i.id); } }
  static cle(n) { return String(n).normalize('NFC').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, ''); }
  ecrire(objs, vignette) { // objets déjà modifiés : nouvelle révision, puis écriture en une fois
    if (!objs.length) return; if (!vignette) this.fond++; // « fond » : change quand le contenu change, pas pour une vignette
    let s = ''; objs.forEach((o) => { o.r = ++this.rev; s += JSON.stringify(o.ids !== undefined || o.album ? { alb: o } : o) + '\n'; });
    fs.appendFileSync(this.fichier, s);
  }
  sauvegarder() { // une copie du catalogue par jour, 7 gardées
    try {
      if (!fs.existsSync(this.fichier)) return;
      const c = path.join(this.prive, 'copie-' + new Date().toISOString().slice(0, 10) + '.jsonl'); if (!fs.existsSync(c)) fs.copyFileSync(this.fichier, c);
      fs.readdirSync(this.prive).filter((n) => /^copie-.*\.jsonl$/.test(n)).sort().slice(0, -7).forEach((n) => fs.unlinkSync(path.join(this.prive, n)));
    } catch (e) { console.error('Copie du catalogue impossible :', e.message); }
  }
  chemin(i) { return path.join(this.racine, i.p); }
  miniature(id, t) { return path.join(this.mini, id.slice(0, 2), id + '-' + t + '.jpg'); }
  libre() { const s = fs.statfsSync(this.racine); return s.bavail * s.bsize; }

  // Le raccourci demande : « cette photo est-elle déjà là ? » Répondre oui à tort la ferait perdre ; répondre non à tort ne coûte qu'un envoi de trop,
  // reconnu ensuite à son contenu. Donc oui dans deux cas seulement :
  // 1. le raccourci l'a déjà envoyée avec ce nom et cette date (« cle »). Si plusieurs photos ont les mêmes, « rang » dit la combientième c'est.
  // 2. son nom est numéroté (IMG_1234) et l'heure est la même, à quelques secondes près, ou décalée d'un fuseau horaire.
  dejaRaccourci(nom, { cle, t, precise, rang }) {
    const k = Magasin.cle(nom), l = (this.noms.get(k) || []).map((id) => this.items.get(id)).filter(Boolean), traces = cle ? l.filter((i) => (i.rk || []).includes(cle)) : [];
    if (traces.length) return traces.length >= (rang || 1);
    if (!/\d{4}|[0-9a-f]{8}-/.test(k) || !t || rang > 1) return false; const marge = precise ? 5000 : 59000;
    return l.some((i) => { const e = Math.abs(i.t - t), q = e % 900e3; return !i.dn && (e <= marge || (e <= 14 * 3600e3 && Math.min(q, 900e3 - q) <= (precise ? 2000 : 59000))); });
  }
  // déjà sauvegardée ? même nom et même taille
  connue(nom, { taille } = {}) {
    return (this.noms.get(Magasin.cle(nom)) || []).map((id) => this.items.get(id)).find((i) => i && taille && (i.s === taille || i.so === taille)) || null;
  }
  // Rend « item » (la photo affichée), « propre » (la fiche de ce fichier précis, parfois une version cachée) et « nouveau ».
  // Range un fichier déjà copié dans .synchro/tmp. « q » : provenance ; « sup » : ce que l'on sait déjà (export Google).
  ranger(tmp, nom, sup) { const p = this.verrou.then(() => this._ranger(tmp, nom, sup || {})); this.verrou = p.catch(() => {}); return p; }
  async _ranger(tmp, nom, sup) {
    nom = path.basename(String(nom).normalize('NFC').replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').slice(-120) || 'photo.jpg';
    const k = meta.type(nom); if (!k) { fs.rmSync(tmp, { force: true }); throw Object.assign(new Error('type de fichier non géré'), { code: 415 }); }
    const s = fs.statSync(tmp).size; if (!s) { fs.rmSync(tmp, { force: true }); throw Object.assign(new Error('fichier vide'), { code: 400 }); }
    const h = sup.h || await hacher(tmp), id = h.slice(0, 20);
    let i = this.items.get(id);
    if (i && !i.z) { // déjà là
      fs.rmSync(tmp, { force: true }); let ch = false;
      if (i.x && sup.restaurer) { this.sortir(i); ch = true; }
      if ((i.la === undefined || i.le) && sup.la !== undefined) { this.lieu(i, sup.la, sup.lo); ch = true; }
      if (i.dn && sup.t) { i.t = sup.t; delete i.dn; ch = true; }
      if (sup.rk && !(i.rk || []).includes(sup.rk)) { i.rk = [...(i.rk || []), sup.rk].slice(-5); if (Magasin.cle(nom) !== Magasin.cle(i.n) && !i.tn) { i.tn = nom; this.indexer(i); } ch = true; }
      if (i.lv && !sup.lv) { delete i.lv; ch = true; }
      const pr = this.versions.principale(i), e = ch ? [i] : []; if (pr !== i) { if (this.versions.completer(pr, i)) e.push(pr); }
      if (sup.restaurer) [pr, ...this.versions.autres(pr)].forEach((x) => { if (x.x) { this.sortir(x); if (!e.includes(x)) e.push(x); } });
      if (e.length) this.ecrire(e);
      return { item: pr, propre: i, nouveau: false };
    }
    const m = await meta.lire(tmp, nom), it = { id, n: nom, k, s, q: sup.q || 'appli' };
    const da = sup.dater && sup.dater(m); let t = da ? da.t : (m.fa && sup.q === 'raccourci' && sup.t) || m.t || sup.t || meta.dateNom(nom); if (da && da.dn) it.dn = 1; if (!t) { t = sup.tf || (sup.q === 'google' ? meta.SANS_DATE : meta.murale(Date.now())); it.dn = 1; } // date incertaine
    it.t = t; if (m.d) it.d = m.d; if (m.ap) it.ap = m.ap;
    const g = m.la !== undefined ? m : sup; if (g.la !== undefined) this.lieu(it, g.la, g.lo);
    if (sup.titre && Magasin.cle(sup.titre) !== Magasin.cle(nom)) it.tn = String(sup.titre).slice(0, 200);
    if (sup.rk) it.rk = [sup.rk];
    if (sup.ds) it.ds = String(sup.ds).slice(0, 2000); if (sup.f) it.f = 1; if (sup.lv) it.lv = 1;
    const d = new Date(t), an = String(d.getUTCFullYear()), mo = an + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
    it.p = await this.placer(tmp, t === meta.SANS_DATE ? path.join('Photos', 'Sans date') : path.join('Photos', an, mo), nom, s, h);
    this.items.set(id, it); this.indexer(it); this.ecrire([it]);
    try {
      const d = await this.versions.chercher(it, [nom, it.tn].filter(Boolean).map(Magasin.cle));
      if (d && this.items.get(d.i.id) === d.i && !d.i.x && !d.i.z && !d.i.vd && !it.x && !it.z) { this.ecrire(this.versions.reunir(d.mieux ? it : d.i, d.mieux ? d.i : it)); return { item: d.mieux ? it : d.i, propre: it, nouveau: !!d.mieux, version: true }; }
    } catch (e) { console.error('Versions :', e.message); } // en cas de souci, les deux photos restent affichées
    return { item: it, propre: it, nouveau: true };
  }
  // « main » : nom choisi par la personne, gardé tel quel ; le nom calculé reste à côté, pour la recherche
  lieu(i, la, lo, nom, main) {
    lieux.CHAMPS.forEach((k) => { if (!main || k !== 'c') delete i[k]; }); i.la = la; i.lo = lo; const l = lieux.chercher(la, lo); if (main && nom) { this.baptiser(i, nom, main.c, l); if (main.pa) i.pa = 1; } else this.nommer(i, (nom && lieux.nommee(nom, la, lo)) || l);
  }
  nommer(i, l) { ['v', 'c', 'vr', 'vc', 'vp'].forEach((k) => { if (l && l[k]) i[k] = l[k]; else delete i[k]; }); }
  baptiser(i, nom, c, l = lieux.chercher(i.la, i.lo)) { const n = String(nom).replace(/\s+/g, ' ').trim().slice(0, 100); this.nommer(i, l); delete i.nv; if (!n) return; if (i.le) i.le = 4; const base = i.v; delete i.vp; i.v = n; i.nv = 1; if (c) i.c = c; if (base && base !== n && !i.vc) i.vc = base; if (i.vc === n) delete i.vc; if (i.vr === n) delete i.vr; }
  async placer(tmp, dos, nom, s, h) {
    fs.mkdirSync(path.join(this.racine, dos), { recursive: true });
    const e = path.extname(nom), b = nom.slice(0, nom.length - e.length);
    for (let k = 1; ; k++) {
      const p = path.join(dos, k === 1 ? nom : b + ' (' + k + ')' + e), f = path.join(this.racine, p);
      let st = null; try { st = fs.statSync(f); } catch (x) { if (x.code !== 'ENOENT') throw x; }
      if (!st) { fs.renameSync(tmp, f); return p; }
      if (h && st.size === s && !this.occupe(p) && await hacher(f) === h) { fs.rmSync(tmp, { force: true }); return p; } // rangée juste avant une coupure
    }
  }
  occupe(p) { for (const i of this.items.values()) if (i.p === p && !i.z) return true; return false; }
  jeter(i) { if (i.x || i.z) return; const n = path.join('Corbeille', i.id + '-' + path.basename(i.p)); fs.renameSync(this.chemin(i), path.join(this.racine, n)); i.o = i.p; i.p = n; i.x = Date.now(); }
  sortir(i) {
    if (!i.x || i.z) return;
    const dos = path.dirname(i.o), e = path.extname(i.o), b = path.basename(i.o, e); fs.mkdirSync(path.join(this.racine, dos), { recursive: true });
    let p = i.o; for (let k = 2; fs.existsSync(path.join(this.racine, p)); k++) p = path.join(dos, b + ' (' + k + ')' + e);
    fs.renameSync(this.chemin(i), path.join(this.racine, p)); i.p = p; delete i.x; delete i.o;
  }
  // copies retouchées d'une photo, faites à partir de l'original : elles se refont à la demande. « sauf » : la retouche en cours
  oublierRetouches(id, sauf) { const d = path.join(this.mini, id.slice(0, 2)); let l; try { l = fs.readdirSync(d); } catch (e) { return; } for (const n of l) if (/^[smo]-r[0-9]/.test(n.slice(21)) && n.startsWith(id + '-') && !(sauf && n.slice(24).startsWith(sauf))) fs.rmSync(path.join(d, n), { force: true }); }
  effacer(i) { // seulement depuis la corbeille ; on garde le nom et la date pour ne pas la renvoyer la nuit suivante
    if (!i.x || i.z) return;
    fs.rmSync(this.chemin(i), { force: true }); if (i.og) fs.rmSync(path.join(this.racine, i.og.p), { force: true }); ['s', 'm', ...[90, 180, 270].flatMap((r) => ['s-' + r, 'm-' + r, 'o-' + r])].forEach((t) => fs.rmSync(this.miniature(i.id, t), { force: true })); this.oublierRetouches(i.id); fs.rmSync(path.join(this.prive, 'apercus', i.id.slice(0, 2), i.id + '.jpg'), { force: true });
    if (this.paquet) this.paquet.oublier(i.id); i.z = 1; [...lieux.CHAMPS, 'ds', 'f', 'o', 'p', 'm', 'ap', 'vd', 'tn', 'sv', 'mp', 'ro', 're', 'vl', 'va', 'og', 'h', 'sb', 'ls'].forEach((k) => delete i[k]);
  }
  // noms harmonisés ; l'ancien reste dans « av » pour pouvoir y revenir, et pour reconnaître l'album. « libre » : nom voulu tel quel. « mo » : nom d'avant le mois pris dans les photos
  harmoniser(un) {
    const faits = [], pris = new Set(); for (const a of this.albums.values()) if (!a.z) pris.add(nu(a.nom));
    for (const a of un ? [un] : this.albums.values()) {
      if (a.z || a.libre) continue; const base = forme(a.mo || a.nom), n = (moisPhotos(base, a.ids.map((x) => this.items.get(x)).filter((i) => i && !i.z && !i.x)) || base).slice(0, 100); if (n === a.nom || (nu(n) !== nu(a.nom) && pris.has(nu(n)))) continue;
      if (!a.av) a.av = a.nom; if (n === base) delete a.mo; else a.mo = base; pris.delete(nu(a.nom)); pris.add(nu(n)); a.nom = n; faits.push(a);
    }
    if (!un && faits.length) this.ecrire(faits); return faits.length;
  }
  renommer(a, nom, libre) { const n = (libre ? String(nom) : forme(nom)).trim().slice(0, 100); if (!n) return; if (n !== a.nom && !a.av) a.av = a.nom; a.nom = n; a.auto = 0; delete a.mo; if (libre) a.libre = 1; else delete a.libre; }
  albumNomme(nom) { const k = cleAlbum(nom); if (k.length < 3) return null; const l = [...this.albums.values()].filter((a) => !a.z); return l.find((a) => cleAlbum(a.nom) === k) || l.find((a) => a.av && cleAlbum(a.av) === k) || l.find((a) => (a.re || []).some((x) => cleAlbum(x.nom) === k || (x.av && cleAlbum(x.av) === k))) || null; }
  // l'album « b » entre dans « a », sans doublon. Il est gardé de côté, avec les photos qu'il apporte, pour pouvoir les séparer de nouveau
  reunir(a, b) { const s = new Set(a.ids), aj = []; b.ids.forEach((x) => { const i = this.items.get(x); if (!i || i.z) return; const id = this.versions.principale(i).id; if (!s.has(id)) { s.add(id); aj.push(id); } }); const { pf, r, ...reste } = b; if (!a.couv) { const l = a.ids.map((x) => this.items.get(x)).filter((i) => i && !i.x && !i.z).sort((x, y) => x.t - y.t)[0]; if (l) a.couv = l.id; } a.re = [...(a.re || []), { ...reste, ids: [...b.ids], aj }]; a.ids = [...s]; b.z = 1; b.ids = []; b.dans = a.id; delete b.re; delete b.pf; }
  separerAlbum(a, id) { const x = (a.re || []).find((y) => y.id === id), b = this.albums.get(id); if (!x || !b) return null; const { aj, ...av } = x, s = new Set(aj); a.ids = a.ids.filter((y) => !s.has(y)); a.re = a.re.filter((y) => y !== x); if (!a.re.length) delete a.re; delete b.z; delete b.dans; Object.assign(b, av); return b; }
  suivre(id) { let a = this.albums.get(id); for (let k = 0; a && a.z && a.dans && k < 20; k++) a = this.albums.get(a.dans); return a; } // un album réuni à un autre mène à celui-ci
  album(nom) { const a = { album: 1, id: 'a' + crypto.randomBytes(6).toString('hex'), nom: forme(nom).slice(0, 100) || 'Sans titre', ids: [], cree: Date.now() }; this.albums.set(a.id, a); return a; }
}
function hacher(f) { return new Promise((ok, ko) => { const h = crypto.createHash('sha256'); fs.createReadStream(f, { highWaterMark: 1 << 18 }).on('data', (b) => h.update(b)).on('error', ko).on('end', () => ok(h.digest('hex'))); }); }
module.exports = { barres, forme, moisPhotos, cleAlbum, Magasin, hacher, nu };
