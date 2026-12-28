// Prévient l'iPhone quand ses nouvelles photos n'arrivent plus. La Freebox ne voit pas la photothèque : elle juge d'après les passages du raccourci.
// La notification part directement de la Freebox vers le service du navigateur (Apple pour l'iPhone). Le texte est chiffré pour l'iPhone, et ne contient de toute façon
// ni nom de photo, ni date, ni lieu, ni prénom. Une seule notification par problème, puis un rappel par semaine s'il dure.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const JOUR = 864e5, RAPPEL = 7, CHOIX = [1, 2, 3, 5, 7, 14], b64 = (x) => Buffer.from(x).toString('base64url');
const SERVICES = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//; // jamais une autre adresse
const jours = (n) => n + (n > 1 ? ' jours' : ' jour');

// texte chiffré pour un seul téléphone (RFC 8291)
function chiffrer(texte, cles) {
  const leur = Buffer.from(cles.p256dh, 'base64url'), auth = Buffer.from(cles.auth, 'base64url'), e = crypto.createECDH('prime256v1'), notre = e.generateKeys(), sel = crypto.randomBytes(16);
  const h = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n)), ikm = h(e.computeSecret(leur), auth, Buffer.concat([Buffer.from('WebPush: info\0'), leur, notre]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', h(ikm, sel, 'Content-Encoding: aes128gcm\0', 16), h(ikm, sel, 'Content-Encoding: nonce\0', 12)), corps = Buffer.concat([c.update(texte, 'utf8'), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
  return Buffer.concat([sel, Buffer.from([0, 0, 16, 0, notre.length]), notre, corps]);
}

class Alertes {
  constructor(prive, preuve, { essai = '' } = {}) {
    this.f = path.join(prive, 'alertes.json'); this.preuve = preuve; this.essai = essai; this.e = { jours: 3, abonnes: [], depuis: 0, dit: null }; try { Object.assign(this.e, JSON.parse(fs.readFileSync(this.f, 'utf8'))); } catch (x) { /* jamais activées */ }
  }
  sauver() { const n = this.f + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.e), { mode: 0o600 }); fs.renameSync(n, this.f); }
  cle() { // identité de cette Freebox auprès du service de notifications, fabriquée ici une fois
    if (!this.e.cle) { const k = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }); this.e.cle = k; this.sauver(); }
    const k = this.e.cle; return b64(Buffer.concat([Buffer.from([4]), Buffer.from(k.x, 'base64url'), Buffer.from(k.y, 'base64url')]));
  }
  resume() { return { actif: this.e.abonnes.length > 0, jours: this.e.jours }; }
  permis(u) { return typeof u === 'string' && u.length < 2000 && (SERVICES.test(u) || (!!this.essai && u.startsWith(this.essai))); }
  regler(n) { if (!CHOIX.includes(n)) throw new Error('nombre de jours incorrect'); this.e.jours = n; this.e.dit = null; this.sauver(); }
  async abonner(a) {
    const c = a && a.keys; if (!a || !this.permis(a.endpoint) || !c || Buffer.from(String(c.p256dh), 'base64url').length !== 65 || Buffer.from(String(c.auth), 'base64url').length !== 16) throw new Error('Ce téléphone n\'a pas donné une adresse de notification connue.');
    const x = { u: a.endpoint, p256dh: c.p256dh, auth: c.auth }; await this.envoyer(x, 'Les alertes sont activées. Tu seras prévenu si les photos n\'arrivent plus.'); // l'essai d'abord : on ne garde que ce qui marche
    if (!this.e.abonnes.length) { this.e.depuis = Date.now(); this.e.dit = null; } this.e.abonnes = [...this.e.abonnes.filter((y) => y.u !== x.u), x].slice(-10); this.sauver();
  }
  desabonner(u) { this.e.abonnes = this.e.abonnes.filter((y) => y.u !== u); this.sauver(); }
  async envoyer(x, texte) {
    const pub = this.cle(), tete = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: new URL(x.u).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:alerte@example.com' }));
    const jeton = tete + '.' + crypto.sign('sha256', Buffer.from(tete), { key: crypto.createPrivateKey({ key: this.e.cle, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
    let r; try { r = await fetch(x.u, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20e3), headers: { Authorization: `vapid t=${jeton}, k=${pub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: chiffrer(JSON.stringify({ texte }), x) }); } catch (e) { throw new Error('La Freebox n\'a pas pu joindre le service de notifications.'); }
    if (r.status === 404 || r.status === 410) { const e = new Error('Ce téléphone n\'accepte plus les notifications.'); e.fini = true; throw e; } if (!r.ok) throw new Error('Le service de notifications a refusé l\'envoi (' + r.status + (await r.text().then((t) => (/"reason":"(\w+)"/.exec(t) || [])[1], () => '') || '').replace(/^(?=.)/, ' ') + ').');
  }
  // ce qui ne va pas en ce moment : null, ou une phrase sans rien de personnel
  probleme(ici = Date.now()) {
    const n = this.e.jours, p = this.preuve.e, passage = p.passage, vieux = (t) => Math.floor((ici - t) / JOUR), perdues = [...this.preuve.manque.values()].filter((x) => vieux(x.depuis || x.vu) >= n).length;
    if (perdues) return { q: 'manque', texte: perdues === 1 ? 'Une photo de l\'iPhone n\'est toujours pas arrivée après ' + jours(n) + '. Ouvre Sauvegarde pour la voir.' : perdues + ' photos de l\'iPhone ne sont toujours pas arrivées après ' + jours(n) + '. Ouvre Sauvegarde pour les voir.' };
    const fini = Math.max(p.fini || 0, passage && (passage.fini || !passage.total) ? passage.t : 0), d = Math.max(fini, this.e.depuis || 0), k = vieux(d); if (k < n) return null; // jamais plus tôt que l'activation
    return passage && passage.t > fini && vieux(passage.t) < n ? { q: 'coupe', texte: 'L\'envoi des photos s\'arrête avant la fin depuis ' + jours(k) + '. Relance le raccourci en gardant l\'iPhone déverrouillé.' } : { q: 'silence', texte: 'Aucune nouvelle de l\'iPhone depuis ' + jours(k) + '. Lance le raccourci pour envoyer tes nouvelles photos.' };
  }
  async verifier(ici = Date.now()) {
    if (this.actif || !this.e.abonnes.length) return; const h = +new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' }).formatToParts(ici).find((x) => x.type === 'hour').value; if (h < 9 || h >= 21) return; this.actif = true; // jamais la nuit
    try {
      const p = this.probleme(ici), d = this.e.dit; if (!p) { if (d) { this.e.dit = null; this.sauver(); } return; } if (d && ici - d.t < RAPPEL * JOUR) return;
      let recu = 0; for (const x of [...this.e.abonnes]) try { await this.envoyer(x, p.texte); recu++; } catch (e) { console.error('Alerte :', e.message); if (e.fini) this.desabonner(x.u); } if (recu) { this.e.dit = { q: p.q, t: ici }; this.sauver(); }
    } finally { this.actif = false; }
  }
}
module.exports = { Alertes, CHOIX };
