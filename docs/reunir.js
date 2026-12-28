// Réunir deux albums en un seul, et pouvoir revenir en arrière. Aucune photo n'est enlevée. Utilise les outils d'app.js, chargé juste après.
'use strict';
const REU = {
  // les albums les plus proches d'abord : même mois, ou mots en commun
  proches(a) {
    const mois = (n) => (/^\d{4}\/\d\d/.exec(n) || [])[0], mots = (n) => motsDe(n.replace(/[/.,()-]/g, ' ')).filter((w) => w.length > 2 && !/^\d+$/.test(w)), M = new Set(mots(a.nom)), note = (b) => (mois(a.nom) && mois(a.nom) === mois(b.nom) ? 2 : 0) + 2 * mots(b.nom).filter((w) => M.has(w)).length;
    return triAlbums().filter((b) => b.id !== a.id).map((b) => [note(b), b]).sort((x, y) => y[0] - x[0]);
  },
  jours(a) { const l = albumItems(a); return l.length ? (fCourt(l[0].t) === fCourt(l[l.length - 1].t) ? '' : fCourt(l[0].t) + ' – ') + fCourt(l[l.length - 1].t) : ''; },
  dit: (a) => [pl(albumItems(a).length, 'élément'), REU.jours(a), LI.actif(a) ? 'partagé' : ''].filter(Boolean).join(', '),
  lignes(a) { return (E.albums.size > 1 ? ligne('collec', 'Réunir avec un autre album', '', '', 'data-o="m"') : '') + (a.re || []).map((x) => ligne('annuler', 'Séparer de nouveau', x.nom + ', ' + pl(x.n, 'élément'), '', `data-o="x" data-x="${esc(x.id)}"`)).join(''); },
  choisir(a) {
    const L = REU.proches(a), dessine = (q) => { const w = motsDe(q), l = L.filter(([, b]) => !w.length || contient(b.nom, w)).slice(0, w.length ? 40 : 12); return l.map(([, b]) => ligne(couv(b) || 'collec', b.nom, REU.dit(b), '', `data-b="${b.id}"`)).join('') || '<p>Aucun album de ce nom.</p>'; };
    feuille(`<h1>Réunir avec quel album ?</h1><label class="cherche">${ic('loupe')}<input type="search" id="rq" aria-label="Chercher un album" placeholder="Chercher un album" autocomplete="off" autocorrect="off"></label><div class="lignes" id="rl" style="margin-top:12px">${dessine('')}</div>`, (f) => {
      $('#rq', f).oninput = (e) => { $('#rl', f).innerHTML = dessine(e.target.value); }; $('#rl', f).onclick = (e) => { const b = E.albums.get(e.target.closest('[data-b]')?.dataset.b); if (b) REU.confirmer(a, b); };
    });
  },
  // « a » est gardé, « b » y entre
  confirmer(a, b) {
    const x = albumItems(a), s = new Set(x.map((i) => i.id)), y = albumItems(b), neuves = y.filter((i) => !s.has(i.id)).length, communes = y.length - neuves, public_ = LI.actif(a) && neuves > 0;
    const texte = [`${x.length} + ${pl(y.length, 'élément')}${communes ? `, dont ${communes} dans les deux` : ''} : l'album réuni en aura ${nb(x.length + neuves)}. Aucune photo n'est supprimée, et tu pourras les séparer de nouveau.`,
      public_ ? `Attention : cet album est partagé par un lien. Les personnes qui ont ce lien verraient aussi ${neuves > 1 ? 'les ' + nb(neuves) + ' photos ajoutées' : 'la photo ajoutée'}.` : '', LI.actif(b) ? `Le lien de partage de l'album « ${b.nom} » (${pl(y.length, 'élément')}) ne marchera plus.` : ''].filter(Boolean);
    feuille(`<h1>Réunir en un seul album ?</h1><div class="lignes" style="margin-bottom:12px">${ligne(couv(a) || 'collec', a.nom, 'Nom et couverture gardés, ' + REU.dit(a))}${ligne(couv(b) || 'collec', b.nom, 'Rejoint l\'autre, ' + REU.dit(b))}</div>${texte.map((t) => `<p style="margin-bottom:8px">${esc(t)}</p>`).join('')}<div class="bloc">${public_ ? '<button class="bouton" data-r="stop">Réunir et arrêter le lien</button><button class="bouton clair" data-r="garder">Réunir et garder le lien</button>' : '<button class="bouton" data-r="">Réunir</button>'}<button class="bouton clair" id="inv">Garder plutôt l'autre nom</button><button class="bouton clair" data-fermer>Annuler</button></div>`, (f) => {
      const i = $('#inv', f); if (a.nom === b.nom) i.textContent = 'Garder plutôt l\'autre couverture'; i.onclick = () => REU.confirmer(b, a);
      $$('[data-r]', f).forEach((z) => { z.onclick = async () => { fermerF(); try { await REU.faire(a, { reunir: b.id, lien: z.dataset.r }); dire('Albums réunis : ' + a.nom + '.', 'Annuler', () => REU.separer(a.id, b.id), 10000); } catch (e) { dire(e.message); } }; });
    });
  },
  async faire(a, o) { const r = await api('POST', 'albums/' + a.id, o); if (!r.albums) throw new Error('Disponible dès que la Freebox aura installé la dernière version.'); absorber({ items: [], albums: r.albums }); garder(); if (R.nom === 'album' && R.arg === a.id) rafraichir(); else if (R.nom === 'album') remplacer('album-' + a.id); else aller('album-' + a.id); },
  async separer(a, b) { await REU.faire({ id: a }, { separer: b }); dire('Les deux albums sont de nouveau séparés.'); },
};

