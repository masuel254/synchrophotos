// Vidéo que l'iPhone ne sait pas lire : la Freebox en prépare une copie, on montre où elle en est, puis la lecture démarre. L'original est gardé.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const LV = {
  adresse: (i) => (i.vl ? media('l/' + i.id) : orig(i)), t: 0,
  // appelé à chaque vidéo ouverte. Tant qu'elle n'a pas démarré, un seul appui suffit : nos commandes remplacent celles de l'iPhone, qui demandent un premier appui pour apparaître
  suivre(i, page, relire) {
    clearTimeout(LV.t); const v = page && $('video', page); if (!v) return; const m = document.createElement('div'); m.className = 'marche'; m.innerHTML = `<button aria-label="Lire la vidéo">${ic('lire')}</button><span><i></i>Chargement…</span>`; page.append(m); let parti = false, att = 0;
    const montre = (q) => { clearTimeout(att); m.className = 'marche' + (q ? ' ' + q : ''); }, patiente = () => { clearTimeout(att); att = setTimeout(() => montre('charge'), parti ? 400 : 0); }; // une attente très courte ne clignote pas
    const lire = () => { patiente(); const p = v.play(); if (p) p.catch((e) => { if (e.name === 'NotAllowedError' && v.isConnected) montre('pret'); }); }; // l'iPhone refuse parfois de démarrer seul : le bouton attend alors un appui
    $('button', m).onclick = (e) => { e.stopPropagation(); lire(); }; v.onclick = () => { if (!parti) lire(); };
    v.onplaying = () => { parti = true; v.controls = true; montre(''); }; v.ontimeupdate = () => { if (m.classList.contains('charge') && !v.paused && v.readyState > 2) montre(''); }; v.onwaiting = () => { if (!v.paused) patiente(); }; v.onpause = () => montre(v.ended || !parti ? 'pret' : ''); v.onended = () => { parti = false; v.controls = false; montre('pret'); };
    v.onerror = () => { if (v.isConnected && v.getAttribute('src')) { montre(''); LV.probleme(i, page, relire, false); } }; lire();
  },
  duree: (s) => (s < 90 ? 'moins de 2 minutes' : s < 5400 ? 'environ ' + Math.round(s / 60) + ' minutes' : 'environ ' + Math.round(s / 3600) + ' heures'),
  async probleme(i, page, relire, forcer) {
    clearTimeout(LV.t); let b = $('.illisible', page); if (!b) { b = document.createElement('div'); b.className = 'illisible'; page.append(b); } const v = $('video', page); if (v) v.controls = false; const dit = (t, s, bt) => { b.innerHTML = `<strong>${esc(t)}</strong><p>${esc(s)}</p>${bt ? `<button class="bouton">${esc(bt)}</button>` : ''}`; };
    if (!b.textContent) dit('Un instant…', 'La Freebox regarde cette vidéo.'); let r;
    try { r = await api('POST', 'lisible', { id: i.id, forcer }); } catch (e) { if (!page.isConnected) return; if (e.statut === 404) dit('Ce format ne se lit pas sur l\'iPhone', 'Une copie lisible sera préparée dès que la Freebox aura installé la dernière version.'); else { dit('La vidéo ne répond pas', e.message, 'Réessayer'); $('button', b).onclick = () => { b.remove(); relire(); }; } return; }
    if (!page.isConnected) return; if (r.etat === 'fait' && i.vl) { dit('La vidéo ne répond pas', 'Vérifie ta connexion, puis réessaie.', 'Réessayer'); $('button', b).onclick = (e) => { e.stopPropagation(); relire(); }; return; }
    if (r.etat === 'fait') { b.remove(); await sync().catch(() => {}); return relire(); }
    if (r.etat === 'ok') { dit('La lecture a échoué', 'Le format est pourtant connu. Vérifie ta connexion, ou demande une copie plus simple à la Freebox.', 'Préparer une copie'); $('button', b).onclick = (e) => { e.stopPropagation(); LV.probleme(i, page, relire, true); }; return; }
    if (r.etat === 'ko') { dit('La copie n\'a pas abouti', LV.raison(r, i) + ' L\'original est gardé tel quel.', 'Réessayer'); LV.fiche(b, r); $('button', b).onclick = (e) => { e.stopPropagation(); b.textContent = ''; LV.probleme(i, page, relire, true); }; return; }
    dit('Ancien format' + (r.format ? ' : ' + r.format : ''), 'L\'iPhone ne sait pas le lire. La Freebox prépare une copie' + (r.etat === 'cours' ? ' : ' + r.pct + ' %' + (r.reste !== null ? ', encore ' + LV.duree(r.reste) : '') : r.pct ? ', déjà faite à ' + r.pct + ' %' : '') + (r.m && r.etat !== 'cours' ? '. ' + LV.raison(r, i) + ' Nouvel essai dans une minute' : r.essai ? ', d\'une façon plus simple' : '') + '. Tu peux fermer, elle continue. L\'original est gardé.'); if (r.m) LV.fiche(b, r); LV.t = setTimeout(() => { if (page.isConnected) LV.probleme(i, page, relire, false); }, 3000);
  },
  // pourquoi la conversion s'est arrêtée, en clair
  raison(r, i) {
    const m = r.m || {}, a = m.us > 0 ? ' à ' + duree(m.us) + (i.d ? ' sur ' + duree(i.d) : '') : ''; if (m.q === 'memoire') return 'La Freebox a manqué de mémoire' + a + '. La vidéo n\'est pas en cause.'; if (m.q === 'muet') return 'La conversion s\'est bloquée' + a + '.';
    if (m.q === 'absent') return 'Le fichier est introuvable sur le disque.'; if (m.q === 'format') return 'La Freebox ne reconnaît pas ce fichier, il est peut-être incomplet.'; return m.q ? 'La conversion s\'est arrêtée' + a + '.' : 'La Freebox n\'a pas réussi à la convertir.';
  },
  // en petit : ce qu'il faut pour comprendre, et où trouver l'original depuis un ordinateur
  fiche(b, r) { const l = [r.video, r.m && r.m.dit, r.ou && 'Original : SynchroPhotos/' + r.ou].filter(Boolean); if (l.length) $('p', b).insertAdjacentHTML('afterend', '<small>' + l.map(esc).join('<br>') + '</small>'); },
  ligne(r) { if (!r || (!r.anciennes && !r.ko)) return ''; return ligne('video', pl(r.anciennes, 'vidéo d\'un ancien format', 'vidéos d\'un ancien format'), [r.pretes < r.anciennes || r.vues < r.total ? nb(r.pretes) + (r.pretes > 1 ? ' prêtes' : ' prête') + ' pour l\'iPhone, la Freebox continue' : 'Toutes lisibles sur l\'iPhone', r.vues < r.total ? nb(r.total - r.vues) + ' encore à regarder' : '', r.courtes ? pl(r.courtes, 's\'arrête', 's\'arrêtent') + ' avant la fin' : '', r.muettes ? nb(r.muettes) + ' sans le son' : '', r.ko ? pl(r.ko, 'illisible') : ''].filter(Boolean).join('. ')); },
};
