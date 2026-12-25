// Retrouver un fichier par son nom (même caché ou à la corbeille), et voir ce que contenait chaque .zip déposé.
// Rien n'est changé dans les photos. Utilise les outils d'app.js, chargé juste après.
'use strict';
const FI = {
  // « DSC_0364 », « img 1234 », « photo.jpg » : un nom de fichier ; « juin 2020 » ou « 2018 » : non
  nom: (t) => /\.(jpe?g|hei[cf]|png|gif|webp|dng|mov|mp4|m4v|avi|3gp)\s*$/i.test(t) || /[a-z]_|_\d/i.test(t) || /\d{3}/.test(t.replace(/\b(19|20)\d\d\b/g, '')),
  // Une date écrite dans Recherche : « 10/10/2022 », « 1-2-22 », « 10 octobre 2022 », « 2022/10/10 » (un jour), « 10/2022 », « 2022/10 » (un mois), « 10 octobre » (chaque année).
  // Rend { j, m, a } (j ou a peuvent manquer), ou null si ce n'est pas une date.
  date(t) {
    const L = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
    const s = String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/^(le )?((lun|mar|mercre|jeu|vendre|same)di|dimanche) /, '').replace(/^le /, ''), S = '\\s*[/.\\- ]\\s*'; let r, j, m, a;
    if ((r = /^(\d{1,2})(?:er)? ([a-z]+)\.?(?: (\d{4}|\d{2}))?$/.exec(s))) { m = r[2].length > 2 && r[2] !== 'jui' ? L.findIndex((x) => x.startsWith(r[2])) + 1 : 0; if (!m) return null; j = +r[1]; a = r[3]; }
    else if ((r = new RegExp('^(\\d{1,2})' + S + '(\\d{1,2})' + S + '(\\d{4}|\\d{2})$').exec(s))) [, j, m, a] = r;
    else if ((r = new RegExp('^(\\d{4})' + S + '(\\d{1,2})' + S + '(\\d{1,2})$').exec(s))) [, a, m, j] = r;
    else if ((r = new RegExp('^(\\d{1,2})' + S + '(\\d{4})$').exec(s))) [, m, a] = r;
    else if ((r = new RegExp('^(\\d{4})' + S + '(\\d{1,2})$').exec(s))) [, a, m] = r;
    else return null;
    const court = String(a || '').length === 2; j = +j || 0; m = +m; a = +a || 0; if (court) a += a > (new Date().getUTCFullYear() + 1) % 100 ? 1900 : 2000;
    if (m < 1 || m > 12 || (a && (a < 1826 || a > 2100)) || (r && !j && !a)) return null; const d = new Date(Date.UTC(a || 2000, m - 1, j || 1)); if (d.getUTCMonth() !== m - 1) return null;
    return { j, m, a };
  },
  // les photos de cette date, et sinon les jours (ou les mois) voisins qui en ont
  duJour(d, tri) {
    const l = tri.filter((x) => { if (x.t === SD) return false; const t = new Date(x.t); return t.getUTCMonth() === d.m - 1 && (!d.j || t.getUTCDate() === d.j) && (!d.a || t.getUTCFullYear() === d.a); }), v = [];
    if (!l.length && d.a) {
      const cle = (t) => { const q = new Date(t); return Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), d.j ? q.getUTCDate() : 1); }, k = Date.UTC(d.a, d.m - 1, d.j || 1), n = new Map(); tri.forEach((x) => { if (x.t !== SD) { const c = cle(x.t); n.set(c, (n.get(c) || 0) + 1); } });
      const c = [...n.keys()].sort((a, b) => a - b), ap = c.findIndex((x) => x > k), i = ap < 0 ? c.length : ap; c.slice(Math.max(0, i - 2), i + 2).forEach((x) => v.push([x, n.get(x)]));
    }
    return { l, v };
  },
  ecrit: (t, mois) => { const q = new Date(t), z = (n) => String(n).padStart(2, '0'); return (mois ? '' : z(q.getUTCDate()) + '/') + z(q.getUTCMonth() + 1) + '/' + q.getUTCFullYear(); },
  // la page de résultats pour une date ; « ouvrir » relance la recherche avec un jour voisin
  parDate(r, d, ouvrir) {
    const { l, v } = FI.duJour(d, E.tri), t = Date.UTC(d.a || 2000, d.m - 1, d.j || 1), nom = d.j ? (d.a ? maj1(fSem(t)) + ' ' + fLong(t) : 'Chaque ' + d.j + ' ' + fMoisN(t)) : maj1(fMois(t)), z = String(d.m).padStart(2, '0');
    const alb = d.a && !d.j ? [...E.albums.values()].filter((a) => new RegExp('(^|\\D)(' + d.a + '[/-](' + z + '|' + d.m + ')|(' + z + '|' + d.m + ')[/-]' + d.a + ')(\\D|$)').test(a.nom)).map((a) => [a, a.ids.map((x) => E.items.get(x)).filter((i) => i && !i.x)]) : [];
    r.innerHTML = (alb.length ? '<div class="titre"><h2>Albums</h2></div><div class="rang">' + alb.map(([a, q]) => vign(q[0], a.nom, pl(q.length, 'élément'), 'album-' + a.id)).join('') + '</div>' : '') + `<div class="titre"><h2>${esc(nom)}${l.length ? ' : ' + pl(l.length, 'résultat') : ''}</h2></div><div id="g"></div>`;
    if (l.length) return grille($('#g'), l, { jours: true });
    $('#g').innerHTML = `<div class="texte"><p>Aucune photo ${d.j ? 'ce jour-là' : 'ce mois-là'}.${v.length ? ' Les plus proches :' : ''}</p></div>` + (v.length ? `<div class="lignes">${v.map(([x, n]) => ligne('date', d.j ? maj1(fSem(x)) + ' ' + fLong(x) : maj1(fMois(x)), pl(n, 'élément'), '', `data-j="${FI.ecrit(x, !d.j)}"`)).join('')}</div>` : '');
    $$('[data-j]', r).forEach((b) => { b.onclick = () => ouvrir(b.dataset.j); });
  },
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
