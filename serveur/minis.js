// Miniatures : « s » (carré de 400 px, pour les grilles) et « m » (1600 px au plus, pour l'écran).
// L'iPhone les fournit déjà pour ses envois ; ici on fabrique celles qui manquent, une par une et en priorité basse.
'use strict';
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const lancer = (c, a, t) => new Promise((ok) => execFile('nice', ['-n', '19', c, ...a], { timeout: t || 60000 }, (e) => ok(!e)));
class Minis {
  constructor(mag) { this.mag = mag; this.file = []; this.vus = new Set(); this.actif = false; }
  manquantes() { for (const i of this.mag.items.values()) if (!i.z && !i.m && !i.vd) this.demander(i.id); }
  demander(id, vite) { if (this.vus.has(id)) { if (vite) { const k = this.file.indexOf(id); if (k > 0) { this.file.splice(k, 1); this.file.unshift(id); } } } else { this.vus.add(id); if (vite) this.file.unshift(id); else this.file.push(id); } this.tourner(); }
  async tourner() {
    if (this.actif) return; this.actif = true;
    while (this.file.length) {
      const id = this.file.shift(), i = this.mag.items.get(id);
      if (i && !i.z && !i.m) { try { await this.faire(i); } catch (e) { console.error('Miniature impossible :', id, e.message); } await new Promise((r) => setTimeout(r, 60)); }
      this.vus.delete(id);
    }
    this.actif = false;
  }
  async faire(i) {
    const src = this.mag.chemin(i), S = this.mag.miniature(i.id, 's'), M = this.mag.miniature(i.id, 'm'), tmp = path.join(this.mag.tmp, 'mini-' + i.id + '.jpg');
    fs.mkdirSync(path.dirname(S), { recursive: true });
    let grande = false;
    if (i.k === 'v') { for (const s of i.d === undefined || i.d > 2 ? ['1', '0'] : ['0']) { grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-ss', s, '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); if (grande) break; } }
    else { grande = await lancer('vipsthumbnail', [src, '-s', '1600x1600>', '-o', tmp + '[Q=80,strip]']) && plein(tmp);
      if (!grande) grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); }
    const petit = path.join(this.mag.tmp, 'mini-' + i.id + '-s.jpg');
    const ok = grande && ((await lancer('vipsthumbnail', [tmp, '-s', '400x400', '--smartcrop', 'centre', '-o', petit + '[Q=72,strip]']) && plein(petit)) || (await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', tmp, '-vf', 'scale=400:400:force_original_aspect_ratio=increase,crop=400:400', '-q:v', '5', petit]) && plein(petit)));
    if (this.mag.items.get(i.id) !== i || i.z || i.m === 1) { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); return; }
    if (ok) { fs.renameSync(tmp, M); fs.renameSync(petit, S); i.m = 1; } else { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); i.m = 2; } // 2 : fichier illisible, original gardé
    this.mag.ecrire([i]);
  }
}
function plein(f) { try { return fs.statSync(f).size > 200; } catch (e) { return false; } }
module.exports = { Minis };
