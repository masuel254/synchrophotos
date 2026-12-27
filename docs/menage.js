// Faire le ménage : les plus grosses vidéos, et les photos presque identiques. Rien ne part sans un appui, et tout passe par la corbeille.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const ME = {
  r: null, choix: new Map(), n: 20,
  GROS: 5e7, videos: () => memo('grosses', () => E.tri.filter((i) => i.k === 'v' && i.s >= ME.GROS).sort((a, b) => b.s - a.s).slice(0, 300)),
  // les groupes encore vrais : au moins deux photos toujours là
  groupes: () => (ME.r ? ME.r.groupes.map((g) => g.map((x) => E.items.get(x)).filter((i) => i && !i.x)).filter((g) => g.length > 1) : []),
  poids: (l) => l.reduce((s, i) => s + i.s, 0),
  // à garder d'office : les favorites ; sinon celle qui est dans un album, puis la plus lourde, souvent la plus nette
  meilleure(g) { const al = new Set(); E.albums.forEach((a) => a.ids.forEach((x) => al.add(x))); const f = g.filter((i) => i.f); if (f.length) return new Set(f.map((i) => i.id)); return new Set([g.slice().sort((a, b) => (al.has(b.id) ? 1 : 0) - (al.has(a.id) ? 1 : 0) || b.s - a.s)[0].id]); },
  gardees(g) { const k = g.map((i) => i.id).sort().join(); if (!ME.choix.has(k)) ME.choix.set(k, ME.meilleure(g)); return ME.choix.get(k); },
  async charger() { ME.r = await api('GET', 'semblables'); },
  avance: () => (ME.r && ME.r.faits < ME.r.total ? 'La Freebox cherche encore : ' + Math.floor(ME.r.faits / ME.r.total * 100) + ' %' : ''),
  vues: {
    menage(arg) {
      if (arg === 'videos') {
        const l = ME.videos(); V.innerHTML = haut('Grosses vidéos') + `<div class="texte"><p>${l.length ? 'De la plus lourde à la plus légère. Appuie longtemps sur une vidéo pour la choisir, puis touche « Corbeille ».' : ''}</p></div><div id="g"></div>`;
        if (l.length) grille($('#g'), l, { col: 3 }); else $('#g').innerHTML = vide('video', 'Rien à alléger', 'Aucune vidéo ne dépasse 50 Mo.'); return;
      }
      if (arg === 'photos') return ME.photos();
      const v = ME.videos(), c = [...E.items.values()].filter((i) => i.x), dessin = () => {
        if (R.nom !== 'menage' || R.arg) return; const g = ME.groupes(), trop = g.flatMap((x) => { const s = ME.gardees(x); return x.filter((i) => !s.has(i.id)); });
        V.innerHTML = haut('Faire le ménage') + `<div class="lignes">${ligne('video', v.length ? pl(v.length, 'grosse vidéo', 'grosses vidéos') : 'Aucune grosse vidéo', v.length ? oct(ME.poids(v)) + ' en tout' : 'Aucune ne dépasse 50 Mo', '', v.length ? 'data-va="menage-videos"' : '')}${ligne('image', !ME.r ? 'Photos presque identiques' : g.length ? pl(g.length, 'groupe de photos presque identiques', 'groupes de photos presque identiques') : 'Aucune photo presque identique', !ME.r ? ME.ko || 'Un instant…' : [g.length ? pl(trop.length, 'photo en trop', 'photos en trop') + ', ' + oct(ME.poids(trop)) : '', ME.avance()].filter(Boolean).join('. '), '', g.length ? 'data-va="menage-photos"' : '')}${ligne('poubelle', c.length ? pl(c.length, 'élément') + ' à la corbeille' : 'Corbeille vide', c.length ? oct(ME.poids(c)) + ' libérés quand tu la vides, ou après 60 jours' : '', '', c.length ? 'data-va="tri-corbeille"' : '')}</div><div class="texte"><p>Rien ne s'efface sans toi. Ce que tu enlèves passe d'abord 60 jours à la corbeille.</p></div>`;
      };
      dessin(); ME.ko = ''; ME.charger().catch((e) => { ME.ko = e.statut === 404 ? 'Disponible dès que la Freebox aura installé la dernière version' : e.message; }).then(dessin);
    },
  },
  photos() {
    const t = 'Photos presque identiques'; if (!ME.r) { V.innerHTML = haut(t); ME.charger().then(() => { if (R.nom === 'menage' && R.arg === 'photos') ME.photos(); }).catch((e) => dire(e.message)); return; }
    const g = ME.groupes(); V.innerHTML = haut(t) + (g.length ? `<div class="texte"><p>Touche une photo pour la voir en grand, et le rond pour choisir celles que tu gardes. ${esc(ME.avance())}</p></div><div id="lots">${g.slice(0, ME.n).map((x) => { const k = ME.gardees(x); return ME.lot([...x.filter((i) => k.has(i.id)), ...x.filter((i) => !k.has(i.id))]); }).join('')}</div>${g.length > ME.n ? `<div class="bloc"><button class="bouton clair" id="suite">Voir la suite (${nb(g.length - ME.n)})</button></div>` : ''}` : vide('ok', 'Tout est trié', ME.avance() || 'Aucune photo presque identique.'));
    if ($('#suite')) $('#suite').onclick = () => { ME.n += 20; const y = V.scrollTop; ME.photos(); entete(); V.scrollTop = y; }; const h = $('#lots'); if (!h) return;
    h.onclick = async (e) => {
      const s = e.target.closest('.lot'); if (!s) return; const l = s.dataset.l.split(',').map((x) => E.items.get(x)).filter((i) => i && !i.x), k = ME.gardees(l), r = e.target.closest('[data-g]'), o = e.target.closest('[data-o]'), b = e.target.closest('[data-b]');
      if (r) { const id = r.dataset.g; if (k.has(id)) k.delete(id); else k.add(id); s.outerHTML = ME.lot(l); return; }
      if (o) return lecteur(l, o.dataset.o); if (!b) return; const trop = l.filter((i) => !k.has(i.id)).map((i) => i.id), garde = l.filter((i) => k.has(i.id)).map((i) => i.id); s.classList.add('part');
      try {
        if (b.dataset.b === 'tout') { ME.r.groupes = ME.r.groupes.filter((x) => x.join() !== s.dataset.t); await api('POST', 'semblables', { garder: s.dataset.t.split(',') }); }
        else {
          // l'album d'une photo enlevée reçoit celle que l'on garde, sauf s'il en a déjà une du groupe
          const T = new Set(trop); for (const a of [...E.albums.values()]) if (a.ids.some((x) => T.has(x)) && !a.ids.some((x) => garde.includes(x))) await api('POST', 'albums/' + a.id, { ajouter: [garde[0]] });
          await action(trop, 'corbeille');
        }
        s.remove(); if (!$('.lot', V)) ME.photos();
      } catch (x) { s.classList.remove('part'); dire(x.message); }
    };
  },
  lot(g) {
    const k = ME.gardees(g), t = g.length - g.filter((i) => k.has(i.id)).length, brut = ME.r.groupes.find((x) => x.includes(g[0].id)) || g.map((i) => i.id);
    return `<section class="lot" data-l="${g.map((i) => i.id).join()}" data-t="${brut.join()}"><h2>${esc(quand(g[0].t, dateJour))}</h2><div class="rang">${g.map((i) => { const o = k.has(i.id); return `<div class="${o ? 'garde' : 'trop'}"><button class="im" data-o="${i.id}" aria-label="Voir en grand">${imgde(i)}</button><button class="coche" data-g="${i.id}" aria-pressed="${o}" aria-label="Garder cette photo">${ic(o ? 'ok' : 'poubelle')}</button><small>${o ? 'Gardée' : 'Corbeille'} · ${oct(i.s)}</small></div>`; }).join('')}</div><div class="deuxb"><button class="bouton clair" data-b="tout">Tout garder</button><button class="bouton" data-b="oter" ${t && t < g.length ? '' : 'disabled'}>${t === g.length ? 'Gardes-en une' : t ? 'Enlever ' + pl(t, 'photo') : 'Rien à enlever'}</button></div></section>`;
  },
};
