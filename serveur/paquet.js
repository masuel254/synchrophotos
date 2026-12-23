// Toutes les petites vignettes rangées à la suite dans un seul fichier, des plus récentes aux plus anciennes.
// Ouvrir un petit fichier par vignette demande au disque dur plusieurs déplacements ; ici, un seul en ramène une quinzaine, voisines à l'écran.
// Ce n'est qu'une copie : chaque vignette garde son fichier, et en cas de doute c'est lui qui est lu.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path');
const BLOC = 1 << 18, GARDES = 40; // blocs de 256 Ko, 10 Mo en mémoire au plus
const jpg = (b) => b.length > 100 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
const lireA = (fd, n, pos) => new Promise((ok, ko) => { const b = Buffer.allocUnsafe(n); fs.read(fd, b, 0, n, pos, (e, lu) => (e ? ko(e) : ok(b.subarray(0, lu)))); });
const ecrireA = (fd, b, pos) => new Promise((ok, ko) => { const suite = (a) => fs.write(fd, b, a, b.length - a, pos + a, (e, n) => (e ? ko(e) : a + n < b.length ? suite(a + n) : ok())); suite(0); });

class Paquet {
  constructor(mag, { reserve = 0 } = {}) {
    this.mag = mag; this.reserve = reserve; this.carte = new Map(); this.blocs = new Map(); this.verrou = Promise.resolve(); this.actif = false; this.reste = 0; this.calme = () => true; this.fd = null;
    this.f = path.join(mag.prive, 'vignettes.bin'); this.x = path.join(mag.prive, 'vignettes.txt');
    try {
      this.fd = fs.openSync(this.f, fs.constants.O_RDWR | fs.constants.O_CREAT, 0o600); this.fin = fs.fstatSync(this.fd).size;
      let t = ''; try { t = fs.readFileSync(this.x, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      for (const l of t.split('\n')) { const m = /^([0-9a-f]{20}) (\d+) (\d+)$/.exec(l); if (!m) continue; if (+m[3] && +m[2] + +m[3] <= this.fin) this.carte.set(m[1], [+m[2], +m[3]]); else this.carte.delete(m[1]); }
      if (t && !t.endsWith('\n')) fs.appendFileSync(this.x, '\n'); // dernière ligne coupée par une panne de courant
    } catch (e) { console.error('Paquet de vignettes indisponible :', e.message); this.fd = null; this.carte.clear(); }
  }
  bloc(n) { // les demandes voisines partagent la même lecture
    let p = this.blocs.get(n); if (p) this.blocs.delete(n); else { p = lireA(this.fd, BLOC, n * BLOC); p.catch(() => this.blocs.delete(n)); }
    this.blocs.set(n, p); if (this.blocs.size > GARDES) this.blocs.delete(this.blocs.keys().next().value); return p;
  }
  perimer(pos, len) { for (let n = Math.floor(pos / BLOC); n * BLOC < pos + len; n++) this.blocs.delete(n); }
  async lire(id) { // la vignette, ou null s'il faut lire son fichier
    const e = this.carte.get(id); if (!e || this.fd === null) return null; const [pos, len] = e;
    try {
      const a = Math.floor(pos / BLOC), z = Math.floor((pos + len - 1) / BLOC), l = []; for (let n = a; n <= z; n++) l.push(this.bloc(n));
      let b = Buffer.concat(await Promise.all(l)).subarray(pos - a * BLOC, pos - a * BLOC + len); if (b.length === len && jpg(b)) return b;
      b = await lireA(this.fd, len, pos); if (b.length === len && jpg(b)) return b; // bloc lu juste avant une écriture
    } catch (x) { console.error('Paquet de vignettes :', x.message); }
    if (this.carte.get(id) === e) this.carte.delete(id); return null;
  }
  file(f) { const p = this.verrou.then(f); this.verrou = p.catch(() => {}); return p; }
  ajouter(id, b) {
    return this.file(async () => {
      const i = this.mag.items.get(id); if (this.fd === null || !jpg(b) || this.carte.has(id) || !i || i.z || i.m !== 1) return;
      const pos = this.fin; await ecrireA(this.fd, b, pos); this.fin = pos + b.length; this.perimer(pos, b.length);
      await fsp.appendFile(this.x, id + ' ' + pos + ' ' + b.length + '\n'); this.carte.set(id, [pos, b.length]);
    });
  }
  oublier(id) { // photo effacée ou vignette refaite : l'image est vraiment effacée du paquet
    return this.file(async () => { const e = this.carte.get(id); if (!e || this.fd === null) return; this.carte.delete(id); await ecrireA(this.fd, Buffer.alloc(e[1]), e[0]); this.perimer(e[0], e[1]); await fsp.appendFile(this.x, id + ' 0 0\n'); }).catch((e) => console.error('Paquet de vignettes :', e.message));
  }
  async remplir() { // en arrière-plan, une par une, seulement quand rien d'autre n'a besoin du disque
    if (this.actif || this.fd === null) return; this.actif = true;
    try {
      const l = [...this.mag.items.values()].filter((i) => i.m === 1 && !i.z && !i.vd && !this.carte.has(i.id)).sort((a, b) => b.t - a.t); this.reste = l.length;
      for (let n = 0; n < l.length; n++) {
        while (!this.calme()) await new Promise((r) => setTimeout(r, 500));
        if (n % 200 === 0 && this.mag.libre() < this.reserve) break;
        const i = l[n]; this.reste = l.length - n - 1; if (i.z || i.m !== 1 || this.carte.has(i.id)) continue;
        let b = null; try { b = await fsp.readFile(this.mag.miniature(i.id, 's')); } catch (e) { if (e.code !== 'ENOENT') throw e; } if (b) await this.ajouter(i.id, b);
        await new Promise((r) => setTimeout(r, 15));
      }
    } catch (e) { console.error('Paquet de vignettes :', e.message); } finally { this.actif = false; }
  }
}
module.exports = { Paquet };
