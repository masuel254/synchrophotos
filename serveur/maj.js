// « Mettre à jour maintenant ». Ce serveur n'a pas le droit de se modifier lui-même : il pose seulement une demande vide dans un petit
// dossier en mémoire, et le système lance alors l'installation habituelle (installer.sh), la même que toutes les 15 minutes.
// Une copie en cours n'est jamais coupée : la demande attend, puis part toute seule une fois le calme revenu.
'use strict';
const fs = require('fs'), path = require('path');
const CALME = 5 * 60e3 + 15e3; // un peu plus que les 5 minutes exigées par installer.sh, qui revérifie de son côté

class Maj {
  // attente() : temps restant, en ms, avant de pouvoir redémarrer sans couper un envoi
  constructor({ dossier, adresse, version, attente }) { Object.assign(this, { dossier, adresse, version, attente }); this.neuve = ''; this.vu = 0; this.voulue = false; }
  possible() { return !!(this.dossier && this.adresse && fs.existsSync(path.join(this.dossier, 'pret'))); }
  async chercher() {
    if (!this.adresse || Date.now() - this.vu < 20e3) return; this.vu = Date.now();
    try { const r = await fetch(this.adresse, { signal: AbortSignal.timeout(10e3), headers: { 'cache-control': 'no-cache' } }), v = r.ok && (await r.json()).version; this.neuve = /^[0-9][0-9.]{0,20}$/.test(v) ? v : ''; } catch (e) { this.neuve = ''; }
  }
  resultat() { try { const f = path.join(this.dossier, 'resultat'); return { texte: fs.readFileSync(f, 'utf8').trim().slice(0, 200), t: fs.statSync(f).mtimeMs }; } catch (e) { return null; } }
  async etat() { await this.chercher(); return { ici: this.version, neuve: this.neuve, possible: this.possible(), voulue: this.voulue, attente: this.attente(), resultat: this.possible() ? this.resultat() : null }; }
  demander() { this.voulue = true; this.tic(); }
  tic() { if (!this.voulue || this.attente() > 0) return; this.voulue = false; try { fs.writeFileSync(path.join(this.dossier, 'demande'), ''); } catch (e) { console.error('Mise à jour :', e.message); } }
}
module.exports = { Maj, CALME };
