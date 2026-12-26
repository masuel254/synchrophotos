// Diaporama d'une année ou d'un album, joué dans l'appli. Rien n'est fabriqué ni changé sur la Freebox.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const DI = {
  e: null, DUREE: 4500, NOMBRE: 60,
  // ce que l'on a retiré, et la sélection de chaque année : gardés sur l'iPhone pour retrouver le même diaporama
  lire() { try { return JSON.parse(localStorage.getItem('diapos')) || {}; } catch (e) { return {}; } },
  garder(cle, o) { const d = DI.lire(); d[cle] = Object.assign(d[cle] || {}, o); try { localStorage.setItem('diapos', JSON.stringify(d)); } catch (e) { /* mémoire de l'iPhone pleine */ } },
  bonne: (i) => i && !i.x && i.k === 'p' && i.m === 1 && i.t !== SD && !capture(i) && !/\.(png|gif)$/i.test(i.n),
  annees() { return memo('diapoAns', () => { const m = new Map(); E.tri.forEach((i) => { if (i.dn !== 2 && DI.bonne(i)) { const a = an(i.t); if (!m.has(a)) m.set(a, []); m.get(a).push(i); } }); return [...m].filter((x) => x[1].length >= 12).sort((a, b) => b[0] - a[0]); }); },
  // Des photos réparties sur les mois, un moment à la fois. Une rafale ne compte qu'une fois.
  // « gens » : combien de personnes connues figurent sur chaque photo ; « graine » et « vues » (déjà montrées) changent la sélection.
  choisir(l, gens, albums, graine, max, vues = new Set()) {
    const hasard = (id) => { let h = graine * 7919 + 17; for (let k = 0; k < id.length; k++) h = (h * 31 + id.charCodeAt(k)) % 1000003; return h / 1000003; };
    const note = (i) => (i.f ? 5 : 0) + Math.min(2, gens.get(i.id) || 0) * 2 + (albums.has(i.id) ? 1.5 : 0) + (i.v ? 0.5 : 0) - (/-WA\d|whatsapp|received|fb_img/i.test(i.n) ? 3 : !i.ap ? 1 : 0) + hasard(i.id) * 1.5 - (vues.has(i.id) ? 4 : 0);
    const mois = new Map(); let raf = null, mom = null;
    l.slice().sort((a, b) => a.t - b.t).forEach((i) => {
      const n = note(i), m = new Date(i.t).getUTCMonth(); if (raf && i.t - raf.fin < 90e3) { raf.fin = i.t; if (n > raf.n) { raf.i = i; raf.n = n; } return; }
      if (!mom || i.t - mom.fin > 4 * 36e5 || mom.m !== m) { mom = { m, r: [], fin: i.t }; if (!mois.has(m)) mois.set(m, []); mois.get(m).push(mom); } mom.fin = i.t; raf = { i, n, fin: i.t }; mom.r.push(raf);
    });
    // chaque mois a sa part, sans que les vacances prennent tout
    const M = [...mois].map(([m, x]) => ({ m, x, n: x.reduce((s, q) => s + q.r.length, 0), pris: [] })), total = M.reduce((s, q) => s + Math.sqrt(q.n), 0) || 1; M.forEach((q) => { q.part = Math.min(q.n, Math.max(1, Math.round(max * Math.sqrt(q.n) / total))); });
    M.forEach((q) => {
      q.x.forEach((o) => { o.r.sort((a, b) => b.n - a.n); o.k = 0; });
      while (q.pris.length < q.part) { // le meilleur moment suivant ; un moment déjà servi attend son tour
        let b = null, v = -1e9; q.x.forEach((o) => { if (o.k < o.r.length) { const s = o.r[o.k].n + Math.min(3, Math.log2(1 + o.r.length)) * 0.6 - o.k * 3; if (s > v) { v = s; b = o; } } }); if (!b) break; q.pris.push(b.r[b.k++].i);
      }
    });
    return M.flatMap((q) => q.pris).sort((a, b) => a.t - b.t);
  },
  async annee(a, neuve) {
    const cle = String(a), g = DI.lire()[cle] || {}, non = new Set(g.non), l = (DI.annees().find((x) => x[0] === +a) || [0, []])[1].filter((i) => !non.has(i.id)); if (!l.length) return dire('Pas encore assez de photos pour cette année.');
    let ids = !neuve && g.ids ? g.ids.filter((x) => !non.has(x) && DI.bonne(E.items.get(x)) && an(E.items.get(x).t) === +a) : [];
    if (ids.length < 5) {
      const graine = (g.graine || 0) + (neuve ? 1 : 0), gens = new Map(), albums = new Set(); E.albums.forEach((x) => x.ids.forEach((y) => albums.add(y))); dire('Choix des photos…', null, null, 20000);
      const noms = (PE.lire()?.groupes || []).filter((x) => x.nom && !x.cache).sort((x, y) => y.n - x.n).slice(0, 8); // sans la Freebox, on choisit quand même
      await Promise.race([Promise.all(noms.map(async (x) => { try { const r = await api('GET', 'personnes/' + x.id + '?ids=1'); new Set(r.ids || r.groupe.visages.map((v) => v.id)).forEach((y) => gens.set(y, (gens.get(y) || 0) + 1)); } catch (e) { /* tant pis pour cette personne */ } })), new Promise((ok) => setTimeout(ok, 5000))]);
      ids = DI.choisir(l, gens, albums, graine, DI.NOMBRE, new Set(neuve ? g.ids : [])).map((i) => i.id); DI.garder(cle, { ids, graine }); $('#toast').hidden = true;
    }
    DI.jouer({ cle, titre: cle, sous: 'Ton année en ' + pl(ids.length, 'photo'), ids, autre: () => DI.annee(a, true) });
  },
  album(a) { const cle = 'album-' + a.id, non = new Set((DI.lire()[cle] || {}).non), ids = albumItems(a).filter((i) => i.k === 'p' && i.m === 1 && !non.has(i.id)).map((i) => i.id); if (!ids.length) return dire('Aucune photo à montrer dans cet album.'); DI.jouer({ cle, titre: a.nom.replace(/^\d{4}(\/\d\d)? - /, ''), sous: pl(ids.length, 'photo'), ids }); },
  liste() { const l = DI.annees(); feuille(`<h1>Diaporama de l'année</h1>${l.length ? `<p>L'appli choisit environ ${DI.NOMBRE} photos, réparties sur les mois.</p><div class="lignes" style="margin-top:12px">${l.map(([a, x]) => ligne(x[x.length >> 1], String(a), pl(x.length, 'photo'), '', `data-d="${a}"`)).join('')}</div>` : '<p>Il faut au moins 12 photos dans une année.</p>'}`, (f) => { f.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; f.onclick = null; fermerF(); DI.annee(+b.dataset.d); }; }); },
  ouvert: () => !!DI.e,
  jouer(o) {
    const deja = !!DI.e; if (deja) DI.arreter(); let B = $('#diapo'); if (!B) { B = document.createElement('div'); B.id = 'diapo'; B.setAttribute('role', 'dialog'); B.setAttribute('aria-label', 'Diaporama'); document.body.append(B); }
    B.hidden = false; B.innerHTML = `<div class="scene"></div><div class="dit"></div><div class="dh"><button class="rond" data-d="fermer" aria-label="Fermer">${ic('croix')}</button><span></span><button class="rond" data-d="retirer" aria-label="Retirer cette photo du diaporama">${ic('poubelle')}</button></div><div class="db"><div class="fil"><i></i></div><p></p><div><button class="rond" data-d="avant" aria-label="Précédente">${ic('retour')}</button><button class="rond jeu" data-d="pause"></button><button class="rond" data-d="apres" aria-label="Suivante">${ic('suite')}</button></div></div>`;
    const e = DI.e = { ...o, ids: o.ids.slice(), k: -1, joue: true, fin: false, tour: 0, B, tC: 0, t: 0 }; if (!deja) history.pushState({ p: R.prof, diapo: 1 }, '');
    B.onclick = (x) => { const d = x.target.closest('[data-d]')?.dataset.d; if (d) return DI.faire(d); if (e.fin) return; if (B.classList.contains('nu')) DI.montrer(); else DI.cacher(); };
    let g = null; B.onpointerdown = (x) => { g = x.target.closest('button') ? null : [x.clientX, x.clientY]; }; B.onpointerup = (x) => { if (!g) return; const dx = x.clientX - g[0], dy = x.clientY - g[1]; g = null; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { DI.glisse = Date.now(); DI.aller(dx < 0 ? 1 : -1); } else if (dy > 110) history.back(); };
    DI.veiller(); DI.cacher(); $('.dit', B).innerHTML = `<h1>${esc(o.titre)}</h1><p>${esc(o.sous)}</p>`; B.classList.add('debut'); DI.aller(1, 5200);
  },
  async veiller() { try { if (navigator.wakeLock && DI.e) { const v = await navigator.wakeLock.request('screen'); if (DI.e) DI.e.verrou = v; else v.release(); } } catch (e) { /* batterie faible */ } },
  charge(i) { const g = new Image(); g.src = mini(i, 'm'); g.alt = ''; g.draggable = false; return g; },
  async aller(d, duree) {
    const e = DI.e; if (!e) return; clearTimeout(e.t); const n = ++e.tour, k = Math.max(0, e.k + d); if (k >= e.ids.length) return DI.finir(); const i = E.items.get(e.ids[k]); if (!i || i.x) { e.ids.splice(k, 1); if (d > 0) return DI.aller(d, duree); return e.ids.length ? DI.aller(0) : DI.finir(); }
    const g = e.suivante && e.suivante.id === i.id ? e.suivante.g : DI.charge(i); try { await Promise.race([g.decode(), new Promise((_, ko) => setTimeout(ko, 15000))]); } catch (x) { if (DI.e !== e || n !== e.tour) return; if (!navigator.onLine) { e.t = setTimeout(() => DI.aller(d, duree), 3000); return; } e.rate = (e.rate || 0) + 1; if (e.rate > 5) return DI.finir('La Freebox ne répond pas. Réessaie dans un instant.'); e.k = k; return DI.aller(d < 0 && k ? -1 : 1, duree); }
    if (DI.e !== e || n !== e.tour) return; e.rate = 0; const B = e.B, S = $('.scene', B), p = document.createElement('div'); e.k = k; e.fin = false; B.classList.remove('fini');
    p.className = 'vue' + (k % 2 ? ' b' : ''); p.innerHTML = `<img class="fond" src="${mini(i)}" alt="">`; g.className = 'nette'; p.append(g); S.append(p); requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('la'))); setTimeout(() => { while (S.children.length > 1 && S.firstChild !== p && p.isConnected) S.firstChild.remove(); }, 1100);
    const T = $('.dit', B); if (!B.classList.contains('debut') || k > 0) { B.classList.remove('debut'); const m = fMois(i.t); if (e.mois !== m) { e.mois = m; T.innerHTML = `<h2>${esc(maj1(/^\d{4}$/.test(e.cle) ? fMoisN(i.t) : m))}</h2>`; T.classList.remove('passe'); void T.offsetWidth; T.classList.add('passe'); } else if (!T.classList.contains('passe')) T.textContent = ''; }
    $('.dh span', B).textContent = (k + 1) + ' sur ' + e.ids.length; $('.db p', B).textContent = [fLong(i.t), i.v].filter(Boolean).join(' • '); $('.fil i', B).style.width = 100 * (k + 1) / e.ids.length + '%'; DI.bouton();
    const s = E.items.get(e.ids[k + 1]); e.suivante = s ? { id: s.id, g: DI.charge(s) } : null; if (e.joue) e.t = setTimeout(() => DI.aller(1), duree || DI.DUREE);
  },
  bouton() { const b = $('[data-d=pause]', DI.e.B), j = DI.e.joue; b.innerHTML = j ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 5.500V18.500M15.500 5.500V18.500"/></svg>' : ic('video'); b.setAttribute('aria-label', j ? 'Pause' : 'Lecture'); },
  montrer() { const e = DI.e; e.B.classList.remove('nu'); clearTimeout(e.tC); if (e.joue) e.tC = setTimeout(DI.cacher, 3500); },
  cacher() { const e = DI.e; if (!e || Date.now() - (DI.glisse || 0) < 300) return; clearTimeout(e.tC); if (!e.fin) e.B.classList.add('nu'); },
  faire(d) {
    const e = DI.e; if (d === 'fermer') return history.back(); if (d === 'revoir') { e.k = -1; e.mois = ''; $('.dit', e.B).textContent = ''; e.joue = true; e.fin = false; DI.cacher(); return DI.aller(1); } if (d === 'autre') return e.autre(); if (d === 'pause') { e.joue = !e.joue; DI.bouton(); clearTimeout(e.t); if (e.joue) e.t = setTimeout(() => DI.aller(1), 1200); return DI.montrer(); }
    if (d === 'avant' || d === 'apres') { DI.montrer(); return DI.aller(d === 'avant' ? -1 : 1); }
    if (d === 'retirer') {
      const k = e.k, x = e.ids[k], note = (f) => { const non = new Set((DI.lire()[e.cle] || {}).non); f(non); DI.garder(e.cle, { non: [...non], ...(/^\d{4}$/.test(e.cle) ? { ids: e.ids } : {}) }); }; e.ids.splice(k, 1); note((s) => s.add(x)); e.k = k - 1; e.suivante = null; DI.montrer(); DI.aller(1);
      dire('Retirée du diaporama. La photo reste dans SynchroPhotos.', 'Annuler', () => { if (!DI.e || DI.e.cle !== e.cle) return note((s) => s.delete(x)); e.ids.splice(k, 0, x); note((s) => s.delete(x)); e.k = k - 1; e.suivante = null; DI.aller(1); });
    }
  },
  finir(texte) {
    const e = DI.e, B = e.B; clearTimeout(e.t); clearTimeout(e.tC); e.fin = true; e.k = e.ids.length; B.classList.remove('nu', 'debut'); B.classList.add('fini'); const T = $('.dit', B); T.classList.remove('passe');
    T.innerHTML = `<h1>${esc(e.titre)}</h1>${texte ? `<p>${esc(texte)}</p>` : ''}<div class="bloc"><button class="bouton" data-d="revoir">Revoir</button>${e.autre && !texte ? '<button class="bouton clair" data-d="autre">Choisir d\'autres photos</button>' : ''}<button class="bouton clair" data-d="fermer">Fermer</button></div>`;
  },
  arreter() { const e = DI.e; if (!e) return; clearTimeout(e.t); clearTimeout(e.tC); e.tour++; e.verrou?.release().catch(() => {}); DI.e = null; e.B.hidden = true; e.B.textContent = ''; e.B.className = ''; },
};
addEventListener('popstate', () => { if (DI.e && !history.state?.diapo) DI.arreter(); });
document.addEventListener('visibilitychange', () => { const e = DI.e; if (!e) return; if (document.visibilityState !== 'visible') { if (e.joue && !e.fin) { DI.faire('pause'); } } else DI.veiller(); });
document.addEventListener('keydown', (x) => { if (!DI.e) return; const d = { Escape: 'fermer', ArrowLeft: 'avant', ArrowRight: 'apres', ' ': 'pause' }[x.key]; if (d && !(x.key === ' ' && x.target.closest?.('button'))) { x.preventDefault(); DI.faire(d); } });
