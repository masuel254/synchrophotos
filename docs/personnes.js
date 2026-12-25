// Personnes : les visages regroupés par la Freebox. On donne un prénom, on réunit deux groupes, on retire un visage mal rangé.
// Rien n'est changé dans les photos. Utilise les outils d'app.js, chargé juste après.
'use strict';
const PE = {
  l: null, seuls: false, caches: false, choix: null, max: 120,
  lire() { if (!PE.l) { try { PE.l = JSON.parse(localStorage.getItem('personnes')); } catch (e) { PE.l = null; } } return PE.l; },
  async charger() { const r = await api('GET', 'personnes'); PE.l = r; try { localStorage.setItem('personnes', JSON.stringify(r)); } catch (e) { /* mémoire de l'iPhone pleine */ } return r; },
  tete: (v) => `<img class="visage" src="${media('m/' + v + '/v')}" alt="" loading="lazy" decoding="async">`,
  carte: (g) => `<button class="tetep" data-va="personne-${g.id}"><span class="im">${PE.tete(g.tete)}</span><strong${g.nom ? '' : ' class="sans"'}>${esc(g.nom || 'Qui est-ce ?')}</strong><small>${pl(g.n, 'photo')}</small></button>`,
  // pour Collections : les personnes déjà connues de l'iPhone, sans attendre
  rang() { const l = (PE.lire()?.groupes || []).filter((g) => !g.cache).slice(0, 12); return titre('Personnes', 'personnes') + (l.length ? `<div class="rang">${l.map(PE.carte).join('')}</div>` : `<div class="lignes" style="padding-top:0;padding-bottom:0">${ligne('personne', 'Retrouver les personnes', 'Les visages de tes photos, regroupés', '', 'data-va="personnes"')}</div>`); },
  trouver(q) { const m = norm(q).trim(); return m.length < 2 ? [] : (PE.lire()?.groupes || []).filter((g) => g.nom && norm(g.nom).includes(m)); },

  // ---------- L'analyse de la nuit ----------
  nuit(e) {
    if (!e) return ''; const n = e.v === 2 && e.total ? nb(e.faits) + ' photos regardées sur ' + nb(e.total) : '', suite = n ? n + '. ' : '';
    return e.stop ? suite + 'Arrêté par toi.' : e.etat === 'marche' && e.age < 6 * 60e3 ? n + (e.pause ? ', en pause' : ', en cours') : e.etat === 'fini' && e.v === 2 ? 'Toutes tes photos ont été regardées' : e.etat === 'abandon' ? suite + 'Arrêté : ' + (e.raison || '') : e.etat === 'arret' ? suite + (e.raison || 'Interrompu.') + ' Suite la nuit prochaine' : suite + (n ? 'Suite cette nuit' : 'Toutes les photos, la nuit à partir de 1 h 30');
  },
  ligne: (e) => (e ? ligne('personne', 'Reconnaissance des personnes', PE.nuit(e), '', 'id="vis"') : ''),
  bilan(e) {
    const reste = Math.max(0, (e.total || 0) - (e.faits || 0)), nuits = e.ms && reste ? Math.ceil(reste * e.ms / 3600e3 / 4.75) : 0, coupe = e.stop || e.etat === 'abandon';
    feuille(`<h1>Recherche des visages</h1><div class="lignes" style="padding:14px 0">${ligne('lune', PE.nuit(e), nuits && !coupe ? 'Encore ' + pl(nuits, 'nuit') + ' environ' : '')}${e.visages ? ligne('personne', pl(e.visages, 'visage trouvé', 'visages trouvés'), 'Sur ' + pl(e.avec, 'photo') + (e.rates ? ', ' + pl(e.rates, 'photo illisible', 'photos illisibles') : '')) : ''}${e.ms ? ligne('horloge', (e.ms / 1000).toFixed(1).replace('.', ',') + ' s par photo', e.libreMin ? nb(e.memoire) + ' Mo de mémoire utilisés, ' + nb(e.libreMin) + ' Mo encore libres' : '') : ''}</div><p>Tout se passe sur ta Freebox, la nuit. Rien n'est envoyé ailleurs, et les caméras passent toujours avant.</p><div class="bloc"><button class="bouton${coupe ? '' : ' clair'}" id="pa">${coupe ? 'Reprendre la nuit prochaine' : 'Arrêter la recherche'}</button></div>`, (f) => {
      $('#pa', f).onclick = async () => { fermerF(); try { await api('POST', 'personnes', { action: 'analyse', arret: !coupe }); dire(coupe ? 'La recherche reprendra la nuit prochaine.' : 'Recherche arrêtée. Les groupes déjà faits restent.'); if (R.nom === 'personnes') PE.vues.personnes(); else if (R.nom === 'sauvegarde') reglages(); } catch (x) { dire(x.message); } };
    });
  },

  // ---------- Pages ----------
  vues: {
    personnes() {
      const ici = () => R.nom === 'personnes', dessiner = (r) => {
        const y = V.scrollTop, l = r.groupes.filter((g) => !g.cache), c = r.groupes.filter((g) => g.cache), noms = l.filter((g) => g.nom), sans = l.filter((g) => !g.nom); barre('collections');
        V.innerHTML = haut('Personnes', `<button class="rond" id="pn" aria-label="Recherche des visages">${ic('info')}</button>`) + (l.length ? '<div class="texte"><p>Touche un visage pour voir ses photos et lui donner un prénom. Le même prénom réunit deux groupes.</p></div>' : r.nSeuls ? '' : vide('personne', r.range ? 'Un instant…' : 'Pas encore de visages', r.range ? 'La Freebox regroupe les visages.' : 'La Freebox les cherche la nuit.'))
          + (noms.length ? `<div class="tetes3">${noms.map(PE.carte).join('')}</div>` : '') + (sans.length ? (noms.length ? '<div class="titre"><h2>Sans prénom</h2></div>' : '') + `<div class="tetes3">${sans.slice(0, PE.max).map(PE.carte).join('')}</div>` + (sans.length > PE.max ? '<div class="bloc"><button class="bouton clair" id="pm">Voir plus</button></div>' : '') : '')
          + (r.nSeuls ? `<div class="titre"><h2>Vus une seule fois : ${nb(r.nSeuls)}</h2><button id="ps">${PE.seuls ? 'Masquer' : 'Afficher'}</button></div>${PE.seuls ? `<div class="tetes3">${r.seuls.map(PE.carte).join('')}</div>` : ''}` : '') + (c.length ? `<div class="titre"><h2>Personnes cachées : ${nb(c.length)}</h2><button id="pc">${PE.caches ? 'Masquer' : 'Afficher'}</button></div>${PE.caches ? `<div class="tetes3">${c.map(PE.carte).join('')}</div>` : ''}` : '')
          + `<div class="lignes">${ligne('lune', PE.nuit(r.nuit) || 'La recherche commencera la nuit prochaine', 'Recherche des visages', '', 'id="pl2"')}</div>`;
        entete(); V.scrollTop = y; const b = (s, f) => { if ($(s)) $(s).onclick = f; }; ['#pn', '#pl2'].forEach((s) => b(s, () => PE.bilan(r.nuit || {}))); b('#ps', () => { PE.seuls = !PE.seuls; dessiner(PE.l); }); b('#pc', () => { PE.caches = !PE.caches; dessiner(PE.l); }); b('#pm', () => { PE.max += 300; dessiner(PE.l); });
      };
      const p = PE.lire(); if (p) dessiner(p); else { barre('collections'); V.innerHTML = haut('Personnes') + vide('personne', 'Un instant…', 'Lecture des visages.'); }
      const suivre = async () => { try { const r = await PE.charger(); if (!ici() || !$('#feuille').hidden) return; dessiner(r); if (r.range) setTimeout(() => ici() && suivre(), 3000); } catch (e) { if (ici() && !PE.l) { V.innerHTML = haut('Personnes') + vide('personne', 'Pas encore disponible', e.statut === 404 ? 'La Freebox installera cette page avec sa prochaine mise à jour.' : e.message); entete(); } else if (ici()) dire(e.message); } }; suivre();
    },
    async personne(id) {
      const ici = () => R.nom === 'personne' && R.arg === id, connu = (PE.lire()?.groupes || []).find((g) => g.id === +id); PE.choix = null; barre('collections'); V.innerHTML = haut('') + `<div class="albtete"><h1>${esc(connu?.nom || 'Qui est-ce ?')}</h1></div>`;
      let g; try { g = (await api('GET', 'personnes/' + encodeURIComponent(id))).groupe; } catch (e) { if (ici()) { V.innerHTML = haut('Personnes') + vide('personne', 'Groupe introuvable', e.message); entete(); } return; }
      if (!ici()) return; const agir = async (o) => { const r = await api('POST', 'personnes', Object.assign({ id: g.id }, o)); PE.charger().catch(() => {}); return r.groupe; }, relire = () => PE.vues.personne(id), vers = (r) => { if (r && String(r.id) !== id) { history.replaceState(history.state, '', '#personne-' + r.id); R.arg = String(r.id); R.cle = 'personne-' + r.id; PE.vues.personne(R.arg); } else if (r) relire(); else history.back(); };
      const nommer = () => {
        const noms = (PE.lire()?.groupes || []).filter((x) => x.nom && x.id !== g.id);
        feuille(`<h1>Qui est-ce ?</h1><form><label class="champ">Prénom<input name="v" value="${esc(g.nom)}" maxlength="60" autocomplete="off" autocapitalize="words"></label>${noms.length ? `<div class="puces" style="padding:0 0 4px">${noms.slice(0, 30).map((x) => `<button type="button" data-n="${esc(x.nom)}">${esc(x.nom)}</button>`).join('')}</div>` : ''}<button class="bouton">Enregistrer</button></form>`, (f) => {
          const i = $('input', f), faire = async (nom) => { fermerF(); try { const deja = noms.some((x) => norm(x.nom) === norm(nom)); vers(await agir({ action: 'nom', nom })); if (deja) dire('Ajouté aux photos de ' + nom + '.'); } catch (x) { dire(x.message); } }; i.focus(); i.select(); $('form', f).onsubmit = (e) => { e.preventDefault(); faire(i.value.trim()); }; $$('[data-n]', f).forEach((b) => { b.onclick = () => faire(b.dataset.n); });
        });
      };
      const items = [...new Set(g.visages.map((v) => v.id))].map((x) => E.items.get(x)).filter((i) => i && !i.x).sort((a, b) => b.t - a.t), date = (v) => (E.items.get(v.id) || { t: 0 }).t, vis = g.visages.slice().sort((a, b) => date(b) - date(a)); let combien = 60, onglet = PE.onglet || 'v';
      V.innerHTML = haut('', `<button class="rond" id="op" aria-label="Options">${ic('points')}</button>`) + `<div class="fichep"><span class="im">${g.tete ? PE.tete(g.tete) : ''}</span><div><h1>${esc(g.nom || 'Qui est-ce ?')}</h1><p>${pl(items.length, 'photo')}</p></div></div>${g.nom ? '' : '<div class="bloc"><button class="bouton" id="no">Donner un prénom</button></div>'}`
        + (g.proches.length ? `<div class="titre"><h2>Est-ce la même personne ?</h2></div><div class="rang">${g.proches.map((h) => `<div class="tetep memes" data-h="${h.id}"><button class="im" data-va="personne-${h.id}" aria-label="Voir ce groupe">${PE.tete(h.tete)}</button><strong${h.nom ? '' : ' class="sans"'}>${esc(h.nom || pl(h.n, 'photo'))}</strong><span><button data-r="oui">Oui</button><button data-r="non">Non</button></span></div>`).join('')}</div>` : '')
        + '<div class="puces onglets"><button data-o="v">Visages</button><button data-o="p">Photos</button></div><div id="g"></div>'; entete();
      const visages = () => {
        const s = PE.choix; if (G) G.fin(); const h = $('#g'); h.className = ''; h.removeAttribute('style');
        h.innerHTML = `<div class="retirer"><p>${s ? 'Touche les visages à retirer.' : 'Un visage n\'est pas à sa place ? Retire-le, la photo ne change pas.'}</p>${s ? `<button class="bouton clair" id="va">Annuler</button><button class="bouton" id="vr" ${s.size ? '' : 'disabled'}>${s.size ? 'Retirer ' + pl(s.size, 'visage') : 'Retirer'}</button>` : '<button class="bouton clair" id="vs">Retirer</button>'}</div><div class="tetes5">${vis.slice(0, combien).map((v) => `<button data-v="${v.v}" class="${s && s.has(v.v) ? 'oui' : ''}" aria-label="Visage du ${esc(fCourt(date(v)))}">${PE.tete(v.v)}</button>`).join('')}</div><div class="bloc">${vis.length > combien ? '<button class="bouton clair" id="vp">Voir plus de visages</button>' : ''}</div>`;
        const b = (q, f) => { if ($(q)) $(q).onclick = f; }; b('#vp', () => { combien += 200; visages(); }); b('#vs', () => { PE.choix = new Set(); visages(); }); b('#va', () => { PE.choix = null; visages(); });
        b('#vr', async () => { const l = [...PE.choix]; PE.choix = null; try { const r = await agir({ action: 'retirer', visages: l }); dire(pl(l.length, 'visage retiré', 'visages retirés') + '.'); if (ici()) { if (r && r.n) relire(); else history.back(); } } catch (x) { dire(x.message); } });
        $$('[data-v]', h).forEach((e) => { e.onclick = () => { const v = e.dataset.v; if (!PE.choix) return lecteur(items, v.slice(0, 20)); if (PE.choix.has(v)) PE.choix.delete(v); else PE.choix.add(v); e.classList.toggle('oui'); const r = $('#vr'); r.disabled = !PE.choix.size; r.textContent = PE.choix.size ? 'Retirer ' + pl(PE.choix.size, 'visage') : 'Retirer'; }; });
      };
      const montrer = (o) => { onglet = PE.onglet = o; PE.choix = null; $$('.onglets [data-o]', V).forEach((b) => b.setAttribute('aria-pressed', b.dataset.o === o)); if (o === 'v') visages(); else { $('#g').textContent = ''; if (items.length) grille($('#g'), items, { jours: true }); } };
      $$('.onglets [data-o]', V).forEach((b) => { b.onclick = () => montrer(b.dataset.o); }); montrer(onglet); if ($('#no')) $('#no').onclick = nommer;
      $$('.memes', V).forEach((c) => { c.onclick = async (e) => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; try { const n = await agir({ action: r === 'oui' ? 'reunir' : 'differents', avec: +c.dataset.h }); if (!ici()) return; if (r === 'oui') { vers(n); dire('Réunis.'); } else { c.remove(); if (!$('.memes', V)) relire(); } } catch (x) { dire(x.message); } }; });
      $('#op').onclick = () => feuille(`<h1>${esc(g.nom || 'Cette personne')}</h1><div class="lignes">${ligne('crayon', g.nom ? 'Changer le prénom' : 'Donner un prénom', 'Le même prénom qu\'un autre groupe les réunit', '', 'data-k="n"')}${ligne(g.cache ? 'ok' : 'croix', g.cache ? 'Ne plus cacher' : 'Cacher cette personne', 'Ses photos restent dans SynchroPhotos', '', 'data-k="c"')}${items.length ? ligne('collec', 'Créer un album', 'Avec toutes ses photos', '', 'data-k="a"') : ''}</div>`, (f) => { f.onclick = async (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; f.onclick = null; if (k === 'n') return nommer(); if (k === 'a') return demander('Nouvel album', 'Nom', g.nom, 'Créer', async (nom) => { const r = await api('POST', 'albums', { nom, ajouter: items.map((i) => i.id) }); absorber({ items: [], albums: [r.album] }); garder(); aller('album-' + r.album.id); }); fermerF(); try { await agir({ action: 'cacher', cache: !g.cache }); dire(g.cache ? 'De nouveau visible.' : 'Personne cachée.'); history.back(); } catch (x) { dire(x.message); } }; });
    },
  },
};
// un visage pas encore découpé : on le redemande tout seul, de moins en moins souvent
document.addEventListener('load', (e) => { if (e.target.classList?.contains('visage')) e.target.classList.add('la'); }, true);
document.addEventListener('error', (e) => { const i = e.target; if (!i.classList?.contains('visage')) return; const n = +i.dataset.n || 0; if (n > 7) return i.classList.add('la'); i.dataset.n = n + 1; setTimeout(() => { if (i.isConnected) { const u = i.src; i.removeAttribute('src'); i.src = u.replace(/([?&])e=[0-9]+$/, '') + (u.includes('?') && !/\?e=/.test(u) ? '&' : '?') + 'e=' + (n + 1); } }, Math.min(30000, 1500 * 2 ** n)); }, true);
