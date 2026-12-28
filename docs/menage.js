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
  // « regle » : la liste faite avec l'ancienne règle, trop large, n'est plus montrée du tout. Il faut celle de la règle stricte
  async charger() { const r = await api('GET', 'semblables'); ME.vieille = !(r.regle >= 2); ME.r = ME.vieille ? { groupes: [], faits: 0, total: 0 } : r; },
  avance: () => (ME.vieille ? 'La liste est refaite avec une règle bien plus stricte. Reviens un peu plus tard.' : ME.r && ME.r.faits < ME.r.total ? 'La Freebox cherche encore : ' + Math.floor(ME.r.faits / ME.r.total * 100) + ' %' : ''),
  // tout ce qui est marqué « Corbeille », dans tous les groupes trouvés, même ceux pas encore affichés. Un groupe sans photo gardée est laissé tel quel.
  aOter() { const l = []; for (const g of ME.groupes()) { const k = ME.gardees(g), t = g.filter((i) => !k.has(i.id)); if (t.length && t.length < g.length) l.push({ t, g: g.filter((i) => k.has(i.id)) }); } return l; },
  // le dernier grand ménage, gardé sur l'iPhone pour pouvoir tout remettre : photos enlevées, et photos ajoutées à leur place dans les albums
  der: (o) => { try { if (o === undefined) return JSON.parse(localStorage.getItem('menage') || 'null'); if (o) localStorage.setItem('menage', JSON.stringify(o)); else localStorage.removeItem('menage'); } catch (e) { /* navigation privée */ } return null; },
  aRemettre: () => { const d = ME.der(); return d ? d.ids.filter((x) => E.items.get(x)?.x) : []; },
  total() { const b = $('#totout'); if (!b) return; const l = ME.aOter().flatMap((x) => x.t); b.disabled = !l.length || ME.enCours; if (!ME.enCours) b.textContent = l.length ? 'Tout enlever : ' + pl(l.length, 'photo') + ', ' + oct(ME.poids(l)) : 'Rien à enlever'; },
  demander() {
    const L = ME.aOter(), l = L.flatMap((x) => x.t); if (!l.length || ME.enCours) return;
    confirmer('Enlever ' + pl(l.length, 'photo') + ' ?', 'Dans ' + pl(L.length, 'groupe') + ', les photos marquées « Corbeille » s\'en vont d\'un coup (' + oct(ME.poids(l)) + '). Celles que tu gardes ne bougent pas. Tout reste 60 jours à la corbeille, et tu pourras tout remettre depuis « Faire le ménage ».', 'Tout enlever', () => ME.oterTout(L));
  },
  async oterTout(L) {
    const n = L.reduce((s, x) => s + x.t.length, 0), d = { ids: [], al: {} }, b = () => $('#totout'); ME.enCours = true; let faits = 0, err = null;
    try {
      for (let k = 0; k < L.length;) { // par paquets : si le réseau coupe, ce qui est fait est connu et peut être remis
        if (b()) { b().disabled = true; b().textContent = nb(faits) + ' sur ' + nb(n) + '…'; } const p = []; let q = 0; while (k < L.length && q < 150) { p.push(L[k]); q += L[k++].t.length; }
        for (const a of [...E.albums.values()]) { const A = new Set(a.ids), plus = p.filter((x) => x.t.some((i) => A.has(i.id)) && !x.g.some((i) => A.has(i.id))).map((x) => x.g[0].id); if (plus.length) { d.al[a.id] = [...(d.al[a.id] || []), ...plus]; ME.der(d); await api('POST', 'albums/' + a.id, { ajouter: plus }); } }
        const ids = p.flatMap((x) => x.t.map((i) => i.id)); d.ids.push(...ids); ME.der(d); await api('POST', 'photos', { ids, action: 'corbeille' }); faits += ids.length;
      }
    } catch (e) { err = e; }
    ME.enCours = false; await sync().catch(() => {}); if (R.nom === 'menage' && R.arg === 'photos') { ME.photos(); entete(); V.scrollTop = 0; }
    if (err) throw new Error(faits ? 'Arrêt après ' + pl(faits, 'photo') + ' : ' + err.message : err.message); dire(pl(faits, 'photo mise', 'photos mises') + ' à la corbeille', 'Annuler', ME.remettre, 15000);
  },
  async remettre() {
    const d = ME.der(), l = ME.aRemettre(); if (!d || !l.length) return; dire('Un instant…', null, null, 60000); for (let k = 0; k < l.length; k += 150) await api('POST', 'photos', { ids: l.slice(k, k + 150), action: 'restaurer' });
    for (const [a, ids] of Object.entries(d.al)) if (E.albums.has(a)) await api('POST', 'albums/' + a, { retirer: ids }); ME.der(null); await sync(); if (R.nom === 'menage') { if (R.arg === 'photos') { ME.photos(); entete(); } else rafraichir(); } dire(pl(l.length, 'photo remise', 'photos remises') + ' à sa place'.replace('sa', l.length > 1 ? 'leur' : 'sa'));
  },
  vues: {
    menage(arg) {
      if (arg === 'videos') {
        const l = ME.videos(); V.innerHTML = haut('Grosses vidéos') + `<div class="texte"><p>${l.length ? 'De la plus lourde à la plus légère. Appuie longtemps sur une vidéo pour la choisir, puis touche « Corbeille ».' : ''}</p></div><div id="g"></div>`;
        if (l.length) grille($('#g'), l, { col: 3 }); else $('#g').innerHTML = vide('video', 'Rien à alléger', 'Aucune vidéo ne dépasse 50 Mo.'); return;
      }
      if (arg === 'photos') return ME.photos();
      const v = ME.videos(), c = [...E.items.values()].filter((i) => i.x), dessin = () => {
        if (R.nom !== 'menage' || R.arg) return; const g = ME.groupes(), trop = g.flatMap((x) => { const s = ME.gardees(x); return x.filter((i) => !s.has(i.id)); });
        V.innerHTML = haut('Faire le ménage') + `<div class="lignes">${ligne('video', v.length ? pl(v.length, 'grosse vidéo', 'grosses vidéos') : 'Aucune grosse vidéo', v.length ? oct(ME.poids(v)) + ' en tout' : 'Aucune ne dépasse 50 Mo', '', v.length ? 'data-va="menage-videos"' : '')}${ligne('image', !ME.r ? 'Photos presque identiques' : g.length ? pl(g.length, 'groupe de photos presque identiques', 'groupes de photos presque identiques') : 'Aucune photo presque identique', !ME.r ? ME.ko || 'Un instant…' : [g.length ? pl(trop.length, 'photo en trop', 'photos en trop') + ', ' + oct(ME.poids(trop)) : '', ME.avance()].filter(Boolean).join('. '), '', g.length ? 'data-va="menage-photos"' : '')}${ligne('poubelle', c.length ? pl(c.length, 'élément') + ' à la corbeille' : 'Corbeille vide', c.length ? oct(ME.poids(c)) + ' libérés quand tu la vides, ou après 60 jours' : '', '', c.length ? 'data-va="tri-corbeille"' : '')}${ME.aRemettre().length ? ligne('annuler', 'Remettre les photos enlevées', 'Ton dernier grand ménage : ' + pl(ME.aRemettre().length, 'photo'), '', 'id="rem"') : ''}</div><div class="texte"><p>Rien ne s'efface sans toi. Ce que tu enlèves passe d'abord 60 jours à la corbeille.</p></div>`; if ($('#rem')) $('#rem').onclick = () => { $('#toast').hidden = true; confirmer('Remettre ' + pl(ME.aRemettre().length, 'photo') + ' ?', 'Elles reviennent dans tes photos et dans leurs albums.', 'Remettre', ME.remettre); };
      };
      dessin(); ME.ko = ''; ME.charger().catch((e) => { ME.ko = e.statut === 404 ? 'Disponible dès que la Freebox aura installé la dernière version' : e.message; }).then(dessin);
    },
  },
  photos() {
    const t = 'Photos presque identiques'; if (!ME.r) { V.innerHTML = haut(t); ME.charger().then(() => { if (R.nom === 'menage' && R.arg === 'photos') ME.photos(); }).catch((e) => dire(e.message)); return; }
    const g = ME.groupes(); V.innerHTML = haut(t) + (g.length ? `<div class="texte"><p>Même cadrage, mêmes personnes, même pose. Touche une photo pour la voir en grand, et le rond pour choisir celles que tu gardes. ${esc(ME.avance())}</p></div><div class="toutoter"><button class="bouton" id="totout"></button></div><div id="lots">${g.slice(0, ME.n).map((x) => { const k = ME.gardees(x); return ME.lot([...x.filter((i) => k.has(i.id)), ...x.filter((i) => !k.has(i.id))]); }).join('')}</div>${g.length > ME.n ? `<div class="bloc"><button class="bouton clair" id="suite">Voir la suite (${nb(g.length - ME.n)})</button></div>` : ''}` : vide('ok', ME.vieille || ME.avance() ? 'Rien pour l\'instant' : 'Tout est trié', ME.avance() || 'Aucune photo presque identique.'));
    if ($('#totout')) $('#totout').onclick = ME.demander; ME.total();
    if ($('#suite')) $('#suite').onclick = () => { ME.n += 20; const y = V.scrollTop; ME.photos(); entete(); V.scrollTop = y; }; const h = $('#lots'); if (!h) return;
    h.onclick = async (e) => {
      const s = e.target.closest('.lot'); if (!s || ME.enCours) return; const l = s.dataset.l.split(',').map((x) => E.items.get(x)).filter((i) => i && !i.x), k = ME.gardees(l), r = e.target.closest('[data-g]'), o = e.target.closest('[data-o]'), b = e.target.closest('[data-b]');
      if (r) { const id = r.dataset.g; if (k.has(id)) k.delete(id); else k.add(id); s.outerHTML = ME.lot(l); ME.total(); return; }
      if (o) return lecteur(l, o.dataset.o); if (!b) return; const trop = l.filter((i) => !k.has(i.id)).map((i) => i.id), garde = l.filter((i) => k.has(i.id)).map((i) => i.id); s.classList.add('part');
      try {
        if (b.dataset.b === 'tout') { ME.r.groupes = ME.r.groupes.filter((x) => x.join() !== s.dataset.t); await api('POST', 'semblables', { garder: s.dataset.t.split(',') }); }
        else {
          // l'album d'une photo enlevée reçoit celle que l'on garde, sauf s'il en a déjà une du groupe
          const T = new Set(trop); for (const a of [...E.albums.values()]) if (a.ids.some((x) => T.has(x)) && !a.ids.some((x) => garde.includes(x))) await api('POST', 'albums/' + a.id, { ajouter: [garde[0]] });
          await action(trop, 'corbeille');
        }
        s.remove(); ME.total(); if (!$('.lot', V)) ME.photos();
      } catch (x) { s.classList.remove('part'); dire(x.message); }
    };
  },
  lot(g) {
    const k = ME.gardees(g), t = g.length - g.filter((i) => k.has(i.id)).length, brut = ME.r.groupes.find((x) => x.includes(g[0].id)) || g.map((i) => i.id);
    return `<section class="lot" data-l="${g.map((i) => i.id).join()}" data-t="${brut.join()}"><h2>${esc(quand(g[0].t, dateJour))}</h2><div class="rang">${g.map((i) => { const o = k.has(i.id); return `<div class="${o ? 'garde' : 'trop'}"><button class="im" data-o="${i.id}" aria-label="Voir en grand">${imgde(i)}</button><button class="coche" data-g="${i.id}" aria-pressed="${o}" aria-label="Garder cette photo">${ic(o ? 'ok' : 'poubelle')}</button><small>${o ? 'Gardée' : 'Corbeille'} · ${oct(i.s)}</small></div>`; }).join('')}</div><div class="deuxb"><button class="bouton clair" data-b="tout">Tout garder</button><button class="bouton clair" data-b="oter" ${t && t < g.length ? '' : 'disabled'}>${t === g.length ? 'Gardes-en une' : t ? 'Enlever ' + pl(t, 'photo') : 'Rien à enlever'}</button></div></section>`;
  },
};
