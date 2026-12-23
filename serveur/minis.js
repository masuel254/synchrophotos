// Miniatures : « s » (carré de 400 px, pour les grilles) et « m » (1600 px au plus, pour l'écran).
// L'iPhone les fournit déjà pour ses envois ; ici on fabrique celles qui manquent, une par une et en priorité basse.
'use strict';
const fs = require('fs'), path = require('path'), image = require('./image'), plein = image.plein;
const lancer = async (c, a) => (await image.lancer(c, a)) !== null, MOTEUR = 2; // à augmenter quand on sait lire plus de photos : les échecs sont alors repris
class Minis {
  constructor(mag) { this.mag = mag; this.file = []; this.vus = new Set(); this.presse = new Set(); this.actif = false; this.calme = () => true; }
  manquantes() { for (const i of this.mag.items.values()) if (!i.z && !i.vd && (!i.m || (i.m === 2 && (i.me || 1) < MOTEUR))) this.demander(i.id); }
  // photos affichées à l'écran : avant toutes les autres, dans l'ordre de l'écran
  devant(ids) {
    const l = ids.map((id) => this.mag.items.get(id)).filter((i) => i && !i.z && !i.m && !i.vd && (!this.vus.has(i.id) || this.file.includes(i.id))); if (!l.length) return;
    const s = new Set(l.map((i) => i.id)); this.file = [...s, ...this.file.filter((id) => !s.has(id))]; s.forEach((id) => { this.vus.add(id); this.presse.add(id); }); this.tourner();
  }
  demander(id, vite) { if (vite) this.presse.add(id); if (this.vus.has(id)) { if (vite) { const k = this.file.indexOf(id); if (k > 0) { this.file.splice(k, 1); this.file.unshift(id); } } } else { this.vus.add(id); if (vite) this.file.unshift(id); else this.file.push(id); } this.tourner(); }
  async tourner() {
    if (this.actif) return; this.actif = true;
    while (this.file.length) {
      if (!this.presse.has(this.file[0]) && !this.calme()) { await new Promise((r) => setTimeout(r, 500)); continue; }
      const id = this.file.shift(), i = this.mag.items.get(id);
      if (i && !i.z && i.m !== 1) { try { await this.faire(i); } catch (e) { console.error('Miniature impossible :', id, e.message); } await new Promise((r) => setTimeout(r, 20)); }
      this.vus.delete(id); this.presse.delete(id);
    }
    this.actif = false;
  }
  async faire(i) {
    const src = this.mag.chemin(i), S = this.mag.miniature(i.id, 's'), M = this.mag.miniature(i.id, 'm'), tmp = path.join(this.mag.tmp, 'mini-' + i.id + '.jpg');
    fs.mkdirSync(path.dirname(S), { recursive: true });
    let grande = false;
    if (i.k === 'v') { for (const s of i.d === undefined || i.d > 2 ? ['1', '0'] : ['0']) { grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-ss', s, '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); if (grande) break; } }
    else { grande = await image.reduire(src, tmp, 1600, '1600x1600>', '[Q=80,strip]');
      if (!grande && !/\.(heic|heif)$/i.test(src)) grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); }
    const petit = path.join(this.mag.tmp, 'mini-' + i.id + '-s.jpg');
    const ok = grande && ((await lancer('vipsthumbnail', [tmp, '-s', '400x400', '--smartcrop', 'centre', '-o', petit + '[Q=72,strip]']) && plein(petit)) || (await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', tmp, '-vf', 'scale=400:400:force_original_aspect_ratio=increase,crop=400:400', '-q:v', '5', petit]) && plein(petit)));
    if (this.mag.items.get(i.id) !== i || i.z || i.m === 1) { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); return; }
    if (ok) { fs.renameSync(tmp, M); fs.renameSync(petit, S); i.m = 1; delete i.me; } else { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); i.m = 2; i.me = MOTEUR; } // 2 : fichier illisible, original gardé
    this.mag.ecrire([i], true);
  }
}
module.exports = { Minis };
