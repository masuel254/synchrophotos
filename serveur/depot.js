// « Depot Google » : un dossier de la Freebox où l'on pose, petit à petit, les photos téléchargées à la main depuis Google Photos.
// Photos en vrac, dossiers (un dossier = un album) ou .zip de Google : tout est rangé, puis retiré du dépôt. Dossier vide = tout est rangé.
// Un fichier n'est retiré du dépôt qu'une fois sa copie écrite, relue dans le catalogue et présente sur le disque à la bonne taille.
// L'appli ne peut pas voir ce qui reste chez Google : elle montre ce qui a été déposé, et c'est le propriétaire qui dit quand un mois est terminé.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto');
const zip = require('./zip'), meta = require('./meta'), { horsAlbum } = require('./takeout'), { dater } = require('./reprise'), dates = require('./dates'), { IGNORE, nu } = require('./comparer'), { Magasin } = require('./magasin');
const dors = (n) => new Promise((r) => setTimeout(r, n)), GRAVES = ['ENOSPC', 'EIO', 'EROFS', 'ENOTCONN', 'ESTALE'], RANGES = 'Zip ranges';
const PARTIEL = /\.(crdownload|part|partial|tmp|download|opdownload)$/i, APPAREIL = /^(img|dsc|dscn|dscf|pxl|vid|mvi|gopr|mov|p\d{7})[-_ ]?\d+/i;
const nfc = (s) => String(s).normalize('NFC'), tige = (n) => n.slice(0, n.length - path.extname(n).length).toLowerCase(), mois = (t) => new Date(t).toISOString().slice(0, 7);
const MOIS = 'janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre';
// Un dossier qui n'est qu'une date ou un nom passe-partout (« 2015 », « 2015-08 », « Août 2015 », « Nouveau dossier ») ne devient pas un album.
function nomAlbum(d) {
  const n = nfc(d).trim(), s = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!n || horsAlbum(n) || /^(19|20)\d\d([-_. ][01]?\d)?$/.test(s) || new RegExp('^([01]?\\d[-_. ]+)?(' + MOIS + ')([-_. ]+(19|20)\\d\\d)?$').test(s) || new RegExp('^(19|20)\\d\\d[-_. ]+(' + MOIS + ')$').test(s)) return '';
  if (/^(nouveau dossier|new folder|google|telechargements?|downloads?|images?|photos?|google photos|depot|divers|vrac)([-_ ]*\(?\d+\)?)*$/.test(s) || /^(photos?|images?|zip)?[-_ ]*\d{1,3}[-_ ]*(bis|ter)?([-_ ]*\(?\d{1,3}\)?)?$/.test(s)) return ''; return n; // « Photos-025bis », « 26 »
}
// Google nomme ses .zip « Photos-001.zip » pour une sélection et « Nom de l'album-001.zip » pour un album
function albumZip(nom, dedans) {
  const n = nfc(nom).replace(/\.zip$/i, '').replace(/ ?\(\d+\)$/, '').replace(/-\d{3}$/, '').replace(/-\d{8}T\d{6}Z(-\d+)?$/, '').trim();
  return APPAREIL.test(n) || dedans.has(n.toLowerCase()) ? '' : nomAlbum(n);
}

// copie depuis l'ordinateur coupée en route : le fichier a la bonne taille, mais sa fin n'est que du vide
async function creux(f, n) { const T = 1 << 18; if (n < 4 * T) return false; const fh = await fsp.open(f, 'r'); try { const b = Buffer.alloc(T), { bytesRead } = await fh.read(b, 0, T, n - T); return bytesRead === T && b.every((v) => v === 0); } finally { await fh.close(); } }