// Compléter un album : ce qui l'entoure, jour par jour. Rien n'est ajouté sans que l'on coche.
const AU = {
  PAS: 3, noms: { avant: 'Avant', pendant: 'Pendant', apres: 'Après' },
  // photos hors de l'album, rangées par jour ; « avant » et « apres » : le jour le plus proche de l'album d'abord
  jours(a) {
    const dans = new Set(a.ids), sur = (i) => i.t !== SD && i.dn !== 2, l = albumItems(a).filter(sur), r = { avant: [], pendant: [], apres: [] }; if (!l.length) return r; const d = jourDe(l[0].t), f = jourDe(l[l.length - 1].t);
    for (let k = E.tri.length - 1; k >= 0; k--) { const i = E.tri[k]; if (!sur(i) || dans.has(i.id)) continue; const j = jourDe(i.t), s = r[j < d ? 'avant' : j > f ? 'apres' : 'pendant'], u = s[s.length - 1]; if (u && u.j === j) u.l.push(i); else s.push({ j, l: [i] }); }
    r.avant.reverse(); return r;
  },
  menu(a) {
    const r = AU.jours(a), n = r.pendant.reduce((s, x) => s + x.l.length, 0), dit = (x) => dateJour(x.l[0].t) + ', ' + pl(x.l.length, 'élément'), tout = () => { S.vers = a.id; aller('photos'); }; if (!r.avant.length && !r.apres.length && !n) return tout();
    feuille(`<h1>Ajouter à l'album</h1><div class="lignes">${r.avant.length ? ligne('date', 'Jours d\'avant', 'Le plus proche : ' + dit(r.avant[0]), '', 'data-j="avant"') : ''}${r.apres.length ? ligne('date', 'Jours d\'après', 'Le plus proche : ' + dit(r.apres[0]), '', 'data-j="apres"') : ''}${n ? ligne('collec', 'Même période, pas dans l\'album', pl(n, 'élément'), '', 'data-j="pendant"') : ''}${ligne('image', 'Choisir dans toutes les photos', '', '', 'data-j="tout"')}</div>`, (f) => { f.onclick = (e) => { const j = e.target.closest('[data-j]')?.dataset.j; if (!j) return; f.onclick = null; fermerF(); if (j === 'tout') return tout(); R.au = { q: j, avant: AU.PAS, apres: AU.PAS }; S.vers = a.id; aller('autour-' + a.id); }; });
  },
  vue(id) {
    barre('collections'); const a = E.albums.get(id); if (!a) { V.innerHTML = haut('Album') + (E.pret ? vide('collec', 'Album introuvable', 'Il a peut-être été supprimé.') : ''); return; }
    S.vers = id; const o = R.au = R.au || { q: 'avant', avant: AU.PAS, apres: AU.PAS }, r = AU.jours(a), t = r[o.q], n = o.q === 'pendant' ? t.length : o[o.q], suite = t[n], items = t.slice(0, n).flatMap((x) => (o.q === 'avant' ? [...x.l].reverse() : x.l)), autres = new Set([...E.albums.values()].filter((b) => b.id !== id).flatMap((b) => b.ids)), k = items.filter((i) => autres.has(i.id)).length;
    V.innerHTML = `<div class="tetes">${haut('')}<div class="types" role="group" aria-label="Quels jours">${Object.entries(AU.noms).map(([q, x]) => `<button data-q="${q}" aria-pressed="${q === o.q}">${x}</button>`).join('')}</div></div><div class="texte"><p>${esc(a.nom)}, ${esc(REU.jours(a) || 'sans date')}.${k ? ` « Album » : déjà dans un autre album (${nb(k)}), ${k > 1 ? 'elles y resteront aussi' : 'elle y restera aussi'}.` : ''}</p></div><div id="g"></div>${suite ? `<div class="bloc" style="padding-bottom:24px"><button class="bouton clair" id="sui">Voir plus de jours</button><p style="text-align:center">Ensuite : ${esc(dateJour(suite.l[0].t))}, ${pl(suite.l.length, 'élément')}</p></div>` : ''}`;
    if (items.length) grille($('#g'), items, { jours: true, ailleurs: autres }); else $('#g').innerHTML = vide('image', 'Rien à ajouter ici', o.q === 'pendant' ? 'Toutes les photos de cette période sont déjà dans l\'album.' : 'Aucune photo de ce côté de l\'album.');
    const encore = (y) => { if (G) G.fin(); afficher(y); }; $$('[data-q]', V).forEach((b) => { b.onclick = () => { o.q = b.dataset.q; encore(0); }; }); if ($('#sui', V)) $('#sui', V).onclick = () => { o[o.q] += AU.PAS; encore(V.scrollTop); };
  },
};
