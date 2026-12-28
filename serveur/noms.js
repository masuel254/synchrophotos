// Redonne leur vrai nom aux lieux des photos déjà rangées, quand la liste des lieux s'améliore. Les positions ne changent pas, un nom donné à la main (nv) non plus.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), lieux = require('./lieux');
const REGLE = 1; // à augmenter quand la liste ou la façon de nommer change
class Noms {
  constructor(mag, { occupe }) { Object.assign(this, { mag, occupe, actif: false, fini: false }); this.f = path.join(mag.prive, 'noms-lieux.json'); try { this.fini = JSON.parse(fs.readFileSync(this.f, 'utf8')).regle === REGLE; } catch (e) { /* jamais fait */ } }
  async tic() {
    if (this.fini || this.actif || this.occupe()) return; this.actif = true; const memo = new Map(); let ch = [], n = 0;
    try {
      for (const id of [...this.mag.items.keys()]) {
        const i = this.mag.items.get(id); if (++n % 200 === 0) await new Promise((r) => setImmediate(r)); if (!i || i.z || i.la === undefined || i.nv) continue;
        const k = i.la.toFixed(4) + ',' + i.lo.toFixed(4); if (!memo.has(k)) memo.set(k, lieux.chercher(i.la, i.lo)); const l = memo.get(k); if (!l || ['v', 'c', 'vr', 'vc', 'vp'].every((x) => i[x] === l[x])) continue;
        this.mag.nommer(i, l); ch.push(i); if (ch.length >= 500) { this.mag.ecrire(ch); ch = []; while (this.occupe()) await new Promise((r) => setTimeout(r, 1000)); }
      }
      if (ch.length) this.mag.ecrire(ch); await fsp.writeFile(this.f, JSON.stringify({ regle: REGLE })); this.fini = true;
    } catch (e) { console.error('Noms des lieux :', e.message); } finally { this.actif = false; }
  }
}
module.exports = { Noms };
