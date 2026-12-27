// Album partagé par un lien. Le lien porte une clé de 256 bits tirée au hasard, a une date de fin, et ne montre que les photos de cet album : ni liste des autres albums, ni noms de fichiers, ni dates, ni lieux, ni originaux.
// Les photos sont les images d'écran (1600 points), déjà sans renseignements cachés. Une vidéo est recopiée telle quelle, sans sa position ni sa date, à la première lecture ; la copie part avec le lien.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto'), image = require('./image');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest(), DUREES = [7, 30, 90], JOUR = 864e5;

class Partage {
  constructor(mag, { place }) {
    Object.assign(this, { mag, place }); this.f = path.join(mag.prive, 'partages.json'); this.dos = path.join(mag.prive, 'partage'); this.l = []; this.enCours = new Map(); this.suite = Promise.resolve();
    try { this.l = JSON.parse(fs.readFileSync(this.f, 'utf8')); } catch (e) { /* aucun partage */ } this.nettoyer();
  }
  sauver() { const n = this.f + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.l), { mode: 0o600 }); fs.renameSync(n, this.f); }
  vivant(x) { const a = this.mag.albums.get(x.a); return x.fin > Date.now() && a && !a.z ? a : null; }
  de(album) { const x = this.l.find((y) => y.a === album); return x && this.vivant(x) ? { jeton: x.j, fin: x.fin } : null; }
  // même lien si l'on change seulement la durée ; un lien arrêté ne revient jamais
  ouvrir(a, jours) { if (!DUREES.includes(jours)) return null; this.nettoyer(); let x = this.l.find((y) => y.a === a.id); if (!x) this.l.push(x = { a: a.id, j: crypto.randomBytes(32).toString('base64url') }); x.fin = Date.now() + jours * JOUR; this.sauver(); a.pf = x.fin; this.mag.ecrire([a]); return this.de(a.id); }
  arreter(a) { this.l = this.l.filter((y) => y.a !== a.id); this.sauver(); delete a.pf; this.mag.ecrire([a]); this.nettoyer(); }
  // l'album du lien, ou rien. Les empreintes sont comparées : le temps de réponse n'apprend rien sur la clé
  album(jeton) { const h = sha(jeton); let r = null; for (const x of this.l) if (crypto.timingSafeEqual(sha(x.j), h)) r = x; const a = r && this.vivant(r); return a ? { a, fin: r.fin } : null; }
  montrable(i) { return !!i && !i.z && !i.x && !i.vd && !i.lv && i.m === 1; }
  // les photos de l'album, et rien d'autre
  items(a) { return a.ids.map((x) => this.mag.items.get(x)).filter((i) => this.montrable(i)).sort((x, y) => x.t - y.t); }
  item(a, id) { const i = this.mag.items.get(id); return a.ids.includes(id) && this.montrable(i) ? i : null; }
  copie(i) { return path.join(this.dos, i.id + '.mp4'); }
  prete(i) { return image.plein(this.copie(i)); }
  // une vidéo à la fois. Rend « false » si elle ne peut pas être montrée
  preparer(i) {
    if (!this.enCours.has(i.id)) { const p = this.suite.then(() => this.faire(i)).catch((e) => { console.error('Vidéo partagée :', i.id, e.message); return false; }); this.suite = p; this.enCours.set(i.id, p); p.then((ok) => { if (ok) this.enCours.delete(i.id); else setTimeout(() => this.enCours.delete(i.id), 60e3).unref(); }); }
    return this.enCours.get(i.id);
  }
  async faire(i) {
    if (this.prete(i)) return true; this.place(i.s); fs.mkdirSync(this.dos, { recursive: true }); const src = i.vl && this.lisible ? this.lisible(i.id) : this.mag.chemin(i), t = path.join(this.mag.tmp, 'partage-' + i.id + '.mp4');
    const base = ['-nostdin', '-v', 'error', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-dn', '-sn', '-write_tmcd', '0', '-c', 'copy'], fin = ['-movflags', '+faststart', t], o = { timeout: 30 * 60e3 };
    try {
      const ok = (await image.lancer('ffmpeg', [...base, '-tag:v', 'hvc1', ...fin], o) !== null && image.plein(t)) || (await image.lancer('ffmpeg', [...base, ...fin], o) !== null && image.plein(t)); // hvc1 : la marque que l'iPhone attend pour une vidéo HEVC
      if (!ok) return false; await fsp.rename(t, this.copie(i)); return true;
    } finally { fs.rmSync(t, { force: true }); }
  }
  // liens finis oubliés, et copies de vidéos dont aucun lien n'a plus besoin
  nettoyer() {
    const l = this.l.filter((x) => this.vivant(x)); if (l.length !== this.l.length) { this.l = l; this.sauver(); } let f; try { f = fs.readdirSync(this.dos); } catch (e) { return; }
    const s = new Set(l.flatMap((x) => this.items(this.mag.albums.get(x.a)).map((i) => i.id + '.mp4'))); for (const n of f) if (/^[0-9a-f]{20}\.mp4$/.test(n) && !s.has(n)) { fs.rmSync(path.join(this.dos, n), { force: true }); this.enCours.delete(n.slice(0, 20)); }
  }
}
module.exports = { Partage };
