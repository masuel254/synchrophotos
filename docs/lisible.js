// Vidéo que l'iPhone ne sait pas lire : la Freebox en prépare une copie, on montre où elle en est, puis la lecture démarre. L'original est gardé.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const LV = {
  brutes: new Set(), depart: null, // vidéos stabilisées que l'on préfère voir telles quelles, et l'instant où reprendre après un changement
  adresse: (i) => (i.sb && !LV.brutes.has(i.id) ? media('s/' + i.id) : i.vl ? media('l/' + i.id) : orig(i)), t: 0,
  // appelé à chaque vidéo ouverte : un seul appui la lance, et la barre du bas remplace celle de l'iPhone, trop petite pour avancer dans une longue vidéo
  suivre(i, page, relire) {
    clearTimeout(LV.t); const v = page && $('video', page); if (!v) return; const B = $('#lecteur'), m = document.createElement('div'); m.className = 'marche'; m.innerHTML = `<button aria-label="Lire la vidéo">${ic('lire')}</button><span><i></i>Chargement…</span>`; page.append(m); let parti = false, att = 0, bas = null;
    const montre = (q) => { clearTimeout(att); m.className = 'marche' + (q ? ' ' + q : ''); }, patiente = () => { clearTimeout(att); att = setTimeout(() => montre('charge'), parti ? 400 : 0); }; // une attente très courte ne clignote pas
    const lire = () => { patiente(); const p = v.play(); if (p) p.catch((e) => { if (e.name === 'NotAllowedError' && v.isConnected) montre('pret'); }); }; // l'iPhone refuse parfois de démarrer seul : le bouton attend alors un appui
    $('button', m).onclick = (e) => { e.stopPropagation(); lire(); }; v.onpointerdown = (e) => { bas = [e.clientX, e.clientY]; }; v.onclick = (e) => { if (bas && Math.hypot(e.clientX - bas[0], e.clientY - bas[1]) > 10) return; if (!parti || v.paused) lire(); else B.classList.toggle('nu'); };
    const barre = LV.barre(i, v, lire);
    v.onplaying = () => { parti = true; montre(''); barre(); }; v.ontimeupdate = () => { if (m.classList.contains('charge') && !v.paused && v.readyState > 2) montre(''); barre(); }; v.onwaiting = () => { if (!v.paused) patiente(); }; v.onseeked = () => { if (v.paused) montre(parti ? '' : 'pret'); barre(); }; v.onpause = () => { montre(v.ended || !parti ? 'pret' : ''); barre(); }; v.onended = () => { parti = false; B.classList.remove('nu'); montre('pret'); barre(); }; v.onprogress = () => barre(); v.onloadedmetadata = () => { const q = LV.depart; LV.depart = null; if (q && q.id === i.id) v.currentTime = q.t; barre(); };
    v.onerror = () => { if (v.isConnected && v.getAttribute('src')) { montre(''); LV.probleme(i, page, relire, false); } }; lire();
  },
  // la barre : glisser n'importe où dessus, avec l'image de l'endroit choisi au-dessus du doigt. Le saut se fait au lâcher, donc une seule attente
  barre(i, v, lire) {
    const h = $('#lecteur .frise'); if (!h) return () => {}; h.innerHTML = `<div class="glisse" role="slider" tabindex="0" aria-label="Avancer dans la vidéo" aria-valuemin="0"><div class="vue" hidden><i></i><b></b></div><div class="rail"><u></u><s></s></div><em></em></div><div class="cmd"><small>00:00</small><button class="rond" data-c="-10" aria-label="Reculer de 10 secondes">−10</button><button class="rond" data-c="jeu" aria-label="Pause">${ic('pause')}</button><button class="rond" data-c="10" aria-label="Avancer de 10 secondes">+10</button><button class="rond" data-c="plein" aria-label="Plein écran">${ic('plein')}</button><small></small></div>`;
    const g = $('.glisse', h), vue = $('.vue', h), im = $('i', vue), [t1, t2] = $$('small', h), jeu = $('[data-c=jeu]', h), D = () => (isFinite(v.duration) && v.duration) || i.d || 0; let tire = null, plan = null, etat = '', essais = 0;
    const dess = (t) => {
      const d = D(), q = d ? Math.min(1, t / d) : 0; g.style.setProperty('--q', q); t1.textContent = duree(t); t2.textContent = duree(d); g.setAttribute('aria-valuemax', Math.round(d)); g.setAttribute('aria-valuenow', Math.round(t)); g.setAttribute('aria-valuetext', duree(t)); let f = 0; for (let k = 0; k < v.buffered.length; k++) if (v.buffered.start(k) <= t + 1) f = Math.max(f, v.buffered.end(k)); g.style.setProperty('--c', d ? Math.min(1, f / d) : 0);
      const e = v.paused ? 'lire' : 'pause'; if (e !== etat) { etat = e; jeu.innerHTML = ic(e); jeu.setAttribute('aria-label', e === 'lire' ? 'Lire' : 'Pause'); }
    };
    const apercu = () => { const w = g.clientWidth, x = tire.q * w; $('b', vue).textContent = duree(tire.q * D()); if (plan) { const k = Math.min(plan.n - 1, Math.floor(tire.q * D() / plan.pas)); im.style.backgroundPosition = `${-(k % plan.col) * plan.w}px ${-Math.floor(k / plan.col) * plan.h}px`; } const l = plan ? plan.w : 76; vue.style.left = Math.max(0, Math.min(w - l, x - l / 2)) + 'px'; };
    // sans petites vues, l'image de la vidéo elle-même suit le doigt, un saut après l'autre
    const suit = () => { if (tire && !plan && !v.seeking) v.currentTime = tire.q * D(); };
    g.onpointerdown = (e) => { if (!D()) return; e.preventDefault(); e.stopPropagation(); g.setPointerCapture(e.pointerId); const b = g.getBoundingClientRect(); tire = { q: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), x: e.clientX, y: e.clientY, w: b.width, joue: !v.paused && !v.ended }; v.pause(); vue.hidden = false; g.classList.add('tire'); dess(tire.q * D()); apercu(); suit(); };
    g.onpointermove = (e) => { if (!tire) return; const pas = tire.y - e.clientY > 70 ? 0.2 : 1; tire.q = Math.max(0, Math.min(1, tire.q + (e.clientX - tire.x) / tire.w * pas)); tire.x = e.clientX; dess(tire.q * D()); apercu(); suit(); }; // doigt remonté : cinq fois plus précis
    g.onpointerup = g.onpointercancel = () => { if (!tire) return; const q = tire; tire = null; vue.hidden = true; g.classList.remove('tire'); aller(q.q * D(), q.joue); };
    const aller = (t, joue) => { v.currentTime = Math.max(0, Math.min(D() - 0.2, t)); dess(v.currentTime); if (joue) lire(); };
    g.onkeydown = (e) => { const p = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (p) { e.preventDefault(); e.stopPropagation(); aller(v.currentTime + p, !v.paused); } };
    h.onclick = (e) => { e.stopPropagation(); const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return; if (c === 'jeu') return v.paused ? lire() : v.pause(); if (c === 'plein') { try { if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); else v.requestFullscreen(); } catch (x) { /* vidéo pas encore chargée */ } return; } aller(v.currentTime + +c, !v.paused); };
    const vues = async () => {
      if (!v.isConnected || plan || essais++ > 20) return; let r; try { r = await api('GET', 'apercu?id=' + i.id); } catch (e) { return; } if (r.etat === 'attend') { setTimeout(vues, 3000); return; } if (r.etat !== 'pret') return;
      const a = new Image(); a.onload = () => { const w = a.naturalWidth / r.col, H = a.naturalHeight / r.lignes, z = Math.min(1, 150 / H); if (!w || !H || !v.isConnected) return; plan = { ...r, w: w * z, h: H * z }; im.style.cssText = `display:block;width:${plan.w}px;height:${plan.h}px;background:url("${a.src}") 0 0/${a.naturalWidth * z}px ${a.naturalHeight * z}px`; }; a.src = media('b/' + i.id);
    };
    if ((i.d || 0) >= 15) setTimeout(vues, 800); dess(0); return () => { if (!tire && !(v.seeking && v.paused)) dess(v.currentTime); };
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
  infos: (i) => (i.d >= 3 && !i.x ? LV.ligneSt(i) : '') + (i.og ? ligne('annuler', 'Remettre l\'original', oct(i.og.s) + ' à la corbeille, effacé pour de bon le ' + LV.fin(i), '', 'data-f="o"') : i.vl && !i.so ? ligne('copie', 'Ne garder que la copie', '' + (i.sb ? 'L\'original d\'un ancien format est encore là' : 'Si tu veux la stabiliser, fais-le avant') + '', '', 'data-f="o"') : ''),
  // version stabilisée : on la demande, on suit, on l'enlève. La vidéo d'origine n'est jamais touchée
  stable(i, apres) {
    if (i.sb) return confirmer('Enlever la version stabilisée ?', 'La vidéo d\'origine reste telle quelle. Tu pourras refaire la stabilisation plus tard.', 'Enlever', async () => { await api('POST', 'stable', { id: i.id, enlever: true }); LV.brutes.delete(i.id); await sync(); apres(true); });
    feuille('<h1>Stabiliser l\'image</h1><div id="ls"><p>Un instant…</p></div>', async (f) => {
      const h = $('#ls', f), suivre = async (m, o) => {
        let r; try { r = await api(m, m === 'GET' ? 'stable?id=' + i.id : 'stable', o); } catch (e) { if (h.isConnected) h.innerHTML = '<p>' + esc(e.statut === 404 ? 'Disponible dès que la Freebox aura installé la dernière version.' : e.message) + '</p>'; return; } LV.st.set(i.id, r); LV.montrer(i); if (m === 'POST' && LV.regarder) LV.regarder(); if (!h.isConnected) return;
        if (r.etat === 'fait') { fermerF(); await sync().catch(() => {}); apres(true); return dire('Vidéo stabilisée'); }
        if (r.etat === 'cours' || r.etat === 'attend') { h.innerHTML = `<p><strong>${esc(LV.phrase(r)[0])}</strong><br>${esc(LV.phrase(r)[1])}</p>${r.total ? `<progress max="${r.total}" value="${r.faits}"></progress>` : ''}<p>Tu peux fermer l'appli, la Freebox continue toute seule. L'avancement s'affiche en haut de la vidéo.</p><button class="bouton clair" id="la">Arrêter</button>`; $('#la', f).onclick = () => suivre('POST', { id: i.id, enlever: true }); setTimeout(() => { if (h.isConnected && !$('#feuille').hidden) suivre('GET'); }, 4000); return; }
        h.innerHTML = (r.etat === 'ko' ? `<p class="erreur" role="alert">La Freebox n'y est pas arrivée.</p><p><small>${esc(r.dit || '')}</small></p>` : '') + '<p>La Freebox prépare une seconde version, plus stable. Les bords sont un peu rognés, et une image floue le reste.</p><p>Pour une longue vidéo, compte plusieurs heures. Ta vidéo d\'origine est gardée, et tu passes de l\'une à l\'autre d\'un appui.</p><button class="bouton" id="la">' + (r.etat === 'ko' ? 'Réessayer' : 'Lancer la stabilisation') + '</button>'; $('#la', f).onclick = (e) => { e.target.disabled = true; suivre('POST', { id: i.id }); };
      }; suivre('GET');
    });
  },
  // où en est la stabilisation : une phrase, montrée dans les infos et en haut de la vidéo ouverte
  st: new Map(), regarder: null, gu: 0,
  phrase(r) {
    if (r.etat === 'cours') return ['Stabilisation : ' + r.pct + ' %', r.raison ? 'En pause : ' + r.raison : r.total && r.faits >= r.total ? 'Presque finie, la Freebox assemble le tout' : r.faits ? 'Partie ' + (r.faits + 1) + ' sur ' + r.total + (r.reste !== null ? ', encore ' + LV.duree(r.reste) : '') : r.total ? 'Commencée, première partie sur ' + r.total : r.reste ? 'Encore ' + LV.duree(r.reste) : 'En cours'];
    if (r.etat === 'attend') return ['Stabilisation en attente' + (r.pct ? ', ' + r.pct + ' %' : ''), r.raison ? 'Demande enregistrée. ' + r.raison[0].toUpperCase() + r.raison.slice(1) : 'Demande enregistrée, la Freebox va commencer'];
    return r.etat === 'ko' ? ['Stabilisation ratée', 'Toucher pour voir pourquoi et réessayer'] : null;
  },
  ligneSt(i) { const p = !i.sb && LV.phrase(LV.st.get(i.id) || {}); return ligne('cible', i.sb ? 'Image stabilisée' : p ? p[0] : 'Stabiliser l\'image', i.sb ? 'Prête. La vidéo d\'origine est gardée. Toucher pour l\'enlever' : p ? p[1] : 'Pas encore demandée. Pour une vidéo qui bouge beaucoup', '', 'data-f="st"'); },
  montrer(i) { const a = $('#feuille [data-f=st]'), h = $('#lecteur .h'), b = h && $('.live', h), p = LV.puce(i); if (a) a.outerHTML = LV.ligneSt(i); if (b) b.outerHTML = p; else if (h && p) h.insertAdjacentHTML('beforeend', p); },
  // tant que la vidéo reste ouverte, on suit l'avancement ; quand c'est prêt, la lecture en cours n'est pas coupée
  guetter(i, la, prete) {
    clearTimeout(LV.gu); LV.regarder = null; if (i.k !== 'v' || i.sb || i.x || !(i.d >= 3)) return; const moi = LV.regarder = async () => {
      clearTimeout(LV.gu); if (LV.regarder !== moi || !la()) return; let r = null; if (!$('#ls') || $('#feuille').hidden) { try { r = await api('GET', 'stable?id=' + i.id); } catch (e) { if (e.statut) return; } if (LV.regarder !== moi || !la()) return; }
      if (r) { LV.st.set(i.id, r); if (r.etat === 'fait') { await sync().catch(() => {}); const n = E.items.get(i.id); if (!n || !n.sb || !la()) return; LV.regarder = null; LV.brutes.add(i.id); prete(n); LV.montrer(n); return dire('La version stabilisée est prête', 'Voir', () => { const b = $('#lecteur [data-l=stable]'); if (b) b.click(); }, 10000); } LV.montrer(i); if (r.etat === 'non' || r.etat === 'ko') return; }
      clearTimeout(LV.gu); LV.gu = setTimeout(moi, 5000);
    }; moi();
  },
  // bouton de la vidéo ouverte : stabilisée ou d'origine, au même endroit de la vidéo
  puce(i) {
    if (i.k !== 'v') return ''; if (!i.sb) { const p = LV.phrase(LV.st.get(i.id) || {}); return p ? `<button class="live" data-l="suivi">${ic('cible')}${esc(p[0])}</button>` : ''; }
    const o = LV.brutes.has(i.id); return `<button class="live${o ? '' : ' joue'}" data-l="stable" aria-pressed="${!o}">${ic('cible')}${o ? 'D\'origine' : 'Stabilisée'}</button>`;
  },
  changer(i) { const v = $('#lecteur video'); if (v) LV.depart = { id: i.id, t: v.currentTime }; if (LV.brutes.has(i.id)) LV.brutes.delete(i.id); else LV.brutes.add(i.id); },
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
