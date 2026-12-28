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
  // (i) d'une vidéo convertie : ne garder que la copie, ou revenir à l'original
  infos: (i) => (i.og ? ligne('annuler', 'Remettre l\'original', oct(i.og.s) + ' à la corbeille, effacé pour de bon le ' + LV.fin(i), '', 'data-f="o"') : i.vl && !i.so ? ligne('copie', 'Ne garder que la copie', 'L\'original d\'un ancien format est encore là', '', 'data-f="o"') : ''),
  fin: (i) => new Date(i.og.x + 60 * DJ).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
  async faire(i, faire, o) { await api('POST', 'lisible', { id: i.id, faire, ...o }); await sync(); },
  original(i, apres) {
    const vers = (f, t, b) => async () => { fermerF(); try { await f(); apres(); dire(t, ...(b || [])); } catch (e) { dire(e.message); } }, remettre = vers(() => LV.faire(i, 'rendre'), 'Original remis à sa place');
    if (i.og) return feuille(`<h1>Remettre l'original ?</h1><p>Il reprend sa place, et la copie reste prête pour l'iPhone. Sans rien faire, il sera effacé le ${esc(LV.fin(i))}.</p><div class="bloc"><button class="bouton" id="lr">Remettre l'original</button><button class="bouton clair" id="le">Effacer l'original maintenant</button></div>`, (f) => { $('#lr', f).onclick = remettre; $('#le', f).onclick = () => { fermerF(); confirmer('Effacer l\'original ?', oct(i.og.s) + ' libérés sur la Freebox. La copie reste dans tes photos. On ne pourra pas revenir en arrière.', 'Effacer l\'original', async () => { await LV.faire(i, 'oter'); apres(); dire('Original effacé'); }); }; });
    feuille('<h1>Ne garder que la copie ?</h1><div id="lb"><p>La Freebox compare la copie et l\'original…</p></div>', async (f) => {
      const h = $('#lb', f); let b; try { b = await api('POST', 'lisible', { id: i.id, faire: 'bilan' }); } catch (e) { h.innerHTML = '<p>' + esc(e.statut === 409 || e.statut === 404 ? e.message : 'Pas de réponse : ' + e.message) + '</p>'; return; } if (!h.isConnected) return;
      const une = (x, s) => [x.w && x.w + ' x ' + x.h, x.d && duree(x.d), oct(s), x.son ? 'avec le son' : 'sans le son'].filter(Boolean).join(', '), mal = [b.muette ? 'La copie n\'a pas le son.' : '', b.courte ? 'La copie s\'arrête avant la fin : ' + duree(b.b.d) + ' sur ' + duree(b.a.d || i.d) + '.' : ''].filter(Boolean);
      if (!b.bonne) { h.innerHTML = '<p>La copie ne se lit pas bien. Garde l\'original.</p>'; return; }
      h.innerHTML = `<div class="lignes" style="padding:0 0 12px">${ligne('video', 'Copie', une(b.b, b.sc))}${ligne('copie', 'Original', une(b.a, b.s))}</div>${mal.length ? `<p class="erreur" role="alert">${esc(mal.join(' '))} Mieux vaut garder l'original.</p>` : ''}<label class="choix"><input type="checkbox" id="lv"><span><strong>${mal.length ? 'Je préfère quand même la copie' : 'J\'ai vérifié la copie'}</strong><small>${mal.length ? 'Ce qui manque sera perdu avec l\'original' : 'Regardée jusqu\'au bout, avec le son'}</small></span></label><p style="margin:14px 0">La copie garde la date, les albums, les personnes et la légende. L'original va 60 jours à la corbeille, et tu peux le remettre jusque-là.</p><button class="bouton" id="lo" disabled>Ne garder que la copie</button>`;
      $('#lv', f).onchange = (e) => { $('#lo', f).disabled = !e.target.checked; }; $('#lo', f).onclick = vers(() => LV.faire(i, 'remplacer', { accord: mal.length > 0 }), 'Original à la corbeille, ' + oct(b.s) + ' libérés dans 60 jours', ['Annuler', remettre, 10000]);
    });
  },
  // en haut de la corbeille : les originaux remplacés par leur copie
  originaux: () => [...E.items.values()].filter((i) => i.og && !i.x && !i.z), corbeille() { const l = LV.originaux(); return l.length ? `<div class="lignes" style="margin-bottom:16px">${ligne('video', pl(l.length, 'ancien original de vidéo', 'anciens originaux de vidéos'), oct(l.reduce((s, i) => s + i.og.s, 0)) + '. Les copies restent dans tes photos', '', 'id="ogx"')}</div>` : ''; },
  liste() { const l = LV.originaux(); feuille(`<h1>Anciens originaux</h1><p>Touche une vidéo pour remettre ou effacer son original.</p><div class="lignes" style="padding:0">${l.slice(0, 200).map((i) => ligne(i, quand(i.t, fCourt), oct(i.og.s) + ', effacé le ' + LV.fin(i), '', `data-x="${i.id}"`)).join('')}</div>`, (f) => { f.onclick = (e) => { const x = e.target.closest('[data-x]'); if (!x) return; f.onclick = null; LV.original(E.items.get(x.dataset.x), rafraichir); }; }); },
  ligne(r) { if (!r || (!r.anciennes && !r.ko)) return ''; return ligne('video', pl(r.anciennes, 'vidéo d\'un ancien format', 'vidéos d\'un ancien format'), [r.pretes < r.anciennes || r.vues < r.total ? nb(r.pretes) + (r.pretes > 1 ? ' prêtes' : ' prête') + ' pour l\'iPhone, la Freebox continue' : 'Toutes lisibles sur l\'iPhone', r.vues < r.total ? nb(r.total - r.vues) + ' encore à regarder' : '', r.courtes ? pl(r.courtes, 's\'arrête', 's\'arrêtent') + ' avant la fin' : '', r.muettes ? nb(r.muettes) + ' sans le son' : '', r.ko ? pl(r.ko, 'illisible') : ''].filter(Boolean).join('. ')); },
};
