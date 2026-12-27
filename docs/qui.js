// Les personnes sur une photo ouverte : chaque visage est entouré, avec son prénom. On touche un visage pour le nommer ou corriger une erreur,
// et n'importe quel autre endroit de la photo pour montrer un visage que la Freebox n'a pas trouvé. Utilise les outils d'app.js, chargé juste après.
'use strict';
const QUI = {
  o: null, // la photo en cours : i, B (l'écran), fin, r (réponse de la Freebox), p (cercle que l'on place)
  possible: (i) => i.k === 'p' && i.m === 1 && !i.x,
  // un cadre trouvé dans l'image d'origine, montré dans l'image pivotée, et l'inverse (x, y, largeur, hauteur, de 0 à 1)
  montrer: ([x, y, w, h], ro) => (ro === 90 ? [1 - y - h, x, h, w] : ro === 180 ? [1 - x - w, 1 - y - h, w, h] : ro === 270 ? [y, 1 - x - w, h, w] : [x, y, w, h]),
  remettre: ([x, y, w, h], ro) => (ro === 90 ? [y, 1 - x - w, h, w] : ro === 180 ? [1 - x - w, 1 - y - h, w, h] : ro === 270 ? [1 - y - h, x, h, w] : [x, y, w, h]),
  // le même cadre dans la photo telle qu'on la voit, recadrée puis pivotée, et l'inverse. « dans » : son milieu est resté sur la photo recadrée
  coupe: (i) => (i.re ? i.re.slice(0, 4).map((v) => v / 1e4) : [0, 0, 1, 1]),
  vu([x, y, w, h], i) { const [a, b, c, d] = QUI.coupe(i); return QUI.montrer([(x - a) / c, (y - b) / d, w / c, h / d], i.ro); },
  devu(v, i) { const [x, y, w, h] = QUI.remettre(v, i.ro), [a, b, c, d] = QUI.coupe(i); return [a + x * c, b + y * d, w * c, h * d]; },
  dans([x, y, w, h], i) { const [a, b, c, d] = QUI.coupe(i), X = x + w / 2, Y = y + h / 2; return X >= a && X <= a + c && Y >= b && Y <= b + d; },
  // sur une photo ouverte depuis la page d'une personne : un rond autour de son visage, qui suit la photo
  async entourer(i, page, siens) {
    const e = page && $('.vraie', page); if (!e) return; let l; try { l = (await api('GET', 'personnes?photo=' + i.id)).visages; } catch (x) { return; } if (!Array.isArray(l) || !page.isConnected) return;
    const d = document.createElement('div'); d.className = 'repere'; page.append(d);
    const poser = () => { if (!e.naturalWidth || !page.isConnected) return; const W = page.clientWidth, H = page.clientHeight, s = Math.min(W / e.naturalWidth, H / e.naturalHeight), w = e.naturalWidth * s, h = e.naturalHeight * s; d.innerHTML = l.filter((f) => siens.has(f.v) && QUI.dans(f.b, i)).map((f) => { const [x, y, a, b] = QUI.vu(f.b, i), t = Math.max(a * w, b * h) * 1.3; return `<i class="cadre" style="left:${(W - w) / 2 + (x + a / 2) * w - t / 2}px;top:${(H - h) / 2 + (y + b / 2) * h - t / 2}px;width:${t}px;height:${t}px"></i>`; }).join(''); };
    poser(); e.addEventListener('load', poser);
  },
  image: () => $$('.page', QUI.o.B).filter((p) => p.style.left === '0%').map((p) => $('.vraie', p))[0],
  // la place de l'image dans l'écran, sans ses marges
  cadre() { const e = QUI.image(), b = QUI.o.B.getBoundingClientRect(), r = e && e.getBoundingClientRect(); if (!r || !e.naturalWidth) return null; const s = Math.min(r.width / e.naturalWidth, r.height / e.naturalHeight), w = e.naturalWidth * s, h = e.naturalHeight * s; return { x: r.left - b.left + (r.width - w) / 2, y: r.top - b.top + (r.height - h) / 2, w, h, src: e.src }; },
  fermer() { if (!QUI.o) return; const { B } = QUI.o; QUI.o = null; B.classList.remove('qui'); $('.b', B).onclick = null; $('.couche', B)?.remove(); },
  async ouvrir(i, B, fin) {
    const o = QUI.o = { i, B, fin, r: null, p: null }; B.classList.remove('nu'); B.classList.add('qui'); const c = document.createElement('div'); c.className = 'couche'; $('.piste', B).after(c); QUI.gestes(c);
    const e = QUI.image(); if (e && !e.naturalWidth) e.addEventListener('load', () => QUI.o === o && QUI.dessiner(), { once: true }); QUI.dessiner(); if (!PE.lire()) PE.charger().catch(() => {}); await QUI.relire(o);
  },
  async relire(o = QUI.o) {
    try { const r = await api('GET', 'personnes?photo=' + o.i.id); if (!Array.isArray(r.visages)) throw new Error('Il faut d\'abord que la Freebox installe la dernière version : Sauvegarde, « Mise à jour ».'); if (QUI.o !== o) return; o.r = r; QUI.dessiner(); } catch (x) { if (QUI.o === o) { dire(x.message); if (!o.r) o.fin(); } }
  },
  dessiner() {
    const o = QUI.o; if (!o) return; const c = $('.couche', o.B), k = QUI.cadre(), l = o.r ? o.r.visages.filter((f) => QUI.dans(f.b, o.i)) : [], b = $('.b', o.B);
    if (k) { Object.assign(c.style, { left: k.x + 'px', top: k.y + 'px', width: k.w + 'px', height: k.h + 'px' }); }
    // un rond autour de chaque visage
    const rond = (v) => { const [x, y, w, h] = QUI.vu(v, o.i), d = Math.max(w * k.w, h * k.h) * 1.2; return `left:${(x + w / 2) * k.w - d / 2}px;top:${(y + h / 2) * k.h - d / 2}px;width:${d}px;height:${d}px`; };
    c.innerHTML = !k ? '' : o.p ? `<i class="cadre pose" style="left:${o.p.x - o.p.d / 2}px;top:${o.p.y - o.p.d / 2}px;width:${o.p.d}px;height:${o.p.d}px"></i>` : l.map((f, n) => `<button class="cadre${f.nom ? '' : ' sans'}" data-f="${n}" style="${rond(f.b)}" aria-label="${esc(f.nom || 'Visage sans prénom')}">${f.nom ? `<span>${esc(f.nom)}</span>` : ''}</button>`).join('');
    if (o.p && k) {
      const s = 92 / o.p.d; b.innerHTML = `<div class="bq"><p>Fais glisser le cercle sur le visage.</p><div class="reglage"><button class="rond" data-q="moins" aria-label="Cercle plus petit">−</button><div class="loupe" style="background-image:url('${k.src}');background-size:${k.w * s}px ${k.h * s}px;background-position:${46 - o.p.x * s}px ${46 - o.p.y * s}px"></div><button class="rond" data-q="plus" aria-label="Cercle plus grand">+</button></div><div class="deuxb"><button class="bouton clair" data-q="annuler">Annuler</button><button class="bouton" data-q="ok">Qui est-ce ?</button></div></div>`;
    } else {
      b.innerHTML = `<div class="bq"><p>${!o.r ? 'Un instant…' : l.length ? 'Touche un visage pour dire qui c\'est, ou un visage oublié sur la photo.' : (o.r.regardee ? 'La Freebox n\'a trouvé aucun visage ici.' : 'La Freebox n\'a pas encore cherché les visages de cette photo.') + ' Touche un visage sur la photo pour l\'ajouter.'}</p>${o.r ? `<div class="rang">${l.map((f, n) => `<button class="tetep" data-f="${n}"><span class="im">${PE.tete(f.v)}</span><strong${f.nom ? '' : ' class="sans"'}>${esc(f.nom || (f.cache ? 'Inconnu' : 'Qui est-ce ?'))}</strong></button>`).join('')}<button class="tetep" data-q="ajouter"><span class="im plus">${ic('plus')}</span><strong>Ajouter</strong></button></div>` : ''}<button class="bouton clair" data-q="fini">Terminé</button></div>`;
    }
    b.onclick = (e) => { const t = e.target.closest('[data-q],[data-f]'); if (!t) return; e.stopPropagation(); if (t.dataset.f) return QUI.fiche(l[+t.dataset.f]); const q = t.dataset.q; if (q === 'fini') return o.fin(); if (!k) return; if (q === 'ajouter') return QUI.placer(k.w / 2, k.h / 2); if (q === 'annuler') { o.p = null; return QUI.dessiner(); } if (q === 'ok') { const v = QUI.vise(); return QUI.choisir({ titre: 'Qui est-ce ?', faire: (nom, x) => QUI.ajouter(nom, x, v) }); } o.p.d *= q === 'plus' ? 1.2 : 1 / 1.2; QUI.placer(o.p.x, o.p.y); };
  },
  // le cercle suit la photo quand sa taille à l'écran change
  recaler() { const o = QUI.o, k = o && QUI.cadre(); if (!k) return; if (o.p && o.p.w !== k.w) { const s = k.w / o.p.w; Object.assign(o.p, { x: o.p.x * s, y: o.p.y * s, d: o.p.d * s }); return QUI.placer(o.p.x, o.p.y); } QUI.dessiner(); },
  // le cercle reste entier dans la photo
  placer(x, y) {
    const o = QUI.o, k = QUI.cadre(); if (!k) return; const l = o.r ? o.r.visages : [], moy = l.length ? l.reduce((s, f) => { const [, , w, h] = QUI.vu(f.b, o.i); return s + Math.max(w * k.w, h * k.h); }, 0) / l.length : 0, d = Math.max(16, Math.min(k.w, k.h, o.p ? o.p.d : Math.max(34, moy || Math.min(k.w, k.h) * 0.22))); // un nouveau cercle prend la taille des autres visages
    o.p = { d, w: k.w, x: Math.max(d / 2, Math.min(k.w - d / 2, x)), y: Math.max(d / 2, Math.min(k.h - d / 2, y)) }; QUI.dessiner();
  },
  gestes(c) {
    let g = null; const ou = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.onpointerdown = (e) => { if (e.target.closest('[data-f]') || !QUI.o || !QUI.o.r) return; const [x, y] = ou(e), p = QUI.o.p; try { c.setPointerCapture(e.pointerId); } catch (z) { /* doigt déjà levé */ } g = { id: e.pointerId, x, y }; if (p) { const dans = Math.hypot(p.x - x, p.y - y) < Math.max(40, p.d); g.dx = dans ? p.x - x : 0; g.dy = dans ? p.y - y : 0; if (!dans) QUI.placer(x, y); } };
    c.onpointermove = (e) => { if (g && g.id === e.pointerId && QUI.o && QUI.o.p && g.dx !== undefined) { const [x, y] = ou(e); QUI.placer(x + g.dx, y + g.dy); } };
    c.onpointerup = (e) => { const q = g; g = null; if (!q || !QUI.o || QUI.o.p) return; const [x, y] = ou(e); if (Math.hypot(x - q.x, y - q.y) < 12) QUI.placer(x, y); }; c.onpointercancel = () => { g = null; };
    c.onclick = (e) => { e.stopPropagation(); const t = e.target.closest('[data-f]'); if (t && QUI.o) QUI.fiche(QUI.o.r.visages[+t.dataset.f]); };
  },
  // les prénoms déjà donnés, à toucher, ou un nouveau
  choisir({ titre: t, sauf = '', faire, suite = '', agir }) {
    const l = (PE.lire()?.groupes || []).filter((g) => g.nom && !g.cache && g.nom !== sauf).sort(PE.alpha), o = QUI.o;
    feuille(`<h1>${esc(t)}</h1><form><label class="champ">Prénom<input name="v" maxlength="60" autocomplete="off" autocapitalize="words"></label><button class="bouton">Enregistrer</button></form>${l.length ? `<div class="tuiles" style="padding:16px 0 4px">${l.map((g) => `<button data-n="${esc(g.nom)}"><span class="im">${PE.tete(g.tete)}</span><strong>${esc(g.nom)}</strong></button>`).join('')}</div>` : ''}${suite}`, (f) => {
      let pris = false; const va = async (nom) => { if (!nom || pris) return; pris = true; fermerF(); try { await faire(nom, o); } catch (x) { dire(x.message); if (QUI.o === o) QUI.relire(o); } }, i = $('input', f);
      // en tapant, seuls les prénoms qui conviennent restent
      i.oninput = () => { const q = norm(i.value).trim(); $$('[data-n]', f).forEach((b) => { b.hidden = !!q && !norm(b.dataset.n).includes(q); }); }; $('form', f).onsubmit = (e) => { e.preventDefault(); va(i.value.replace(/\s+/g, ' ').trim()); }; $$('[data-n]', f).forEach((b) => { b.onclick = () => va(b.dataset.n); }); if (agir) agir(f); R.apresF = () => setTimeout(() => QUI.o === o && $('#feuille').hidden && QUI.recaler(), 350);
    });
  },
  change: false, // un prénom a changé depuis une photo : la page d'une personne, dessous, est à relire
  async envoyer(q) { const r = await api('POST', 'personnes', q); QUI.change = true; PE.charger().catch(() => {}); if (!r.groupe && q.action !== 'retirer') throw new Error('Ce visage vient d\'être rangé autrement. Regarde de nouveau, puis réessaie.'); return r; },
  // l'endroit entouré, noté avant d'ouvrir la feuille : le clavier peut ensuite changer la taille de l'écran
  vise() { const k = QUI.cadre(), { p, i } = QUI.o, d = p.d / 1.2; return QUI.devu([(p.x - d / 2) / k.w, (p.y - d / 2) / k.h, d / k.w, d / k.h].map((v) => Math.max(0, Math.min(1, v))), i); },
  async ajouter(nom, o, b) {
    const r = await QUI.envoyer({ action: 'ajouter', photo: o.i.id, b, nom }); o.p = null; if (QUI.o === o) await QUI.relire(o);
    dire(r.groupe.nom + ' est maintenant sur cette photo.', r.neuf ? 'Annuler' : '', async () => { await QUI.envoyer({ action: 'retirer', id: r.groupe.id, etait: r.groupe.nom, visages: [r.visage] }); if (QUI.o === o) QUI.relire(o); }, 8000);
  },
  fiche(f) {
    const o = QUI.o; if (!o || !f) return; const relire = () => { if (QUI.o === o) return QUI.relire(o); };
    if (!f.nom) { // tout le groupe reçoit le prénom, comme sur la page Personnes
      return QUI.choisir({ titre: 'Qui est-ce ?', faire: async (nom) => {
        const g = (await api('GET', 'personnes/' + f.id + '?v=' + f.v)).groupe, vus = g.visages.map((v) => v.v).slice(0, 5000), n = (await QUI.envoyer({ action: 'nom', id: g.id, etait: '', vus: g.nom ? [f.v] : vus, nom })).groupe; await relire();
        dire('C\'est enregistré : ' + n.nom + (vus.length > 1 && !g.nom ? ', sur ' + pl(new Set(vus.map((v) => v.slice(0, 20))).size, 'photo') : '') + '.', g.nom ? '' : 'Annuler', async () => { await QUI.envoyer(n.id === g.id ? { action: 'nom', id: g.id, nom: '' } : { action: 'detacher', id: n.id, visages: vus }); relire(); }, 8000);
      }, suite: f.cache ? '' : '<div class="bloc" style="padding:12px 0 0"><button class="bouton clair" data-inc>Je ne connais pas</button></div>', agir: (h) => { const b = $('[data-inc]', h); if (b) b.onclick = async () => { fermerF(); try { await QUI.envoyer({ action: 'cacher', id: f.id, etait: '', vus: [f.v], cache: true }); await relire(); dire('C\'est noté : tu ne connais pas cette personne.', 'Annuler', async () => { await QUI.envoyer({ action: 'cacher', id: f.id, cache: false }); relire(); }, 8000); } catch (x) { dire(x.message); relire(); } }; } });
    }
    const corriger = () => QUI.choisir({ titre: 'Ce n\'est pas ' + f.nom + ' ?', sauf: f.nom, faire: async (nom) => { const n = (await QUI.envoyer({ action: 'placer', visage: f.v, nom })).groupe; await relire(); dire('Corrigé : ' + n.nom + '.', 'Annuler', async () => { await QUI.envoyer({ action: 'placer', visage: f.v, nom: f.nom }); relire(); }, 8000); } });
    feuille(`<h1>${esc(f.nom)}</h1><div class="lignes">${ligne('crayon', 'C\'est quelqu\'un d\'autre', 'Choisir le bon prénom pour ce visage', '', 'data-k="c"')}${ligne('croix', f.main ? 'Enlever ce visage' : 'Retirer ce prénom', f.main ? 'Il avait été ajouté à la main' : 'Pour ce visage seulement', '', 'data-k="r"')}${ligne('image', 'Voir ses photos', pl(f.n, 'photo'), '', 'data-k="v"')}</div>`, (h) => { h.onclick = async (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; h.onclick = null; if (k === 'c') return corriger(); fermerF(); if (k === 'v') { fermerL(); return setTimeout(() => aller('personne-' + f.id), 60); }
      try { await QUI.envoyer({ action: 'retirer', id: f.id, etait: f.nom, vus: [f.v], visages: [f.v] }); await relire(); dire(f.main ? 'Visage enlevé.' : 'Prénom retiré de ce visage.', 'Annuler', async () => { await QUI.envoyer(f.main ? { action: 'ajouter', photo: o.i.id, b: f.b, nom: f.nom } : { action: 'placer', visage: f.v, nom: f.nom }); relire(); }, 8000); } catch (x) { dire(x.message); relire(); }
    }; });
  },
};
// La fenêtre change de taille : iPhone tourné, ou clavier qui s'ouvre. Le cercle garde sa place sur la photo, et rien ne bouge pendant que l'on écrit un prénom.
addEventListener('resize', () => { if (QUI.o && $('#feuille').hidden) QUI.recaler(); });
