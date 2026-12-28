// Contrôle des fichiers : chaque photo et vidéo est relue une fois sur le disque et comparée à l'empreinte prise à son arrivée (l'identifiant en est le début).
// Lecture seule et lente : rien n'est modifié ni effacé, les caméras et l'appli passent avant. Reprend où il en était après un redémarrage.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto');
const dors = (n) => new Promise((r) => setTimeout(r, n)), PAQUET = 1 << 20;

// Un JPEG complet porte une marque de fin. S'il n'y en a aucune dans sa seconde moitié, il s'arrête en route (déjà abîmé avant d'arriver ici).
async function sansFin(fh, taille) {
  const n = Math.min(taille >> 1, 4 << 20); if (n < 2) return true; const b = Buffer.alloc(n); let p = 0;
  while (p < n) { const { bytesRead } = await fh.read(b, p, n - p, taille - n + p); if (!bytesRead) break; p += bytesRead; } return b.indexOf(Buffer.from([0xff, 0xd9])) < 0;
}
class Controle {
  constructor(mag, { occupe, pause = 1.5 }) {
    Object.assign(this, { mag, occupe, pause }); this.f = path.join(mag.prive, 'controle.txt'); this.faits = new Map(); this.actif = false; this.attend = false; this.fin = false;
    let t = ''; try { t = fs.readFileSync(this.f, 'utf8'); } catch (e) { /* jamais lancé */ } for (const l of t.split('\n')) { const [id, r] = l.split(' '); if (/^[0-9a-f]{20}$/.test(id) && ['ok', 'abime', 'absent', 'court'].includes(r)) this.faits.set(id, r); else if (r === 'relire') this.faits.delete(id); } if (t && !t.endsWith('\n')) fs.appendFileSync(this.f, '\n');
  }
  async souffler() { while (this.occupe() && !this.fin) { this.attend = true; await dors(2000); } this.attend = false; }
  async empreinte(i) {
    const fh = await fsp.open(this.mag.chemin(i), 'r'), h = crypto.createHash('sha256'), b = Buffer.alloc(PAQUET);
    try {
      for (let p = 0; ;) { if (this.fin) return null; await this.souffler(); const t = Date.now(), { bytesRead } = await fh.read(b, 0, PAQUET, p); if (!bytesRead) break; h.update(b.subarray(0, bytesRead)); p += bytesRead; await dors(Math.min(1000, 5 + (Date.now() - t) * this.pause)); }
      return { h: h.digest('hex').slice(0, 20), court: /\.jpe?g$/i.test(i.p) && await sansFin(fh, (await fh.stat()).size) };
    } finally { await fh.close(); }
  }
  async un(i) {
    for (let essai = 0; ; essai++) { // au moindre doute, on relit
      let r; try { // une copie gardée à la place de son original : son empreinte est prise à la première lecture, puis comparée
        const e = await this.empreinte(i); if (!e) return null; if (i.so && !i.h && e.h !== i.id) { i.h = e.h; this.mag.ecrire([i], true); } r = e.h !== (i.so ? i.h : i.id) ? 'abime' : e.court ? 'court' : 'ok'; } catch (e) { r = e.code === 'ENOENT' ? 'absent' : 'abime'; if (['EIO', 'ENOTCONN', 'ESTALE'].includes(e.code)) throw e; }
      if (r !== 'ok' && !fs.existsSync(path.join(this.mag.prive, 'disque'))) throw new Error('disque absent'); // jamais un verdict sans le disque
      if (i.z || r === 'ok' || r === 'court' || essai) return r; await dors(1000); // déplacée ou effacée pendant la lecture : la fiche dit où elle est
    }
  }
  async tic() {
    if (this.actif || this.occupe()) return; this.actif = true;
    try {
      for (const i of [...this.mag.items.values()]) { if (this.fin) return; if (i.z || this.faits.has(i.id)) continue; await this.souffler(); const r = await this.un(i); if (!r || i.z) continue; this.faits.set(i.id, r); fs.appendFileSync(this.f, i.id + ' ' + r + '\n'); if (r !== 'ok') console.error('Contrôle :', i.id, r); }
    } catch (e) { console.error('Contrôle interrompu, il reprendra :', e.code || e.message); } finally { this.actif = false; }
  }
  relire(id) { this.faits.delete(id); try { fs.appendFileSync(this.f, id + ' relire\n'); } catch (e) { /* relue de toute façon au prochain démarrage */ } }
  resume() { let total = 0, faits = 0; const l = []; for (const i of this.mag.items.values()) { if (i.z) continue; total++; const r = this.faits.get(i.id); if (!r) continue; faits++; if (r !== 'ok') l.push({ id: this.mag.versions.principale(i).id, n: i.n, r }); } return { total, faits, attend: this.attend || !this.actif, n: l.length, liste: l.slice(0, 500) }; }
}
module.exports = { Controle };
