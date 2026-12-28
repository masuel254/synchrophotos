// Jusqu'où les photos de l'iPhone sont-elles sauvegardées ? Seulement ce qui est prouvé : l'appli ne peut pas lire la photothèque de l'iPhone.
// Le raccourci annonce combien de photos il a trouvées, puis demande pour chacune si elle est là. Quand toutes ont eu leur réponse et que celles
// qui manquaient sont arrivées, la période qui va de la plus ancienne à l'heure du passage est notée comme sauvegardée.
// Un passage coupé, sans total ou avec une photo manquante ne prouve rien. Heures : celles de la montre, comme les dates des photos.
'use strict';
const fs = require('fs'), path = require('path'), { murale } = require('./meta');
const PAUSE = 10 * 60e3, JOUR = 864e5, GARDES = 500;

class Preuve {
  constructor(prive) { this.f = path.join(prive, 'preuve.json'); this.p = null; this.e = { periodes: [], manque: [], passage: null }; try { Object.assign(this.e, JSON.parse(fs.readFileSync(this.f, 'utf8'))); } catch (e) { /* jamais vérifié */ } this.manque = new Map(this.e.manque.map((x) => [x.cle, x])); }
  sauver() { this.e.manque = [...this.manque.values()].slice(-GARDES); const n = this.f + '.neuf'; try { fs.writeFileSync(n, JSON.stringify(this.e), { mode: 0o600 }); fs.renameSync(n, this.f); } catch (e) { console.error('Preuve non enregistrée :', e.message); } }
  neuf(total, ici) { this.p = { t: ici, total, l: [], attend: new Set() }; this.e.passage = { t: ici, total, fini: false }; }
  // une photo demandée par le raccourci. « total » : combien il en a trouvé ; « la » : elle est déjà sur la Freebox
  demande(x, ici = Date.now()) {
    const p0 = this.p; if (!p0 || p0.fini || ici - p0.t > PAUSE || p0.total !== x.total) this.neuf(x.total, ici); const p = this.p, l = p.l; p.t = ici;
    // une photo revient : le raccourci a été relancé, on oublie ce qui précède. Deux fois de suite, ce sont deux photos de même nom et même seconde, sauf au tout début.
    if (l.length < 2 || l[l.length - 1].cle !== x.cle) { let k = l.length - 1; while (k >= 0 && l[k].cle !== x.cle) k--; if (k >= 0) l.splice(0, k + 1); }
    l.push({ cle: x.cle, t: x.t || null, vu: ici }); this.note(p, x, ici); this.conclure(ici);
  }
  // toute la liste d'un coup (version rapide)
  liste(l, ici = Date.now()) { this.neuf(l.length, ici); const p = this.p; for (const x of l) { p.l.push({ cle: x.cle, t: x.t || null, vu: ici }); this.note(p, x, ici); } this.conclure(ici); this.sauver(); }
  note(p, { cle, nom, t, la }, ici) { const av = this.manque.get(cle); this.manque.delete(cle); if (la) p.attend.delete(cle); else { p.attend.add(cle); this.manque.set(cle, { cle, nom: String(nom).slice(0, 120), t: t || null, vu: ici, depuis: av ? av.depuis || av.vu : ici }); if (!this.ts) { this.ts = setTimeout(() => { this.ts = null; this.sauver(); }, 3000); this.ts.unref(); } } }
  // photo reçue et rangée sur le disque
  recue(cle, ici = Date.now()) { const la = this.manque.delete(cle), p = this.p; if (p) { p.attend.delete(cle); p.t = ici; this.conclure(ici); } if (la) this.sauver(); }
  // arrivées par un autre chemin (choisies dans l'appli, dépôt Google), ou plus sur l'iPhone d'après le propriétaire
  revoir(la) { let n = 0; for (const [k, x] of this.manque) if (la(x)) { this.manque.delete(k); if (this.p) this.p.attend.delete(k); n++; } if (n) { if (this.p) this.conclure(Date.now()); this.sauver(); } }
  oublier() { this.manque.clear(); this.sauver(); }
  conclure(ici) {
    const p = this.p; if (p.fini || !p.total || p.l.length < p.total) return; const vus = new Set(p.l.map((x) => x.cle)); for (const k of p.attend) if (vus.has(k)) return;
    const debut = p.l[0].vu, min = p.l.reduce((m, x) => (x.t && x.t < m ? x.t : m), Infinity); p.fini = true; this.e.fini = debut; this.e.passage = { t: debut, total: p.total, fini: true };
    if (min < Infinity) {
      const a = murale(debut), de = Math.min(min, a); // une photo qui manquait et que le raccourci ne trouve plus n'est plus sur l'iPhone
      for (const [k, x] of this.manque) if (!vus.has(k) && x.t && x.t >= de && x.t <= a) this.manque.delete(k);
      let n = { de, a }; const l = []; for (const q of this.e.periodes.slice().reverse()) if (n.de <= q.a + (a - q.a <= JOUR ? JOUR : 0) && q.de <= n.a) n = { de: Math.min(n.de, q.de), a: Math.max(n.a, q.a) }; else l.push(q); // moins d'un jour entre deux passages : le raccourci regarde toujours au moins un jour en arrière
      this.e.periodes = [...l, n].sort((x, y) => x.a - y.a).slice(-20);
    } this.sauver();
  }
  resume(ici = Date.now()) {
    const l = this.e.periodes, d = l[l.length - 1] || null, p = this.p, t = this.e.passage, m = [...this.manque.values()].sort((a, b) => (b.t || 0) - (a.t || 0));
    return { periode: d, trous: l.slice(0, -1).map((x, k) => ({ de: x.a, a: l[k + 1].de })).slice(-5), manque: m.length, liste: m.slice(0, 100).map((x) => ({ nom: x.nom, t: x.t })), age: d ? Math.max(0, murale(ici) - d.a) : null, encours: !!p && !p.fini && !!p.total && ici - p.t < 2 * 60e3, sansTotal: !!t && !t.total, coupe: !!t && !!t.total && !t.fini && !(p && !p.fini && ici - p.t < 2 * 60e3) };
  }
}
module.exports = { Preuve };
