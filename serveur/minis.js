// Miniatures : « s » (carré de 400 px, pour les grilles) et « m » (1600 px au plus, pour l'écran).
// L'iPhone les fournit déjà pour ses envois ; ici on fabrique celles qui manquent, une par une et en priorité basse.
// Pour un JPEG, le petit carré est fait d'abord, seul (3 à 4 fois plus rapide) : les grilles se remplissent vite. L'image d'écran suit, ou est faite à l'ouverture (« mp » : pas encore faite).
'use strict';
const fs = require('fs'), path = require('path'), image = require('./image'), plein = image.plein;
const lancer = async (c, a) => (await image.lancer(c, a)) !== null, MOTEUR = 2; // à augmenter quand on sait lire plus de photos : les échecs sont alors repris
class Minis {
  constructor(mag) { this.mag = mag; this.file = []; this.vus = new Set(); this.presse = new Set(); this.grandes = []; this.enG = new Map(); this.actif = false; this.calme = () => true; this.regarde = () => false; this.partage = false; } // « partage » : la recherche des visages travaille, on lui laisse la moitié du temps
  manquantes() { for (const i of this.mag.items.values()) if (i.mp && !i.z) this.grandes.push(i.id); else if (!i.z && !i.vd && (!i.m || (i.m === 2 && (i.me || 1) < MOTEUR))) this.demander(i.id); this.tourner(); }
  // photos affichées à l'écran : avant toutes les autres, dans l'ordre de l'écran
  devant(ids) {
    const l = ids.map((id) => this.mag.items.get(id)).filter((i) => i && !i.z && !i.m && !i.vd && (!this.vus.has(i.id) || this.file.includes(i.id))); if (!l.length) return;
    const s = new Set(l.map((i) => i.id)); this.file = [...s, ...this.file.filter((id) => !s.has(id))]; s.forEach((id) => { this.vus.add(id); this.presse.add(id); }); this.tourner();
  }
  // « devant » : photo rangée à l'instant, sous les yeux du propriétaire
  demander(id, vite, devant) { if (vite) this.presse.add(id); if (this.vus.has(id)) { if (vite) { const k = this.file.indexOf(id); if (k > 0) { this.file.splice(k, 1); this.file.unshift(id); } } } else { this.vus.add(id); if (vite || devant) this.file.unshift(id); else this.file.push(id); } this.tourner(); }
  async tourner() {
    if (this.actif) return; this.actif = true;
    while (this.file.length || this.grandes.length) {
      if (!this.file.length) { if (!this.calme() || this.regarde()) { await new Promise((r) => setTimeout(r, 500)); continue; } const g = this.mag.items.get(this.grandes.shift()), t = Date.now(); if (g && g.mp && !g.z) { await this.grande(g).catch((e) => console.error('Miniature impossible :', g.id, e.message)); await new Promise((r) => setTimeout(r, this.partage ? Math.min(5000, Date.now() - t) : 20)); } continue; }
      if (!this.presse.has(this.file[0]) && !this.calme()) { await new Promise((r) => setTimeout(r, 500)); continue; }
      const id = this.file.shift(), i = this.mag.items.get(id);
      if (i && !i.z && i.m !== 1) { try { await this.faire(i); } catch (e) { console.error('Miniature impossible :', id, e.message); } await new Promise((r) => setTimeout(r, 20)); }
      this.vus.delete(id); this.presse.delete(id);
    }
    this.actif = false;
  }
  grande(i) { // l'image d'écran d'un JPEG dont le petit carré existe déjà
    if (!this.enG.has(i.id)) this.enG.set(i.id, (async () => {
      const src = this.mag.chemin(i), tmp = path.join(this.mag.tmp, 'mini-' + i.id + '-g.jpg'), M = this.mag.miniature(i.id, 'm');
      const ok = (await image.reduire(src, tmp, 1600, '1600x1600>', '[Q=80,strip]')) || (await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp));
      if (i.z || !i.mp) { fs.rmSync(tmp, { force: true }); return; }
      if (ok) fs.renameSync(tmp, M); else { fs.rmSync(tmp, { force: true }); fs.copyFileSync(this.mag.miniature(i.id, 's'), M); } delete i.mp; this.mag.ecrire([i], true);
    })().finally(() => this.enG.delete(i.id)));
    return this.enG.get(i.id);
  }
  // Photo pivotée par le propriétaire (« ro » : 90, 180 ou 270 degrés vers la droite). Les fichiers de départ ne changent pas : l'image tournée est une copie, faite à la première demande.
  // « base » : la miniature à tourner ; sans elle, l'original en entier, pour le partage
  async pivotee(i, base, ro) {
    const f = base ? base.replace(/\.jpg$/, '-' + ro + '.jpg') : this.mag.miniature(i.id, 'o-' + ro), src = base || this.mag.chemin(i);
    try { if (plein(f) && fs.statSync(f).mtimeMs >= fs.statSync(src).mtimeMs) return f; } catch (e) { return null; }
    if (!this.enP) this.enP = new Map(); if (!this.enP.has(f)) this.enP.set(f, (async () => {
      const t = path.join(this.mag.tmp, 'pivot-' + path.basename(f)), d = t.replace(/\.jpg$/, '-d.jpg');
      try {
        if (!base && !await image.reduire(src, d, 6000, '6000x6000>', '[Q=95]')) return null; const de = base || d;
        const ok = (await lancer('vips', ['rot', de, t + '[Q=' + (base ? 85 : 93) + ']', 'd' + ro]) && plein(t)) || (await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', de, '-vf', { 90: 'transpose=1', 180: 'hflip,vflip', 270: 'transpose=2' }[ro], '-q:v', '3', t]) && plein(t));
        if (!ok || i.z) return null; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.renameSync(t, f); return f;
      } finally { [t, d].forEach((x) => fs.rmSync(x, { force: true })); }
    })().finally(() => this.enP.delete(f))); return this.enP.get(f);
  }
  // Photo retouchée (« re » : cadre en dix-millièmes, lumière, contraste). Une copie est faite à la première demande ; même calcul que l'aperçu de l'appli (retouche.js).
  // k : « s », « m », ou « o » pour l'original en entier. Rend le fichier, ou rien s'il n'a pas pu être fait
  async retouchee(i, k) {
    const re = i.re, f = this.mag.miniature(i.id, k + '-r' + re.join('_')), src = this.mag.chemin(i), M = this.mag.miniature(i.id, 'm'); if (plein(f)) return f; if (k !== 'o' && i.mp) await this.grande(i);
    const base = k === 's' ? await this.retouchee(i, 'm') : null; if (k === 's' && !base) return null; if (!this.enR) this.enR = new Map(); if (!this.enR.has(f)) this.enR.set(f, (async () => {
      const t = path.join(this.mag.tmp, 'retouche-' + path.basename(f)), d = t.replace(/\.jpg$/, '-d.jpg'), [x, y, w, h, l, c] = re, part = Math.max(w, h) / 1e4;
      try {
        let ok;
        if (k === 's') ok = await lancer('vipsthumbnail', [base, '--vips-concurrency=1', '-s', '400x400', '--smartcrop', 'centre', '-o', t + '[Q=72,strip]']);
        else {
          const cote = k === 'o' ? 6000 : Math.min(6000, Math.ceil(1600 / part)), de = k === 'm' && part > 0.9 ? M : (await image.reduire(src, d, cote, cote + 'x' + cote + '>', '[Q=95]')) ? d : k === 'm' ? M : null; if (!de) return null; // photo recadrée : on repart de l'original, pour qu'elle reste nette
          const v = `val='clip(((pow(val/255,${Math.pow(2, -l / 100).toFixed(5)})-0.5)*${(1 + c / 100 * 0.7).toFixed(5)}+0.5)*255,0,255)'`, n = (q) => (q / 1e4).toFixed(4), F = ['format=rgb24', `crop=max(2\\,iw*${n(w)}):max(2\\,ih*${n(h)}):iw*${n(x)}:ih*${n(y)}`]; if (l || c) F.push('lutrgb=' + ['r', 'g', 'b'].map((z) => v.replace('val=', z + '=')).join(':'));
          ok = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', de, '-map_metadata', '-1', '-vf', F.join(','), '-pix_fmt', 'yuvj444p', '-q:v', '2', t]); if (ok && k === 'o') await lancer('exiftool', ['-q', '-overwrite_original', '-TagsFromFile', src, '-exif:all', '--IFD1:all', '--Orientation', '--ColorSpace', '--ExifImageWidth', '--ExifImageHeight', t]); // l'image partagée garde sa date et son lieu, comme l'original
        }
        if (!ok || !plein(t) || i.z || i.re !== re) return null; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.renameSync(t, f); return f;
      } finally { [t, d].forEach((q) => fs.rmSync(q, { force: true })); }
    })().finally(() => this.enR.delete(f))); return this.enR.get(f);
  }
  // la photo telle que son propriétaire la voit : retouchée, puis pivotée
  async vue(i, k, ro, re) { let f = re && i.re ? await this.retouchee(i, k) : k === 'o' ? null : this.mag.miniature(i.id, k); if (re && i.re && !f) return null; return ro ? this.pivotee(i, f, ro) : f || this.mag.chemin(i); }
  async faire(i) {
    const src = this.mag.chemin(i), S = this.mag.miniature(i.id, 's'), M = this.mag.miniature(i.id, 'm'), tmp = path.join(this.mag.tmp, 'mini-' + i.id + '.jpg');
    fs.mkdirSync(path.dirname(S), { recursive: true });
    if (/\.jpe?g$/i.test(src)) {
      const p = path.join(this.mag.tmp, 'mini-' + i.id + '-v.jpg'), a = [src, '--vips-concurrency=1', '-s', '400x400', '--smartcrop', 'centre'], fin = ['-o', p + '[Q=72,strip]'];
      if (((await lancer('vipsthumbnail', [...a, '-e', 'srgb', ...fin])) && plein(p)) || ((await lancer('vipsthumbnail', [...a, ...fin])) && plein(p))) {
        if (this.mag.items.get(i.id) !== i || i.z || i.m === 1) { fs.rmSync(p, { force: true }); return; }
        if (this.mag.paquet) await this.mag.paquet.oublier(i.id); fs.renameSync(p, S); i.m = 1; delete i.me; i.mp = 1; this.mag.ecrire([i], true); this.grandes.push(i.id); return;
      }
    }
    let grande = false;
    if (i.k === 'v') { for (const s of i.d === undefined || i.d > 2 ? ['1', '0'] : ['0']) { grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-ss', s, '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); if (grande) break; } }
    else { grande = await image.reduire(src, tmp, 1600, '1600x1600>', '[Q=80,strip]');
      if (!grande && !/\.(heic|heif)$/i.test(src)) grande = await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', src, '-frames:v', '1', '-vf', "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', tmp]) && plein(tmp); }
    const petit = path.join(this.mag.tmp, 'mini-' + i.id + '-s.jpg');
    const ok = grande && ((await lancer('vipsthumbnail', [tmp, '-s', '400x400', '--smartcrop', 'centre', '-o', petit + '[Q=72,strip]']) && plein(petit)) || (await lancer('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-i', tmp, '-vf', 'scale=400:400:force_original_aspect_ratio=increase,crop=400:400', '-q:v', '5', petit]) && plein(petit)));
    if (this.mag.items.get(i.id) !== i || i.z || i.m === 1) { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); return; }
    if (ok) { fs.renameSync(tmp, M); if (this.mag.paquet) await this.mag.paquet.oublier(i.id); fs.renameSync(petit, S); i.m = 1; delete i.me; } else { fs.rmSync(tmp, { force: true }); fs.rmSync(petit, { force: true }); i.m = 2; i.me = MOTEUR; } // 2 : fichier illisible, original gardé
    this.mag.ecrire([i], true);
  }
}
module.exports = { Minis };
