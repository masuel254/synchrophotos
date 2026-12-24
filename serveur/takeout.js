// Import de l'export Google Photos (Google Takeout), archive par archive, sans tout décompresser d'un coup.
// On dépose les .zip dans « Import Google ». Les dates, lieux et albums sont dans de petits fichiers JSON qui peuvent
// être dans une AUTRE archive que la photo : ils sont gardés, et appliqués quand la photo ou la fiche arrive.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto');
const zip = require('./zip'), meta = require('./meta');
const SUF = '.supplemental-metadata', RETOUCHE = /-(edited|modifi[ée]e?|edit|bearbeitet|editado|modificato|bewerkt)$/i;
const nfc = (s) => s.normalize('NFC');

function cleFiche(dos, base) { // base : nom du JSON sans « .json »
  let b = base, n = ''; const m = /\((\d+)\)$/.exec(b); if (m) { n = m[1]; b = b.slice(0, m.index); }
  for (let k = SUF.length; k > 0; k--) if (b.endsWith(SUF.slice(0, k))) { b = b.slice(0, -k); break; }
  if (!n) { const q = /^(.*)\((\d+)\)(\.[A-Za-z0-9]{2,5})$/.exec(b); if (q) { b = q[1] + q[3]; n = q[2]; } }
  return (dos + '/' + b).toLowerCase() + '|' + n;
}
function clesMedia(dos, nom) { // de la plus précise à la plus large ; « live » : vidéo d'une Live Photo, sans fiche à elle
  const e = path.extname(nom); let b = nom.slice(0, nom.length - e.length), n = ''; const m = /\((\d+)\)$/.exec(b); if (m) { n = m[1]; b = b.slice(0, m.index); }
  const k = (x) => (dos + '/' + x).toLowerCase() + '|' + n, out = [];
  const noms = [b]; if (RETOUCHE.test(b)) noms.push(b.replace(RETOUCHE, ''));
  noms.forEach((x) => { out.push({ c: k(x + e) }); if ((x + e).length > 46) out.push({ c: k((x + e).slice(0, 46)) }); if (x.length > 40) out.push({ c: k(x) }, { c: k(x.slice(0, 46)) }); });
  if (/^\.(mp4|mov|mp)$/i.test(e)) ['.heic', '.jpg', '.jpeg', '.heif', '.png'].forEach((x) => out.push({ c: k(b + x), live: true }));
  return out;
}
const estAnnee = (d) => /^(photos (from|de|du|d'|en|aus|del|van|uit)\s*)?\d{4}$/i.test(d) || /^photos .*\b(19|20)\d\d$/i.test(d);
const horsAlbum = (d) => estAnnee(d) || /^(archive|archives|sans titre|untitled|google photos|photos|takeout)(\(\d+\))?$/i.test(d);
const barre = (n) => n.replace(/^((?:19|20)\d\d)_([01]\d)(?!\d)/, '$1/$2'); // « 2012/08 - Mer » : Google écrit « 2012_08 - Mer » pour le dossier et le .zip
const jetee = (d) => /^(corbeille|trash|bin)$/i.test(d);

class Takeout {
  constructor(mag, minis, opt) {
    this.mag = mag; this.minis = minis; this.opt = opt || {}; this.dossier = path.join(mag.racine, 'Import Google'); fs.mkdirSync(this.dossier, { recursive: true });
    this.journal = path.join(mag.prive, 'import.jsonl'); this.etatF = path.join(mag.prive, 'import-etat.json');
    this.fiches = new Map(); this.faits = new Map(); this.attente = new Map(); this.albumsDe = new Map(); this.finies = {};
    this.etat = { demande: false, maintenant: false, encours: null, fait: 0, total: 0, message: '' };
    try { Object.assign(this.etat, JSON.parse(fs.readFileSync(this.etatF, 'utf8')), { encours: null }); } catch (e) {}
    this.relire(); this.actif = false;
  }
  relire() {
    let t = ''; try { t = fs.readFileSync(this.journal, 'utf8'); } catch (e) { return; }
    t.split('\n').forEach((l) => { let o; try { o = JSON.parse(l); } catch (e) { return; } this.appliquer(o); });
  }
  appliquer(o) {
    if (o.k === 'f') this.fiches.set(o.c, o.d);
    else if (o.k === 'm') { if (o.a) this.attente.set(o.e, { id: o.i, dos: o.a }); this.faits.set(o.e, o.i); }
    else if (o.k === 'r') this.attente.delete(o.e);
    else if (o.k === 'a') this.albumsDe.set(o.d, o.a);
    else if (o.k === 'z') this.finies[o.n] = o;
  }
  noter(os) { if (!os.length) return; os.forEach((o) => this.appliquer(o)); fs.appendFileSync(this.journal, os.map((o) => JSON.stringify(o)).join('\n') + '\n'); }
  sauver() { fs.writeFileSync(this.etatF, JSON.stringify(this.etat)); }
  archives() {
    let n = []; try { n = fs.readdirSync(this.dossier).filter((x) => /\.zip$/i.test(x)).sort(); } catch (e) {}
    return n.map((x) => { let s = null; try { s = fs.statSync(path.join(this.dossier, x)); } catch (e) { return null; } const z = this.finies[x], ok = z && z.s === s.size; return { nom: x, taille: s.size, copie: Date.now() - s.mtimeMs < 120000, finie: !!ok, photos: ok ? z.p : 0, erreurs: ok ? z.e : 0 }; }).filter(Boolean);
  }
  // archive envoyée depuis l'iPhone : rangée ici, sans jamais en remplacer une autre
  static propre(nom) { return path.basename(nfc(String(nom)).replace(/\\/g, '/')).replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').slice(-120) || 'archive.zip'; }
  connue(nom, taille) { const n = Takeout.propre(nom), z = this.finies[n]; if (z && z.s === taille) return n; try { return fs.statSync(path.join(this.dossier, n)).size === taille ? n : null; } catch (e) { return null; } }
  recevoir(tmp, nom) {
    const n = Takeout.propre(nom), b = n.replace(/\.zip$/i, ''); let x = n; for (let k = 2; fs.existsSync(path.join(this.dossier, x)) || this.finies[x]; k++) x = b + ' (' + k + ').zip';
    const f = path.join(this.dossier, x), t = Date.now() / 1000 - 600; fs.renameSync(tmp, f); fs.utimesSync(f, t, t); return x; // déjà complète : inutile d'attendre la fin d'une copie
  }
  resume() { return Object.assign({}, this.etat, { actif: this.actif, archives: this.archives(), sansFiche: this.attente.size, libre: this.mag.libre() }); }
  demander(o) { this.etat.demande = !!o.lancer; this.etat.maintenant = !!o.maintenant; this.etat.message = ''; this.sauver(); this.tic(); }
  permis() { if (!this.etat.demande) return false; if (this.etat.maintenant) return true; const h = new Date().getHours(); return h >= 0 && h < 7; }
  tic() { if (!this.actif && this.permis()) { this.actif = true; this.tourner().catch((e) => { this.etat.message = e.message; console.error('Import :', e); }).finally(() => { this.actif = false; this.etat.encours = null; this.sauver(); }); } }
  supprimer(nom) { const a = this.archives().find((x) => x.nom === nom); if (!a || !a.finie || a.erreurs) throw Object.assign(new Error('archive pas encore entièrement importée'), { code: 409 }); fs.unlinkSync(path.join(this.dossier, a.nom)); }

  async tourner() {
    for (;;) {
      const a = this.archives().find((x) => !x.finie && !x.copie && !(this.ratees || new Set()).has(x.nom + x.taille)); if (!a || !this.permis()) break;
      this.etat.encours = a.nom; this.etat.message = '';
      try { if (!await this.archive(a)) break; } catch (e) { if (e.stop) { this.etat.message = e.message; break; } (this.ratees = this.ratees || new Set()).add(a.nom + a.taille); this.etat.message = a.nom + ' : ' + e.message; console.error('Import', a.nom, e.message); }
    }
    if (!this.archives().some((x) => !x.finie)) { this.etat.demande = false; this.etat.maintenant = false; }
    this.sauver();
  }
  async archive(a) {
    const f = path.join(this.dossier, a.nom), tout = await zip.sommaire(f);
    const med = [], js = [];
    tout.forEach((e) => { e.nom = nfc(e.nom); const p = e.nom.split('/'); e.b = p.pop(); e.d = p[p.length - 1] || ''; if (e.b.startsWith('._') || jetee(e.d)) return; if (/\.json$/i.test(e.b)) js.push(e); else if (meta.type(e.b)) med.push(e); });
    // 1. les fiches de cette archive
    let lot = [];
    for (const e of js) {
      if (e.us > 5e6) continue;
      let j; try { const c = []; for await (const b of await zip.ouvrir(f, e)) c.push(b); j = JSON.parse(Buffer.concat(c).toString('utf8')); } catch (x) { continue; }
      if (j.photoTakenTime) {
        const d = {}, t = +(j.photoTakenTime.timestamp || 0); if (t) d.t = t; const g = [j.geoData, j.geoDataExif].find((x) => x && (x.latitude || x.longitude)); if (g) { d.la = +g.latitude.toFixed(6); d.lo = +g.longitude.toFixed(6); }
        if (j.description) d.ds = String(j.description).slice(0, 2000); if (j.favorited) d.f = 1; if (j.title) d.n = nfc(String(j.title)).slice(0, 200);
        const c = cleFiche(e.d, e.b.replace(/\.json$/i, '')); if (!this.fiches.has(c)) lot.push({ k: 'f', c, d });
      } else if (typeof j.title === 'string' && !horsAlbum(e.d) && j.title.trim()) this.album(e.d, j.title.trim());
      if (lot.length >= 200) { this.noter(lot); lot = []; }
    }
    this.noter(lot);
    // 2. les photos et vidéos
    this.etat.total = med.length; this.etat.fait = 0; let err = 0;
    // l'album est écrit AVANT de noter la photo comme faite : après une coupure, on refait au pire 40 photos, sans doublon
    const aNoter = [], solder = () => { this.vider(); this.noter(aNoter.splice(0)); };
    try {
    for (const e of med) {
      if (!this.permis()) return false;
      this.etat.fait++; const cle = a.nom + '|' + e.nom; if (this.faits.has(cle)) continue;
      if (this.mag.libre() < e.us + this.opt.reserve) throw Object.assign(new Error('Plus assez de place : supprime les archives déjà importées pour continuer.'), { stop: true });
      const t0 = Date.now(), tmp = path.join(this.mag.tmp, 'imp-' + process.pid + '-' + this.etat.fait);
      try {
        const h = crypto.createHash('sha256'), out = await fsp.open(tmp, 'w');
        try { for await (const b of await zip.ouvrir(f, e)) { h.update(b); await out.write(b); } await out.sync(); } finally { await out.close(); }
        const fi = this.fiche(e.d, e.b), d = fi ? fi.d : {};
        const r = await this.mag.ranger(tmp, this.nom(e.b, d), { h: h.digest('hex'), q: 'google', t: d.t ? meta.murale(d.t * 1000) : null, la: d.la, lo: d.lo, ds: d.ds, f: d.f, titre: d.n, lv: fi && fi.live });
        this.classer(e.d, r.item); if (!r.item.m) this.minis.demander(r.item.id);
        aNoter.push({ k: 'm', e: cle, i: r.propre.id, a: fi ? undefined : e.d }); if (aNoter.length >= 40) solder();
      } catch (x) { fs.rmSync(tmp, { force: true }); if (['ENOSPC', 'EIO', 'EROFS', 'ENOTCONN', 'ESTALE'].includes(x.code)) throw Object.assign(x, { stop: true }); err++; console.error('Import :', cle, x.message); }
      await new Promise((r) => setTimeout(r, Math.min(3000, 20 + (Date.now() - t0) * 0.5))); // laisser le disque aux caméras
    }
    } finally { solder(); }
    // 3. photos déjà importées dont la fiche vient d'arriver
    for (const [e, w] of [...this.attente]) {
      const b = e.slice(e.lastIndexOf('/') + 1), fi = this.fiche(w.dos, b); if (!fi) continue;
      const i = this.mag.items.get(w.id), d = fi.d;
      if (i && !i.z) { let ch = false; if (i.dn && d.t) { i.t = meta.murale(d.t * 1000); delete i.dn; ch = true; } if (i.la === undefined && d.la !== undefined) { this.mag.lieu(i, d.la, d.lo); ch = true; } if (d.ds && !i.ds) { i.ds = d.ds; ch = true; } if (d.f && !i.f) { i.f = 1; ch = true; } if (fi.live && !i.lv) { i.lv = 1; ch = true; } const pr = this.mag.versions.principale(i), e = ch ? [i] : []; if (pr !== i && !pr.z && this.mag.versions.completer(pr, i)) e.push(pr); if (e.length) this.mag.ecrire(e); }
      this.noter([{ k: 'r', e }]);
    }
    this.noter([{ k: 'z', n: a.nom, s: a.taille, p: med.length, e: err }]);
    return true;
  }
  fiche(dos, nom) { for (const k of clesMedia(dos, nom)) { const d = this.fiches.get(k.c); if (d) return { d, live: k.live }; } return null; }
  nom(b, d) { return d.n && path.extname(d.n).toLowerCase() === path.extname(b).toLowerCase() && b.length >= 45 && !RETOUCHE.test(b.replace(/\.[^.]+$/, '')) ? d.n : b; } // nom coupé par Google : on reprend le vrai
  album(dos, titre) { // titre connu, ou nom du dossier en attendant
    let a = this.mag.albums.get(this.albumsDe.get(dos));
    // un album repris de l'ancien dossier porte déjà ce nom : on le complète au lieu d'en montrer deux
    const m = titre && (!this.albumsDe.has(dos) || (a && a.auto)) && this.ancien ? this.ancien(titre) : null;
    if (m && m !== a) { if (a) { m.ids = [...new Set([...m.ids, ...a.ids])]; a.ids = []; a.z = 1; } this.mag.ecrire(a ? [m, a] : [m]); this.noter([{ k: 'a', d: dos, a: m.id }]); return m; }
    if (!a && !this.albumsDe.has(dos)) { a = this.mag.album(titre || barre(dos)); a.auto = titre ? 0 : 1; this.mag.ecrire([a]); this.noter([{ k: 'a', d: dos, a: a.id }]); } else if (a && a.auto && titre) { a.nom = titre.slice(0, 100); a.auto = 0; this.mag.ecrire([a]); }
    return a;
  }
  classer(dos, i) { if (!dos || horsAlbum(dos)) return; const a = this.album(dos, null); if (a && !a.z && !a.ids.includes(i.id)) { a.ids.push(i.id); (this.sales = this.sales || new Set()).add(a); } }
  vider() { if (this.sales && this.sales.size) { const s = [...this.sales]; this.sales.clear(); this.mag.ecrire(s); } }
}
module.exports = { barre, Takeout, cleFiche, clesMedia, horsAlbum };
