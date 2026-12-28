// Ce qu'il y a sur les photos : la Freebox les a regardées et range chacune sous des mots (plage, chien, neige…). La recherche croise ces mots avec les prénoms, les villes et les années.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const OB = {
  l: null, ph: new Map(), fort: new Map(), plus: new Map(), ko: new Set(), t: 0, // l : les mots connus ; ph : les photos de chaque mot, demandées à la Freebox quand on le cherche
  lire() { if (!OB.l) { try { OB.l = JSON.parse(localStorage.getItem('objets')); } catch (e) { OB.l = null; } } return OB.l; },
  // rend « vrai » si quelque chose a changé
  async charger() {
    if (Date.now() - OB.t < 60e3) return false; OB.t = Date.now(); const avant = JSON.stringify(OB.lire()?.mots), r = await api('GET', 'objets'); OB.l = r; try { localStorage.setItem('objets', JSON.stringify(r)); } catch (e) { /* mémoire de l'iPhone pleine */ }
    if (JSON.stringify(r.mots) === avant) return false; OB.ph.clear(); return true;
  },
  // une phrase comme « Virginie qui est en train de fumer un cigare » : seuls les mots utiles restent
  VIDES: new Set(['qui', 'quelqu', 'un', 'une', 'photo', 'photos', 'se', 's', 'sa', 'son', 'ses', 'est', 'sont', 'sur', 'sous', 'ou', 'mon', 'ma', 'mes', 'nos', 'elle', 'il', 'on', 'fait', 'faire']),
  motsDe(t) { const m = motsDe(String(t).replace(/\ben train (de |d['’])/gi, ' ')), u = m.filter((w) => !OB.VIDES.has(w)); return u.length ? u : m; },
  // faute de frappe : le mot connu le plus proche, si une seule lettre change (les lettres doublées ne comptent pas). Rien pour les mots courts
  proche(mot, liste = OB.lire()?.mots || []) {
    const serre = (x) => x.replace(/s$/, '').replace(/(.)\1+/g, '$1'), a = serre(mot); if (mot.length < 5 || /\d/.test(mot)) return null; let quasi = null;
    const une = (x, y) => { if (Math.abs(x.length - y.length) > 1) return false; let i = 0; while (i < x.length && x[i] === y[i]) i++; const u = x.slice(i), v = y.slice(i); return u.slice(1) === v.slice(1) || u.slice(1) === v || u === v.slice(1) || (u[0] === v[1] && u[1] === v[0] && u.slice(2) === v.slice(2)); };
    for (const o of liste) for (const nom of o.m) { const n = OB.motsDe(nom); if (n.length !== 1 || n[0].length < 5) continue; const b = serre(n[0]); if (a === b) return n[0]; if (!quasi && a.length > 4 && a[0] === b[0] && une(a, b)) quasi = n[0]; } return quasi;
  },
  // les mots de la liste écrits dans la recherche ; « w » : les rangs des mots de la phrase qu'ils couvrent (« coucher de soleil » en prend deux)
  trouver(mots, liste = OB.lire()?.mots || []) {
    const r = [], simple = (s) => s.replace(/s$/, ''), m = mots.map(simple);
    for (const o of liste) for (const nom of o.m) { const n = OB.motsDe(nom).map(simple); if (!n.length) continue; for (let k = 0; k + n.length <= m.length; k++) if (n.every((x, j) => x === m[k + j])) r.push({ mot: o.m[0], n: o.n, s: o.s, w: n.map((_, j) => k + j) }); }
    // « marché de Noël » ne cherche pas en plus « marché » et « Noël »
    return r.filter((a) => !r.some((b) => b.w.length > a.w.length && a.w.every((x) => b.w.includes(x)))).filter((a, i, l) => l.findIndex((b) => b.mot === a.mot && b.w[0] === a.w[0]) === i);
  },
  // « fort » : pour une situation, combien de photos sont assez sûres sans autre mot pour les trier
  async photos(mot) { let s = new Set(); try { const r = await api('GET', 'objets?mot=' + encodeURIComponent(mot)); s = new Set(r.ids); if (r.fort !== undefined) OB.fort.set(mot, new Set(r.ids.slice(0, r.fort))); OB.ko.delete(mot); } catch (e) { OB.ko.add(mot); setTimeout(() => OB.ph.delete(mot), 4000); /* Freebox injoignable : redemandé plus tard */ } OB.ph.set(mot, s); },
  // les photos qui y ressemblent un peu : seulement quand un prénom ou un autre mot les trie déjà
  async encore(mot) { let l = []; try { const r = await api('GET', 'objets?plus=1&mot=' + encodeURIComponent(mot)); l = r.plus || []; } catch (e) { /* tant pis : la recherche ordinaire suffit */ } OB.plus.set(mot, new Set(l)); },
  // « dormir » est sûr, mais le visage n'a pas été reconnu : photos prises à moins de deux heures d'une photo de cette personne
  memeMoment(siens, l) { const t = E.tri.filter((i) => siens.has(i.id) && i.t !== SD && i.dn !== 2).map((i) => i.t).reverse(); return l.filter((i) => { if (siens.has(i.id) || i.t === SD || i.dn === 2) return false; let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < i.t) a = m + 1; else b = m; } return Math.min(Math.abs((t[a] ?? Infinity) - i.t), Math.abs((t[a - 1] ?? -Infinity) - i.t)) <= 72e5; }); },
  // rang d'une photo parmi les situations cherchées, la plus ressemblante d'abord ; null si aucune situation n'est cherchée
  ordre(choses) { const l = [...new Set(choses.filter((o) => o.s && OB.ph.get(o.mot)).map((o) => o.mot))].map((m) => new Map([...OB.ph.get(m), ...(OB.plus.get(m) || [])].map((id, k) => [id, k]))); return l.length ? (id) => l.reduce((t, m) => t + (m.has(id) ? m.get(id) : 0), 0) : null; },
  // pourquoi rien n'est trouvé : un mot que la Freebox ne connaît pas, ou des mots connus qui ne vont pas ensemble
  pourquoi(mots, inconnus, choses = []) {
    if (choses.some((o) => OB.ko.has(o.mot))) return ['La Freebox n\'a pas répondu', 'Nouvel essai dans un instant…'];
    const g = (l) => l.map((m) => '« ' + m + ' »').join(' et '); if (inconnus.length) return [inconnus.length > 1 ? 'Mots inconnus' : 'Mot inconnu', 'Je ne connais pas ' + g(inconnus) + '. Essaie un mot plus courant, comme fumer, danser, plage ou chien.'];
    const e = OB.lire()?.nuit, reste = e && e.total ? e.total - e.faits : 0; return ['Aucune photo trouvée', (mots.length > 1 ? 'Je connais ces mots, mais aucune photo ne réunit ' + g(mots) + '.' : 'Je connais ce mot, mais aucune photo n\'y ressemble assez.') + (reste > 200 ? ' La Freebox a encore ' + nb(reste) + ' photos à regarder.' : '')];
  },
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
