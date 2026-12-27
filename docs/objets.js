// Ce qu'il y a sur les photos : la Freebox les a regardées et range chacune sous des mots (plage, chien, neige…). La recherche croise ces mots avec les prénoms, les villes et les années.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const OB = {
  l: null, ph: new Map(), t: 0, // l : les mots connus ; ph : les photos de chaque mot, demandées à la Freebox quand on le cherche
  lire() { if (!OB.l) { try { OB.l = JSON.parse(localStorage.getItem('objets')); } catch (e) { OB.l = null; } } return OB.l; },
  // rend « vrai » si quelque chose a changé
  async charger() {
    if (Date.now() - OB.t < 60e3) return false; OB.t = Date.now(); const avant = JSON.stringify(OB.lire()?.mots), r = await api('GET', 'objets'); OB.l = r; try { localStorage.setItem('objets', JSON.stringify(r)); } catch (e) { /* mémoire de l'iPhone pleine */ }
    if (JSON.stringify(r.mots) === avant) return false; OB.ph.clear(); return true;
  },
  // les mots de la liste écrits dans la recherche ; « w » : les rangs des mots de la phrase qu'ils couvrent (« coucher de soleil » en prend deux)
  trouver(mots, liste = OB.lire()?.mots || []) {
    const r = [], simple = (s) => s.replace(/s$/, ''), m = mots.map(simple);
    for (const o of liste) for (const nom of o.m) { const n = motsDe(nom).map(simple); if (!n.length) continue; for (let k = 0; k + n.length <= m.length; k++) if (n.every((x, j) => x === m[k + j])) r.push({ mot: o.m[0], n: o.n, w: n.map((_, j) => k + j) }); }
    // « marché de Noël » ne cherche pas en plus « marché » et « Noël »
    return r.filter((a, i) => !r.some((b) => b.w.length > a.w.length && a.w.every((x) => b.w.includes(x))) && r.findIndex((b) => b.mot === a.mot && b.w[0] === a.w[0]) === i);
  },
  async photos(mot) { let s = new Set(); try { s = new Set((await api('GET', 'objets?mot=' + encodeURIComponent(mot))).ids); } catch (e) { setTimeout(() => OB.ph.delete(mot), 5000); /* Freebox injoignable : redemandé plus tard */ } OB.ph.set(mot, s); },
  grand: (m) => m.charAt(0).toUpperCase() + m.slice(1),
  // on peut chercher ces mots, mais les proposer n'aide pas
  TAIRE: new Set(['selfie', 'portrait', 'groupe', 'enfant', 'document', 'capture d\'écran', 'ticket', 'chaise', 'lunettes de soleil', 'chapeau', 'maillot de bain', 'hôpital', 'nuit', 'chambre', 'salon', 'vieille photo']),
  // pour la page Recherche vide : ce qui revient le plus souvent, à toucher
  rang() {
    const l = (OB.lire()?.mots || []).filter((o) => o.n > 2 && E.items.get(o.c) && !OB.TAIRE.has(o.m[0])).sort((a, b) => b.n - a.n).slice(0, 24); if (l.length < 3) return '';
    return titre('Sur tes photos') + `<div class="rang souvenirs">${l.map((o) => `<button class="souvenir" data-mot="${esc(o.m[0])}">${imgde(E.items.get(o.c))}<span>${esc(OB.grand(o.m[0]))}</span></button>`).join('')}</div>`;
  },
  // où en est la Freebox, en une phrase
  etat: (e) => (e && e.etat !== 'prevu' ? PE.nuit(e) : e && e.cause ? 'En attente : ' + e.cause : 'Commence toute seule d\'ici 20 minutes'),
  // tout est regardé : la ligne n'a plus rien à dire. Quelques photos du jour ne la font pas revenir, sauf si le travail est arrêté ou n'avance plus depuis deux jours
  utile(e) { const reste = Math.max(0, (e.total || 0) - (e.faits || 0)); return !e.total || (reste > 0 && (reste > 200 || !!e.stop || e.etat === 'abandon' || e.etat === 'arret' || e.vu > 2 * 864e5)); },
  ligne: (e) => (e && OB.utile(e) ? ligne('loupe', 'Reconnaissance des images', OB.etat(e), '', 'id="obj"') : ''),
  bilan(e) {
    const reste = Math.max(0, (e.total || 0) - (e.faits || 0)), heures = e.ms && reste ? Math.ceil(reste * e.ms / 3600e3) : 0, coupe = e.stop || e.etat === 'abandon';
    feuille(`<h1>Reconnaissance des images</h1><div class="lignes" style="padding:14px 0">${ligne('lune', OB.etat(e), heures && !coupe ? 'Encore environ ' + pl(heures, 'heure') + ' de travail au calme' : '')}${e.ms ? ligne('horloge', (e.ms / 1000).toFixed(1).replace('.', ',') + ' s par photo', e.libreMin ? nb(e.memoire) + ' Mo de mémoire utilisés, ' + nb(e.libreMin) + ' Mo encore libres' : '') : ''}</div><p>Ta Freebox regarde chaque photo et note ce qu'il y a dessus : une plage, un chien, de la neige, un gâteau. Dans la Recherche, tu peux ensuite écrire un prénom suivi d'un de ces mots, avec une ville ou une année.</p><p>Elle se trompe parfois. Tout se passe chez toi, rien n'est envoyé ailleurs. Les caméras, les visages et le contrôle des fichiers passent avant.</p><div class="bloc"><button class="bouton${coupe ? '' : ' clair'}" id="oa">${coupe ? 'Reprendre' : 'Arrêter'}</button></div>`, (f) => {
      $('#oa', f).onclick = async () => { fermerF(); try { await api('POST', 'objets', { arret: !coupe }); dire(coupe ? 'La reconnaissance reprendra d\'ici 20 minutes, si la Freebox est tranquille.' : 'Reconnaissance arrêtée. Les photos déjà regardées restent trouvables.'); if (R.nom === 'sauvegarde') reglages(); } catch (x) { dire(x.message); } };
    });
  },
};
