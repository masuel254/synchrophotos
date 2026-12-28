// Réunir deux albums en un seul, et pouvoir revenir en arrière. Aucune photo n'est enlevée. Utilise les outils d'app.js, chargé juste après.
'use strict';
const RE = {
  // les albums les plus proches d'abord : même mois, ou mots en commun
  proches(a) {
    const mois = (n) => (/^\d{4}\/\d\d/.exec(n) || [])[0], mots = (n) => motsDe(n.replace(/[/.,()-]/g, ' ')).filter((w) => w.length > 2 && !/^\d+$/.test(w)), M = new Set(mots(a.nom)), note = (b) => (mois(a.nom) && mois(a.nom) === mois(b.nom) ? 2 : 0) + 2 * mots(b.nom).filter((w) => M.has(w)).length;
    return triAlbums().filter((b) => b.id !== a.id).map((b) => [note(b), b]).sort((x, y) => y[0] - x[0]);
  },
  jours(a) { const l = albumItems(a); return l.length ? (fCourt(l[0].t) === fCourt(l[l.length - 1].t) ? '' : fCourt(l[0].t) + ' – ') + fCourt(l[l.length - 1].t) : ''; },
  dit: (a) => [pl(albumItems(a).length, 'élément'), RE.jours(a), LI.actif(a) ? 'partagé' : ''].filter(Boolean).join(', '),
  lignes(a) { return (E.albums.size > 1 ? ligne('collec', 'Réunir avec un autre album', '', '', 'data-o="m"') : '') + (a.re || []).map((x) => ligne('annuler', 'Séparer de nouveau', x.nom + ', ' + pl(x.n, 'élément'), '', `data-o="x" data-x="${esc(x.id)}"`)).join(''); },
  choisir(a) {
    const L = RE.proches(a), dessine = (q) => { const w = motsDe(q), l = L.filter(([, b]) => !w.length || contient(b.nom, w)).slice(0, w.length ? 40 : 12); return l.map(([, b]) => ligne(couv(b) || 'collec', b.nom, RE.dit(b), '', `data-b="${b.id}"`)).join('') || '<p>Aucun album de ce nom.</p>'; };
    feuille(`<h1>Réunir avec quel album ?</h1><label class="cherche">${ic('loupe')}<input type="search" id="rq" aria-label="Chercher un album" placeholder="Chercher un album" autocomplete="off" autocorrect="off"></label><div class="lignes" id="rl" style="margin-top:12px">${dessine('')}</div>`, (f) => {
      $('#rq', f).oninput = (e) => { $('#rl', f).innerHTML = dessine(e.target.value); }; $('#rl', f).onclick = (e) => { const b = E.albums.get(e.target.closest('[data-b]')?.dataset.b); if (b) RE.confirmer(a, b); };
    });
  },
  // « a » est gardé, « b » y entre
  confirmer(a, b) {
    const x = albumItems(a), s = new Set(x.map((i) => i.id)), y = albumItems(b), neuves = y.filter((i) => !s.has(i.id)).length, communes = y.length - neuves, public_ = LI.actif(a) && neuves > 0;
    const texte = [`${x.length} + ${pl(y.length, 'élément')}${communes ? `, dont ${communes} dans les deux` : ''} : l'album réuni en aura ${nb(x.length + neuves)}. Aucune photo n'est supprimée, et tu pourras les séparer de nouveau.`,
      public_ ? `Attention : cet album est partagé par un lien. Les personnes qui ont ce lien verraient aussi ${neuves > 1 ? 'les ' + nb(neuves) + ' photos ajoutées' : 'la photo ajoutée'}.` : '', LI.actif(b) ? `Le lien de partage de l'album « ${b.nom} » (${pl(y.length, 'élément')}) ne marchera plus.` : ''].filter(Boolean);
    feuille(`<h1>Réunir en un seul album ?</h1><div class="lignes" style="margin-bottom:12px">${ligne(couv(a) || 'collec', a.nom, 'Nom et couverture gardés, ' + RE.dit(a))}${ligne(couv(b) || 'collec', b.nom, 'Rejoint l\'autre, ' + RE.dit(b))}</div>${texte.map((t) => `<p style="margin-bottom:8px">${esc(t)}</p>`).join('')}<div class="bloc">${public_ ? '<button class="bouton" data-r="stop">Réunir et arrêter le lien</button><button class="bouton clair" data-r="garder">Réunir et garder le lien</button>' : '<button class="bouton" data-r="">Réunir</button>'}<button class="bouton clair" id="inv">Garder plutôt l'autre nom</button><button class="bouton clair" data-fermer>Annuler</button></div>`, (f) => {
      const i = $('#inv', f); if (a.nom === b.nom) i.textContent = 'Garder plutôt l\'autre couverture'; i.onclick = () => RE.confirmer(b, a);
      $$('[data-r]', f).forEach((z) => { z.onclick = async () => { fermerF(); try { await RE.faire(a, { reunir: b.id, lien: z.dataset.r }); dire('Albums réunis : ' + a.nom + '.', 'Annuler', () => RE.separer(a.id, b.id), 10000); } catch (e) { dire(e.message); } }; });
    });
  },
  async faire(a, o) { const r = await api('POST', 'albums/' + a.id, o); if (!r.albums) throw new Error('Disponible dès que la Freebox aura installé la dernière version.'); absorber({ items: [], albums: r.albums }); garder(); if (R.nom === 'album' && R.arg === a.id) rafraichir(); else aller('album-' + a.id); },
  async separer(a, b) { await RE.faire({ id: a }, { separer: b }); dire('Les deux albums sont de nouveau séparés.'); },
};
