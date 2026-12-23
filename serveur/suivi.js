// Suivi en direct du raccourci de l'iPhone : il vérifie chaque photo, puis envoie celles qui manquent. On compte ce qui passe.
// Le total est facultatif : le raccourci peut l'ajouter à l'adresse (« &total= »). Sans lui, tout marche pareil.
// Le fichier « activite.json » sert aussi à l'installation : tant qu'il est récent, aucune mise à jour ne coupe la copie.
'use strict';
const fs = require('fs'), path = require('path');
const PAUSE = 10 * 60e3, VIVANT = 2 * 60e3;

class Suivi {
  constructor(prive) { this.f = path.join(prive, 'activite.json'); this.c = null; this.ecrit = 0; this.envois = 0; this.rangs = new Map(); try { this.c = JSON.parse(fs.readFileSync(this.f, 'utf8')); } catch (e) { /* aucune copie connue */ } }
  neuve() { const t = Date.now(); this.rangs.clear(); this.dernier = 0; this.c = { debut: t, t, premiere: '', verifiees: 0, envoyees: 0, deja: 0, erreurs: 0, total: 0 }; }
  passer() { const t = Date.now(); if (!this.c || (!this.envois && t - this.c.t > PAUSE)) this.neuve(); this.c.t = t; if (t - this.ecrit > 10000) this.sauver(); }
  sauver() { if (!this.c) return; this.ecrit = Date.now(); try { fs.writeFileSync(this.f, JSON.stringify(this.c)); fs.utimesSync(this.f, new Date(), new Date(this.c.t)); } catch (e) { console.error('Suivi :', e.message); } }
  repos() { return this.envois ? 0 : this.c ? Date.now() - this.c.t : Infinity; } // temps écoulé depuis la dernière activité
  total(v) { const n = +String(v || '').replace(/[^0-9]/g, ''); if (n > 0 && n < 1e7) { this.passer(); this.c.total = n; } }
  // combien de fois ce nom et cette date sont passés pendant cette copie, celle-ci comprise
  rang(cle) { if (!this.c || cle === this.c.premiere || (!this.envois && Date.now() - this.c.t > PAUSE)) this.neuve(); this.passer(); const n = (this.rangs.get(cle) || 0) + 1; this.rangs.set(cle, n); return n; }
  // où passe le temps d'un envoi : réseau (l'iPhone envoie), Freebox (écriture et rangement), et le reste entre deux envois (l'iPhone prépare la photo suivante)
  mesurer(reseau, freebox, octets) { const t = Date.now(), m = (this.c.mes = this.c.mes || { n: 0, reseau: 0, freebox: 0, octets: 0, iphone: 0 }); if (this.dernier) m.iphone += Math.max(0, Math.min(60e3, t - this.dernier - reseau - freebox)); this.dernier = t; m.n++; m.reseau += reseau; m.freebox += freebox; m.octets += octets; }
  // liste vérifiée d'un seul coup : il ne reste que les envois à compter
  refuser(texte) { this.rejet = { t: Date.now(), texte }; } // affiché dans Sauvegarde : sinon l'échec du raccourci resterait invisible
  liste(n, aEnvoyer) { this.neuve(); this.rejet = null; Object.assign(this.c, { total: n, verifiees: n - aEnvoyer, deja: n - aEnvoyer, base: n - aEnvoyer }); this.sauver(); }
  verifier(cle, deja) { this.passer(); if (!this.c.premiere) this.c.premiere = cle; this.c.verifiees++; if (deja) this.c.deja++; } // la première photo revient : le raccourci a été relancé
  debutEnvoi() { this.passer(); this.envois++; this.bat = this.bat || setInterval(() => this.passer(), 20000); } // une longue vidéo compte comme une activité
  finEnvoi(r) { this.envois--; this.passer(); if (this.c.base !== undefined && this.c.verifiees < this.c.total) this.c.verifiees++; if (!r) this.c.erreurs++; else if (r.nouveau) this.c.envoyees++; else this.c.deja++; if (!this.envois) { clearInterval(this.bat); this.bat = null; } }
  resume() {
    const c = this.c, rejet = this.rejet && (!c || c.t < this.rejet.t) ? { texte: this.rejet.texte, age: Date.now() - this.rejet.t } : null; if (!c) return { copie: null, rejet }; const age = Date.now() - c.t, fini = !!c.total && c.verifiees >= c.total && !this.envois && age > 5000, encours = !fini && (this.envois > 0 || age < VIVANT);
    const reste = encours && c.total > c.verifiees && c.verifiees - (c.base || 0) >= (c.base === undefined ? 20 : 5) ? Math.round((c.t - c.debut) / (c.verifiees - (c.base || 0)) * (c.total - c.verifiees)) : null;
    return { rejet, copie: { liste: c.base !== undefined, verifiees: c.verifiees, envoyees: c.envoyees, deja: c.deja, erreurs: c.erreurs, total: c.total, mes: c.mes || null, age, encours, fini, reste } };
  }
}
module.exports = { Suivi };
