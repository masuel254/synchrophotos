// La photo ouverte, en détail : personnes, albums, légende, et Live Photo qui bouge.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const IN = {
  // ---------- Personnes et albums de la photo, ajoutés à la fiche dès qu'ils sont connus ----------
  partir(h) { fermerF(); fermerL(); setTimeout(() => aller(h), 60); },
  albums: (i) => [...E.albums.values()].filter((a) => a.ids.includes(i.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true })),
  async completer(f, i, qui) {
    const al = IN.albums(i), A_ = $('#ifa', f); if (al.length) { A_.innerHTML = `<h2>${al.length > 1 ? 'Dans ces albums' : 'Dans cet album'}</h2><div class="lignes">${al.map((a) => ligne(couv(a) || 'collec', a.nom, pl(albumItems(a).length, 'élément'), '', `data-alb="${a.id}"`)).join('')}</div>`; $$('[data-alb]', A_).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); IN.partir('album-' + b.dataset.alb); }; }); }
    if (!QUI.possible(i)) return; let l; try { l = (await api('GET', 'personnes?photo=' + i.id)).visages; } catch (e) { return; } const h = $('#ifp', f); if (!h || !h.isConnected || !Array.isArray(l) || !l.length) return;
    const n = l.filter((v) => v.nom), vus = new Set(), qs = n.filter((v) => !vus.has(v.id) && vus.add(v.id)), r = l.filter((v) => !v.nom && !v.cache).length; if (!qs.length && !r) return;
    h.innerHTML = `<h2>Sur cette photo</h2><div class="rang">${qs.map((v) => `<button class="tetep" data-per="${v.id}"><span class="im">${PE.tete(v.v)}</span><strong>${esc(v.nom)}</strong></button>`).join('')}${r ? `<button class="tetep" data-nom><span class="im plus">${ic('personne')}</span><strong class="sans">${qs.length ? pl(r, 'autre') : 'Qui est-ce ?'}</strong></button>` : ''}</div>`;
    $$('button', h).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); if (b.dataset.per) IN.partir('personne-' + b.dataset.per); else { fermerF(); qui(); } }; });
  },
  // ---------- Légende : retrouvée dans la recherche ----------
  legende(i, apres) {
    feuille(`<h1>Légende</h1><form><label class="champ">Quelques mots sur cette photo<textarea name="v" maxlength="1000" rows="4" autocapitalize="sentences">${esc(i.ds || '')}</textarea></label><p>Tu pourras la retrouver avec la Recherche.</p><button class="bouton">Enregistrer</button></form>`, (f) => { const x = $('textarea', f); auBout(x); $('form', f).onsubmit = async (e) => {
      e.preventDefault(); const v = x.value.trim(), avant = i.ds || ''; fermerF(); if (v === avant) return; const poser = async (w) => { await action([i.id], 'legende', { ds: w }); apres(); };
      try { await poser(v); dire(v ? 'Légende enregistrée.' : 'Légende enlevée.', 'Annuler', () => poser(avant)); } catch (y) { dire(y.statut === 400 ? 'Les légendes marcheront dès que la Freebox aura installé la dernière version : Sauvegarde, « Mise à jour ».' : y.message); }
    }; });
  },
  // ---------- Live Photo : la courte séquence gardée à côté de la photo ----------
  tige: (n) => String(n).normalize('NFC').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, ''),
  lives: () => memo('lives', () => { const m = new Map(); E.items.forEach((i) => { if (!i.lv || i.x) return; const k = IN.tige(i.n); if (!m.has(k)) m.set(k, []); m.get(k).push(i); }); return m; }),
  // même nom et même moment, à un fuseau horaire près : un même numéro revient au fil des années
  live(i) {
    if (!i || i.k !== 'p' || i.x) return null; const l = (IN.lives().get(IN.tige(i.n)) || []).map((v) => { const e = Math.abs(v.t - i.t), q = e % 900e3; return [e, v, e < 15e3 || (e <= 14 * 3600e3 + 15e3 && Math.min(q, 900e3 - q) < 15e3)]; }).filter((x) => x[2]).sort((a, b) => a[0] - b[0]); return l.length ? l[0][1] : null;
  },
  jouer(page, i, son) {
    const v = IN.live(i); if (!v || !page) return; IN.arreter(); const e = document.createElement('video'), b = $('#lecteur .live'); e.className = 'anim'; e.playsInline = true; e.muted = !son; e.src = orig(v); if (b) b.classList.add('joue');
    if (i.ro) { const q = i.ro % 180; e.style.cssText = `transform:rotate(${i.ro}deg);` + (q ? `width:${page.clientHeight}px;height:${page.clientWidth}px;max-width:none;max-height:none` : ''); }
    e.onplaying = () => e.classList.add('la'); e.onended = IN.arreter; e.onerror = () => { if (IN.v !== e) return; IN.arreter(); dire(navigator.onLine ? 'Cette séquence ne se lit pas sur cet appareil.' : 'Pas de connexion.'); }; IN.v = e; page.append(e); e.play().catch(() => {});
  },
  arreter() { const e = IN.v; IN.v = null; $('#lecteur .live')?.classList.remove('joue'); if (!e) return; e.onerror = null; e.pause(); e.classList.remove('la'); setTimeout(() => { e.removeAttribute('src'); e.load(); e.remove(); }, 200); },
};