// la date où s'arrête un dépôt, sans se laisser tromper par quelques photos égarées bien plus tard (appareil mal réglé)
function derniere(l) { const t = l.slice().sort((a, b) => b - a); let k = 0; for (let n = 1; n < t.length && n <= t.length * 0.03; n++) if (t[n - 1] - t[n] > 60 * 864e5) k = n; return t[k] || 0; }
// les photos d'un même dépôt, par périodes séparées de plus de 60 jours sans rien, la plus fournie d'abord : un appareil mal réglé se voit là
function periodes(l) {
  const s = l.slice().sort((a, b) => a.t - b.t), P = []; s.forEach((i, k) => { if (!k || i.t - s[k - 1].t > 60 * 864e5) P.push([]); P[P.length - 1].push(i.id); }); return P.sort((a, b) => b.length - a.length);
}
// Vidéo du même nom qu'une photo : cachée derrière elle seulement si c'est sûrement une Live Photo (elles existent depuis septembre 2015 et durent 3 secondes). Au moindre doute, elle s'affiche.
const live = (i) => !i.dn && i.t >= Date.UTC(2015, 8, 1) && i.d > 0 && i.d <= 4;
const DEPOTS = Date.UTC(2026, 11, 23); // le dépôt n'existait pas avant
const cleZip = (n, s) => nfc(n) + '|' + s.size + '|' + Math.round(s.mtimeMs / 1000);
class Depot {
  constructor(mag, minis, { reserve, occupe, ecran, imports, calme = 45e3 }) {
    Object.assign(this, { mag, minis, reserve, occupe, ecran, imports, calme }); this.dossier = path.join(mag.racine, 'Depot Google'); fs.mkdirSync(this.dossier, { recursive: true });
    this.journal = path.join(mag.prive, 'depot.jsonl'); this.etatF = path.join(mag.prive, 'depot-etat.json');
    this.poses = new Map(); this.lots = []; this.zipsFaits = new Map(); this.vus = new Map(); this.refus = new Map(); this.videsApres = new Map(); this.actif = false; this.pause = false; this.encours = null; this.copie = 0; this.message = ''; this.recents = []; this.vuA = 0;
    this.etat = { debut: '', finis: {} }; try { Object.assign(this.etat, JSON.parse(fs.readFileSync(this.etatF, 'utf8'))); } catch (e) { /* jamais servi */ }
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { /* jamais servi */ } t.split('\n').forEach((l) => { try { this.appliquer(JSON.parse(l)); } catch (e) { /* ligne coupée par une panne */ } });
    if (t && !t.endsWith('\n')) fs.appendFileSync(this.journal, '\n');
    this.reparer(); this.dater();
  }
  reparer() { // vidéos cachées à tort par les versions 0.1.24 et 0.1.25
    const l = [...this.mag.items.values()].filter((i) => i.q === 'depot' && i.lv && !i.z && !live(i));
    for (const i of l) { delete i.lv; if (i.dn) { const v = (this.mag.noms.get(Magasin.cle(i.n)) || []).map((x) => this.mag.items.get(x)).find((x) => x && x.k === 'p' && !x.z && !x.dn); if (v) i.t = v.t + 1000; } } this.mag.ecrire(l);
  }
  dater() { // les versions d'avant la 0.1.27 donnaient la date du dépôt aux photos sans date (une seule fois ; une date corrigée à la main n'est plus « dn »)
    if (this.etat.sansDate) return; const l = [...this.mag.items.values()].filter((i) => i.q === 'depot' && i.dn && !i.z && i.t >= DEPOTS);
    for (const i of l) i.t = meta.SANS_DATE; this.mag.ecrire(l); this.etat.sansDate = l.length ? 'a-chercher' : 'fait'; this.sauver();
  }
  // la même photo est peut-être déjà là avec sa date : on la lui donne
  async retrouver(i) {
    try { const j = await this.mag.versions.jumelle(i); if (!j || !i.dn || i.z) return; i.t = j.t; if (!j.dn) delete i.dn; this.mag.ecrire([i]); } catch (e) { console.error('Dépôt : date non retrouvée,', e.message); }
  }
  async rattraper() { for (const i of [...this.mag.items.values()]) if (i.q === 'depot' && i.dn && !i.z && i.t === meta.SANS_DATE) { await this.souffler(); await this.retrouver(i); } this.etat.sansDate = 'fait'; this.sauver(); }
  // photos sans date : estimée d'après leurs voisines, .zip par .zip, dans l'ordre où elles ont été rangées (dates.js)
  async estimer() {
    const r = await dates.poser(this.mag, this.suites(), () => this.souffler()); this.etat.dates = 1; this.sauver(); if (r.retrouvees + r.estimees + r.periode) console.log('Dates : ' + JSON.stringify(r));
  }
  // la période du .zip d'où viennent ces photos : un indice quand l'appareil était mal réglé (la date de Google a pu être corrigée là-bas)
  periode(ids) {
    const v = new Set(ids); let m = null, n = 0; for (const s of this.suites()) { const k = s.filter((x) => v.has(x)).length; if (k > n) { n = k; m = s; } } if (n < ids.length / 2 || !m) return { n: 0 };
    const t = m.filter((x) => !v.has(x)).map((x) => this.mag.items.get(x)).filter((i) => i && !i.z && !i.dn).map((i) => i.t).sort((a, b) => a - b); return t.length < 20 ? { n: 0 } : { n, de: t[Math.floor(t.length * 0.1)], au: t[Math.floor(t.length * 0.9)] };
  }
  suites() { // les photos déposées, .zip par .zip
    const suites = [[]]; let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { /* jamais servi */ }
    for (const l of t.split('\n')) { let o; try { o = JSON.parse(l); } catch (e) { continue; } if (o.i) suites[suites.length - 1].push(o.i); else if (suites[suites.length - 1].length) suites.push([]); }
    return suites.map((s) => { const vus = new Set(); return s.reverse().filter((x) => !vus.has(x) && vus.add(x)).reverse(); }); // .zip repris après une coupure : le dernier passage est complet
  }
  // ce que contenait chaque dépôt, d'après le journal : { z: nom du .zip, j: heure de fin, ids, lots }
  contenus() {
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { return []; } if (this.lus && this.lus.n === t.length) return this.lus.l; const l = []; let ids = new Set();
    for (const x of t.split('\n')) {
      let o; try { o = JSON.parse(x); } catch (e) { continue; } const d = l[l.length - 1];
      if (o.i) ids.add(o.i); else if (o.lot) { if (d && d.j === o.lot.j && !ids.size) d.lots.push(o.lot); else { l.push({ z: o.lot.z || '', j: o.lot.j, ids: [...ids], lots: [o.lot], ig: 0 }); ids = new Set(); } } else if (o.zip && d) d.ig = o.ig || 0;
    }
    this.lus = { n: t.length, l }; return l;
  }
  static etat(i) { return i.z ? 'effacee' : i.x ? 'corbeille' : i.vd ? 'version' : i.lv ? 'live' : 'affichee'; }
  contenu(j) {
    const d = this.contenus().find((x) => x.j === j); if (!d) return null; const N = { affichee: 0, version: 0, live: 0, corbeille: 0, effacee: 0 }, ids = new Set();
    for (const x of d.ids) { const i = this.mag.items.get(x); if (!i) continue; const e = Depot.etat(i); N[e]++; if (e === 'affichee') ids.add(i.id); else if (e === 'version') ids.add(this.mag.versions.principale(i).id); }
    const s = (k) => d.lots.reduce((a, l) => a + (l[k] || 0), 0); return { z: d.z, j: d.j, n: s('n'), neuf: s('neuf'), live: s('lv'), versions: N.version, corbeille: N.corbeille, effacees: N.effacee, ignores: d.ig, ids: [...ids], periodes: this.periodes([...ids]) };
  }
  periodes(ids) { return periodes(ids.map((x) => this.mag.items.get(x)).filter((i) => i && !i.x && !i.z && !i.vd && !i.lv && i.t !== meta.SANS_DATE)); }
  // pour chaque dépôt récent, le nombre de photos rangées ailleurs que dans sa période principale
  ecarts() {
    const c = this.contenus(), k = c.length + '|' + this.mag.rev; if (!this.ec || this.ec.k !== k) this.ec = { k, m: new Map(c.slice(-12).map((d) => [d.j, this.periodes(d.ids).slice(1).reduce((s, p) => s + p.length, 0)])) }; return this.ec.m;
  }
  // cherche un nom de fichier partout, photos cachées et corbeille comprises
  fichiers(q) {
    const lettres = (s) => nfc(s).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, ''), sans = (n) => (meta.type(n) ? n.slice(0, n.length - path.extname(n).length) : n), k = lettres(sans(String(q || '').trim())); if (k.length < 3) return { n: 0, liste: [] };
    const l = [...this.mag.items.values()].filter((i) => lettres(sans(i.n)).includes(k) || (i.tn && lettres(sans(i.tn)).includes(k))), rang = (i) => (i.z ? 2 : i.x ? 1 : 0), liste = l.sort((a, b) => rang(a) - rang(b) || b.t - a.t).slice(0, 100), dans = new Map(liste.map((i) => [i.id, []]));
    for (const d of this.contenus()) if (d.z) for (const x of d.ids) if (dans.has(x)) dans.get(x).push(d.z);
    return { n: l.length, liste: liste.map((i) => ({ id: i.id, p: this.mag.versions.principale(i).id, n: i.n, t: i.t, dn: i.dn, etat: Depot.etat(i), zips: [...new Set(dans.get(i.id))].slice(-3) })) };
  }
  appliquer(o) { if (o.i) { this.poses.delete(o.i); this.poses.set(o.i, o.j); } else if (o.lot) { this.lots.push(o.lot); if (this.lots.length > 60) this.lots.shift(); } else if (o.zip) this.zipsFaits.set(o.zip, o); }
  noter(l) { if (!l.length) return; l.forEach((o) => this.appliquer(o)); fs.appendFileSync(this.journal, l.map((o) => JSON.stringify(o)).join('\n') + '\n'); }
  sauver() { const n = this.etatF + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.etat)); fs.renameSync(n, this.etatF); }

  // ---------- Le repère ----------
  debut() { // sans choix du propriétaire : le mois où s'arrête l'ancien dossier, sinon la photo la plus ancienne
    if (this.etat.debut) return this.etat.debut; let a = 0, b = Infinity; for (const i of this.mag.items.values()) { if (i.z || i.dn) continue; if (i.q === 'ancien') a = Math.max(a, i.t); if (i.t < b) b = i.t; } return mois(a || (b < Infinity ? b : Date.now()));
  }
  resume() {
    const m = {}, der = []; let sansDate = 0; this.vuA = Date.now();
    for (const id of this.poses.keys()) { const p = this.mag.items.get(id), i = p && this.mag.versions.principale(p); if (!i || i.z || i.x || i.lv) continue; der.push(i.id); if (i.dn) { if (i.t === meta.SANS_DATE) sansDate++; continue; } const k = mois(i.t), e = m[k] = m[k] || [0, i.t, i.t]; e[0]++; if (i.t < e[1]) e[1] = i.t; if (i.t > e[2]) e[2] = i.t; }
    const vifs = this.actif === 'rangement' ? this.recents.map((x) => this.mag.items.get(x)).filter((i) => i && !i.z && !i.x && !i.vd && !i.lv && i.m === 1).map((i) => i.id) : []; // rangées à l'instant, dès que leur vignette est prête
    let zn = 0, zs = 0; for (const z of this.zips()) if (z.sur) { zn++; zs += z.s; }
    return { dossier: 'SynchroPhotos/Depot Google', actif: this.actif, pause: this.pause, encours: this.encours, copie: this.copie, message: this.message, refus: [...this.refus].slice(0, 200).map(([p, r]) => ({ p, r: r.r })), zips: { n: zn, s: zs }, lots: this.lots.slice(-12).reverse().map((l) => Object.assign({ ec: l.z ? this.ecarts().get(l.j) || 0 : 0 }, l)), arret: this.arret(), mois: m, sansDate, derniers: [...new Set([...vifs, ...der.reverse()])].slice(0, 10), debut: this.debut(), finis: Object.keys(this.etat.finis).sort(), libre: this.mag.libre() };
  }
  regler(o) {
    const bon = (x) => /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(x || '');
    if (bon(o.debut)) this.etat.debut = o.debut;
    if (bon(o.mois)) { if (o.fini === false) delete this.etat.finis[o.mois]; else { this.etat.finis[o.mois] = Date.now(); if (o.avant) for (let k = this.debut(); k < o.mois; k = Depot.suivant(k)) this.etat.finis[k] = this.etat.finis[k] || Date.now(); } }
    if (/^(19|20)\d\d-\d\d-\d\d$/.test(o.arret || '') && Date.parse(o.arret + 'T00:00:00Z')) this.etat.arret = { t: Date.parse(o.arret + 'T00:00:00Z'), j: Date.now() };
    if (o.supprimerZips) for (const z of this.zips()) if (z.sur) fs.unlinkSync(z.f); // seulement ceux dont tout le contenu a été rangé et noté
    if (o.relire) { this.refus.clear(); this.message = ''; } this.sauver();
  }
  // là où il s'est arrêté : la date la plus récente du dernier dépôt, ou celle qu'il a donnée lui-même s'il n'a rien posé de plus récent depuis
  arret() {
    const d = this.lots.filter((l) => l.au), l = d.some((x) => !x.a) ? d.filter((x) => !x.a) : d, A = this.etat.arret, fin = l.length ? l[l.length - 1].j : 0;
    const r = l.filter((x) => (A ? x.j > A.j : x.j > fin - 12 * 3600e3)).map((x) => x.ar || x.au); if (A) r.push(A.t); return r.length ? Math.max(...r) : 0;
  }
  static suivant(k) { const [a, m] = k.split('-').map(Number); return m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0'); }
  zips() { const d = path.join(this.dossier, RANGES); try { return fs.readdirSync(d).filter((n) => /\.zip$/i.test(n)).map((n) => { const f = path.join(d, n); const s = fs.statSync(f), z = this.zipsFaits.get(cleZip(n, s)); return { f, s: s.size, sur: !!z && !z.ig }; }); } catch (e) { return []; } }

  // ---------- Le rangement ----------
  async lister() { // ce qui est posé, et ce qui ne bouge plus depuis un moment (une copie depuis l'ordinateur peut durer)
    const out = []; let copie = 0; const presents = new Set(), t = Date.now(), voir = async (rel) => {
      for (const d of await fsp.readdir(path.join(this.dossier, rel), { withFileTypes: true })) {
        const p = rel ? rel + '/' + d.name : d.name; if (IGNORE.test(d.name)) continue; if (d.isDirectory()) { await voir(p); continue; } if (!d.isFile()) continue;
        if (PARTIEL.test(d.name)) { try { if (t - (await fsp.stat(path.join(this.dossier, p))).mtimeMs < 10 * 60e3) copie++; } catch (e) { /* téléchargement terminé entre-temps */ } continue; } if (/\.(json|txt|ini|html?)$/i.test(d.name)) continue; let s; try { s = await fsp.stat(path.join(this.dossier, p)); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
        if (rel === RANGES && this.zipsFaits.has(cleZip(d.name, s))) continue; // un .zip posé là par erreur est rangé comme les autres
        presents.add(p); const g = s.size + '|' + s.mtimeMs + '|' + s.ctimeMs, v = this.vus.get(p); if (!v || v.g !== g) { this.vus.set(p, { g, t }); this.refus.delete(p); copie++; continue; } if (this.refus.has(p)) continue; if (t - v.t < this.calme) { copie++; continue; }
        const z = /\.zip$/i.test(d.name); if (!z && !meta.type(d.name)) { this.refus.set(p, { r: 'ni photo, ni vidéo, ni .zip' }); continue; } if (!s.size) { this.refus.set(p, { r: 'fichier vide' }); continue; }
        out.push({ p, z, s: s.size, m: s.mtimeMs, g });
      }
    };
    await voir(''); for (const p of [...this.vus.keys()]) if (!presents.has(p)) { this.vus.delete(p); if (!/gardé$/.test(this.refus.get(p)?.r || '')) this.refus.delete(p); }
    this.copie = copie; return out.sort((a, b) => a.p.localeCompare(b.p, 'fr', { numeric: true }));
  }
  tic() {
    if (this.actif) return; this.actif = 'lecture';
    this.passer().catch((e) => { this.message = e.code === 'ENOSPC' ? 'Pas assez de place sur la Freebox : le rangement attend.' : 'Rangement interrompu (' + (e.code || e.message) + '). Il reprendra tout seul.'; console.error('Dépôt :', e.message); }).finally(() => { this.actif = false; this.pause = false; this.encours = null; });
  }
  async souffler() { while (this.occupe()) { this.pause = true; await dors(3000); } this.pause = false; for (let k = 0; k < 10 && this.ecran(); k++) await dors(300); } // les vignettes attendues à l'écran passent devant, sans jamais bloquer le rangement
  async passer() {
    fs.mkdirSync(this.dossier, { recursive: true }); if (this.etat.sansDate !== 'fait') await this.rattraper(); if (this.etat.dates !== 1) await this.estimer(); const l = await this.lister(); this.vider(); if (!l.length) return; this.actif = 'rangement'; this.message = ''; this.encours = { fait: 0, total: l.length, zip: '' };
    const T = { lot: [], albums: new Map(), sales: new Set(), bilans: new Map() }, tiges = new Set(l.filter((o) => !o.z && meta.type(o.p) === 'p').map((o) => tige(o.p)));
    try {
      for (const o of l) {
        const P = o.p.split('/'), nom = P.pop(), f = path.join(this.dossier, o.p); Object.assign(this.encours, { zip: o.z ? nom : '', nom: o.z ? '' : nom, zf: 0, zt: 0 }); await this.souffler(); const t0 = Date.now(); if (P[0] === RANGES) P.shift();
        try {
          if (o.z) await this.archive(o, f, nom, P, T);
          else { await this.un(T, { nom, taille: o.s, flux: () => fs.createReadStream(f, { highWaterMark: 1 << 18 }), dossiers: P, date: o.m, album: P.length ? nomAlbum(P[0]) : '', lv: meta.type(nom) === 'v' && tiges.has(tige(o.p)), source: { f, o } }); }
        } catch (e) { if (GRAVES.includes(e.code)) throw e; this.refus.set(o.p, { r: e.clair ? e.message : 'fichier illisible' }); console.error('Dépôt : un fichier non rangé,', e.code || e.message); }
        this.encours.fait++; if (T.lot.length >= 20) this.solder(T); await dors(Math.min(2000, 10 + (Date.now() - t0) * 0.3)); // laisser le disque aux caméras
      }
    } finally { this.solder(T); this.bilan(T); }
    this.vider(); await this.estimer();
  }
  bilan(T, z) { const j = Date.now(); this.noter([...T.bilans].map(([a, b]) => ({ lot: Object.assign({ j, a, z }, b, { ts: undefined, ar: derniere(b.ts) }) }))); T.bilans = new Map(); }
  async un(T, x) {
    if (this.mag.libre() < x.taille + this.reserve) throw Object.assign(new Error('plus assez de place'), { code: 'ENOSPC' });
    const tmp = path.join(this.mag.tmp, 'dep-' + process.pid + '-' + crypto.randomBytes(4).toString('hex')), h = crypto.createHash('sha256'); let n = 0, r;
    try {
      const out = await fsp.open(tmp, 'w'); try { for await (const b of await x.flux()) { h.update(b); await out.write(b); n += b.length; if (this.encours && x.taille) this.encours.pc = Math.floor(n / x.taille * 100); } await out.sync(); } finally { await out.close(); }
      if (n !== x.taille || (x.source && await creux(tmp, n))) throw Object.assign(new Error('copie incomplète, à reposer'), { clair: 1 });
      r = await this.mag.ranger(tmp, x.nom, { h: h.digest('hex'), q: 'depot', restaurer: true, lv: x.lv, dater: (m) => (m.t || meta.dateNom(x.nom) ? { t: m.t || meta.dateNom(x.nom) } : this.sansDate(m, x, T)) });
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    const i = r.item, p = r.propre; let s = -1; try { s = fs.statSync(this.mag.chemin(p)).size; } catch (e) { /* vérifié juste après */ } if (s !== p.s) throw Object.assign(new Error('déjà connue, mais son fichier manque sur le disque'), { clair: 1 });
    if (p.lv && p.q === 'depot' && !live(p)) { delete p.lv; this.mag.ecrire([p]); }
    if (r.nouveau && i.dn && !i.lv) await this.retrouver(i);
    if (!i.dn) T.proche = i.t;
    if (!i.m) this.minis.demander(i.id, false, Date.now() - this.vuA < 15e3); if (x.album && !p.lv) this.classer(T, x.album, i);
    const b = T.bilans.get(x.album) || { n: 0, neuf: 0, sd: 0, lv: 0, ts: [], de: Infinity, au: 0 }; if (!p.lv) { b.n++; if (r.nouveau) b.neuf++; if (!i.dn) { b.de = Math.min(b.de, i.t); b.au = Math.max(b.au, i.t); b.ts.push(i.t); } else b.sd++; } else b.lv++; T.bilans.set(x.album, b);
    T.lot.push({ i: p.id, source: x.source }); if (!p.lv) { this.recents = [i.id, ...this.recents.filter((y) => y !== i.id)].slice(0, 80); }
  }
  sansDate(m, x, T) { 
    // La date d'un fichier téléchargé est celle du téléchargement : elle ne compte que si elle est ancienne. Le nom d'un .zip porte lui aussi la date du jour.
    const vieux = x.source && x.date < Date.now() - 30 * 864e5, d = dater(m, x.nom, x.dossiers.map((n) => n.replace(/-\d{8}T\d{6}Z/, '')), vieux ? x.date : 0, T.lot.length); if (!d.dn || d.dossier || vieux) return d;
    return { t: x.source || !T.proche ? meta.SANS_DATE : T.proche + 1000, dn: 1 }; // dans un .zip : juste après la photo précédente
  }
  async archive(o, f, nom, P, T) {
    let tout; try { tout = await zip.sommaire(f); } catch (e) { if (GRAVES.includes(e.code)) throw e; throw Object.assign(new Error('.zip incomplet ou illisible, à télécharger de nouveau'), { clair: 1 }); }
    tout.forEach((e) => { e.nom = nfc(e.nom); });
    if (tout.some((e) => /^takeout\//i.test(e.nom))) { const c = path.join(this.imports, nom); if (fs.existsSync(c)) throw Object.assign(new Error('export Google déjà présent dans « Import Google »'), { clair: 1 }); fs.renameSync(f, c); this.message = nom + ' est un export complet de Google : il est passé dans « Import Google ». Lance l\'import depuis sa page.'; return; }
    const med = tout.filter((e) => { const b = path.posix.basename(e.nom); return meta.type(b) && !b.startsWith('._') && e.us; }); if (!med.length) throw Object.assign(new Error('.zip sans photo ni vidéo'), { clair: 1 });
    const tiges = new Set(med.filter((e) => meta.type(e.nom) === 'p').map((e) => tige(e.nom))), noms = new Set(med.map((e) => tige(path.posix.basename(e.nom)))), az = albumZip(nom, noms); let rates = 0; this.solder(T); this.bilan(T); T.proche = 0; const cz = cleZip(nom, { size: o.s, mtimeMs: o.m }), av = this.etat.enZip; let k0 = 0; // coupé au milieu (mise à jour, panne) : on reprend là où il en était
    if (av && av.cz === cz && av.k < med.length) { k0 = av.k; rates = av.rates || 0; T.proche = av.proche || 0; T.bilans = new Map(av.bilans.map(([a, b]) => [a, Object.assign(b, { de: b.de || Infinity })])); }
    const n = nom.replace(/\.zip$/i, ''), autres = tout.filter((e) => e.us && !med.includes(e) && !/\.(json|txt|html?)$/i.test(e.nom) && !IGNORE.test(path.posix.basename(e.nom))); Object.assign(this.encours, { zip: nom, zf: k0, zt: med.length }); const marquer = () => { this.solder(T); this.etat.enZip = { cz, k: this.encours.zf, rates, proche: T.proche, bilans: [...T.bilans].map(([a, b]) => [a, Object.assign({}, b, { de: b.de === Infinity ? 0 : b.de })]) }; this.sauver(); };
    for (const e of med.slice(k0)) {
      this.encours.nom = path.posix.basename(e.nom); this.encours.pc = 0; await this.souffler(); const t0 = Date.now(), D = e.nom.split('/'), b = D.pop(), a = (P.length && nomAlbum(P[0])) || (D.length && nomAlbum(D[D.length - 1])) || az;
      try { await this.un(T, { nom: b, taille: e.us, flux: () => zip.ouvrir(f, e), dossiers: [...P, nom.replace(/\.zip$/i, ''), ...D], date: Date.now(), album: a, lv: meta.type(b) === 'v' && tiges.has(tige(e.nom)) }); } catch (x) { if (GRAVES.includes(x.code)) throw x; rates++; console.error('Dépôt : un fichier du .zip non rangé,', x.message); }
      this.encours.zf++; if (T.lot.length >= 20) marquer(); await dors(Math.min(2000, 10 + (Date.now() - t0) * 0.3));
    }
    this.solder(T); delete this.etat.enZip; this.sauver(); const neuf = [...T.bilans.values()].reduce((s, b) => s + b.neuf, 0); this.bilan(T, n); if (rates) throw Object.assign(new Error(rates + ' sur ' + med.length + ' non rangés, .zip à télécharger de nouveau'), { clair: 1 });
    const d = path.join(this.dossier, RANGES), ici = path.dirname(f) === d; fs.mkdirSync(d, { recursive: true }); let c = path.join(d, nom); for (let k = 2; !ici && fs.existsSync(c); k++) c = path.join(d, nom.replace(/\.zip$/i, '') + ' (' + k + ').zip'); if (!ici) { fs.renameSync(f, c); this.apres(P); }
    this.noter([{ zip: cleZip(path.basename(c), fs.statSync(c)), n: med.length, neuf, ig: autres.length || undefined }]);
    if (autres.length) this.refus.set(o.p, { r: autres.length + (autres.length > 1 ? ' fichiers non repris' : ' fichier non repris') + ' dans ce .zip (' + [...new Set(autres.map((e) => path.extname(e.nom).toLowerCase() || 'sans type'))].slice(0, 5).join(', ') + '). Le .zip est gardé' });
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
module.exports = { Depot, derniere, nomAlbum, albumZip };
