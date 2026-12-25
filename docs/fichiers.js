// Retrouver un fichier par son nom (même caché ou à la corbeille), et voir ce que contenait chaque .zip déposé.
// Rien n'est changé dans les photos. Utilise les outils d'app.js, chargé juste après.
'use strict';
const FI = {
  // « DSC_0364 », « img 1234 », « photo.jpg » : un nom de fichier ; « juin 2020 » ou « 2018 » : non
  nom: (t) => /\.(jpe?g|hei[cf]|png|gif|webp|dng|mov|mp4|m4v|avi|3gp)\s*$/i.test(t) || /[a-z]_|_\d/i.test(t) || /\d{3}/.test(t.replace(/\b(19|20)\d\d\b/g, '')),
  ETATS: { affichee: 'Affichée', version: 'Une meilleure version de la même photo est affichée', live: 'Séquence Live Photo, gardée avec sa photo', corbeille: 'Dans la corbeille', effacee: 'Effacée par toi, depuis la corbeille' },
  jour: (f) => (f.t === SD ? 'sans date' : fLong(f.t) + (f.dn ? ' (date estimée)' : '')),
  BIENTOT: 'Cette page marchera dès que la Freebox aura la version 0.1.44. Regarde la ligne « Mise à jour » dans Sauvegarde.',
  cherche: 0,
  async chercher(h, t) {
    const n = ++FI.cherche; h.innerHTML = ''; if (!FI.nom(t)) return; let r;
    try { r = await api('GET', 'fichiers?q=' + encodeURIComponent(t.trim())); } catch (e) { if (n === FI.cherche && h.isConnected) h.innerHTML = `<div class="texte"><p>${esc(e.statut === 404 ? FI.BIENTOT : e.message)}</p></div>`; return; }
    if (n !== FI.cherche || !h.isConnected) return;
    h.innerHTML = `<div class="titre"><h2>${r.n ? pl(r.n, 'fichier porte ce nom', 'fichiers portent ce nom') : 'Aucun fichier de ce nom sur la Freebox'}</h2></div>` + (r.n ? `<div class="lignes">${r.liste.map((f, k) => ligne(E.items.get(f.p) || 'image', f.n, [FI.jour(f), f.etat === 'affichee' ? '' : FI.ETATS[f.etat], f.zips.length ? f.zips.map((z) => z + '.zip').join(', ') : ''].filter(Boolean).join(', '), '', f.etat === 'effacee' ? '' : `data-f="${k}"`)).join('')}</div>${r.n > r.liste.length ? `<div class="texte"><p>Les ${nb(r.liste.length)} premiers sont affichés. Écris un nom plus complet.</p></div>` : ''}` : '<div class="texte"><p>La recherche comprend les photos cachées et la corbeille. S\'il existe chez Google, ce fichier n\'est pas encore arrivé ici.</p></div>');
    $$('[data-f]', h).forEach((b) => { b.onclick = () => { const f = r.liste[+b.dataset.f], i = E.items.get(f.p); if (f.etat === 'corbeille') aller('corbeille'); else if (i) lecteur([i], i.id); }; });
  },
  vues: {
    async zip(j) {
      const ici = () => R.nom === 'zip' && R.arg === j; barre('collections'); V.innerHTML = haut('') + vide('archive', 'Un instant…', 'Lecture de ce dépôt.'); let r;
      try { r = await api('GET', 'depot/zip?j=' + encodeURIComponent(j)); } catch (e) { if (ici()) { V.innerHTML = haut('') + vide('archive', 'Pas disponible', e.statut === 404 ? FI.BIENTOT : e.message); entete(); } return; } if (!ici()) return;
      const pris = (l) => l.map((x) => E.items.get(x)).filter((i) => i && !i.x).sort((a, b) => b.t - a.t), tout = pris(r.ids), P = r.periodes.map(pris).filter((l) => l.length), estim = tout.filter((i) => i.dn), m = new Map(); tout.forEach((i) => { const k = i.t === SD ? 'Sans date' : maj1(fMois(i.t)); m.set(k, (m.get(k) || 0) + 1); });
      const L = [[r.live, 'séquence Live Photo', 'séquences Live Photo', 'Gardées, cachées derrière leur photo'], [r.versions, 'autre version de la même photo', 'autres versions de la même photo', 'Gardées, la meilleure est affichée'], [r.corbeille, 'photo dans la corbeille', 'photos dans la corbeille', ''], [r.effacees, 'photo effacée par toi', 'photos effacées par toi', ''], [r.ignores, 'fichier non repris', 'fichiers non repris', 'Ni photo ni vidéo connue. Le .zip est gardé']].filter((x) => x[0]);
      const C = [['Toutes', tout], ...(P.length > 1 ? P.slice(0, 12).map((l) => { const a = l[l.length - 1].t, b = l[0].t; return [fCourt(a) === fCourt(b) ? fCourt(a) : fMois(a) === fMois(b) ? maj1(fMois(a)) : maj1(fMois(a)) + ' à ' + fMois(b), l]; }) : []), ...(estim.length ? [['Date estimée', estim]] : [])];
      V.innerHTML = haut('') + `<div class="albtete"><h1>${esc(r.z ? r.z + '.zip' : 'Photos déposées')}</h1><p>${esc('Rangé ' + new Date(r.j).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</p></div><div class="lignes">${ligne('archive', pl(r.n + r.live, 'fichier reçu', 'fichiers reçus'), nb(r.neuf) + (r.neuf > 1 ? ' nouveaux' : ' nouveau') + ', ' + nb(r.n - r.neuf) + ' déjà dans SynchroPhotos')}${L.map((x) => ligne('info', pl(x[0], x[1], x[2]), x[3])).join('')}</div>`
        + `<div class="texte"><h2>Où sont ses photos</h2><p>${[...m].map(([k, n]) => esc(k) + ' : ' + nb(n)).join('<br>')}</p>${P.length > 1 ? '<p>Ses photos sont de plusieurs périodes. Si l\'une est fausse, touche-la ci-dessous : l\'horloge de l\'appareil était mal réglée. Google peut montrer une autre date, qui n\'est pas dans le fichier téléchargé.</p>' : ''}</div>`
        + (C.length > 1 ? `<div class="puces onglets">${C.map(([t, l], k) => `<button data-o="${k}">${esc(t)} : ${nb(l.length)}</button>`).join('')}</div>` : '') + '<div class="bloc" id="cd" hidden><button class="bouton"></button></div><div id="g"></div>'; entete();
      const montrer = (o) => { $$('.onglets [data-o]', V).forEach((b) => b.setAttribute('aria-pressed', b.dataset.o === o)); if (G) G.fin(); $('#g').textContent = ''; const l = C[+o][1], cd = $('#cd'); cd.hidden = o === '0'; if (o !== '0') { $('button', cd).textContent = l.length > 1 ? 'Changer la date de ces ' + nb(l.length) + ' photos' : 'Changer la date de cette photo'; $('button', cd).onclick = () => daterTout(l.map((i) => i.id)); } if (l.length) grille($('#g'), l, { jours: true }); };
      $$('.onglets [data-o]', V).forEach((b) => { b.onclick = () => montrer(b.dataset.o); }); montrer('0');
    },
  },
};
