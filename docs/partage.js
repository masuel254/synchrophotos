// Page vue par les personnes qui reçoivent le lien d'un album. La clé est après le « # » : elle ne part jamais dans l'adresse de la page.
'use strict';
(() => {
  const $ = (s) => document.querySelector(s), cle = (/^#([A-Za-z0-9_-]{43})$/.exec(location.hash) || [])[1], B = 'partage/' + cle + '/'; let l = [], n = -1;
  const image = (i, t) => B + 'm/' + i.id + '/' + t + (i.g ? '?g=' + encodeURIComponent(i.g) : ''), dire = (t, s) => { $('#titre').textContent = t; $('#sous').textContent = s; };
  const duree = (d) => { d = Math.round(d); return Math.floor(d / 60) + ':' + String(d % 60).padStart(2, '0'); };
  // seules la photo affichée et ses voisines sont chargées
  const remplir = () => { [...$('#bande').children].forEach((p, k) => {
    const pres = Math.abs(k - n) < 2, i = l[k]; if (k !== n) { const v = p.querySelector('video'); if (v) { v.pause(); p.textContent = ''; } } if (!pres) { p.textContent = ''; return; } if (p.firstChild) return;
    const m = new Image(); m.src = image(i, 'm'); m.alt = i.v ? 'Vidéo ' + (k + 1) : 'Photo ' + (k + 1); p.append(m); if (i.v) { const b = document.createElement('button'); b.className = 'lire'; b.textContent = 'Lire la vidéo'; b.onclick = () => lire(p, b, i); p.append(b); }
  }); $('#garder').hidden = !l[n] || !!l[n].v; };
  async function lire(p, b, i) { // la première lecture demande un peu de préparation
    b.disabled = true; b.textContent = 'Préparation…'; const u = B + 'v/' + i.id;
    try { for (;;) { const r = await fetch(u, { method: 'HEAD' }); if (r.status === 200) break; if (r.status !== 202) throw 0; await new Promise((x) => setTimeout(x, 1500)); if (!b.isConnected) return; } } catch (e) { b.disabled = false; b.textContent = 'Lecture impossible, réessayer'; return; }
    const v = document.createElement('video'); v.controls = true; v.playsInline = true; v.src = u; v.poster = image(i, 'm'); p.textContent = ''; p.append(v); v.play().catch(() => {});
  }
  const fermer = () => { $('#grand').hidden = true; $('#bande').textContent = ''; document.body.style.overflow = ''; const b = $('#mur').children[n]; n = -1; if (b) b.focus({ preventScroll: true }); };
  const ouvrir = (k) => { n = k; $('#grand').hidden = false; document.body.style.overflow = 'hidden'; $('#bande').replaceChildren(...l.map(() => { const p = document.createElement('div'); p.className = 'page'; return p; })); remplir(); const b = $('#bande'); b.scrollLeft = k * b.clientWidth; history.pushState(1, ''); $('#fermer').focus({ preventScroll: true }); };
  $('#bande').onscroll = () => { const b = $('#bande'), k = Math.round(b.scrollLeft / b.clientWidth); if (k !== n && l[k] && !$('#grand').hidden) { n = k; remplir(); } };
  onresize = () => { if (n >= 0) { const b = $('#bande'); b.scrollLeft = n * b.clientWidth; } }; onpopstate = () => { if (!$('#grand').hidden) fermer(); }; $('#fermer').onclick = () => history.back();
  onkeydown = (e) => { if ($('#grand').hidden) return; if (e.key === 'Escape') history.back(); const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && l[n + d]) { const b = $('#bande'); b.scrollLeft = (n + d) * b.clientWidth; } };
  $('#garder').onclick = async () => {
    const i = l[n], nom = 'photo-' + (n + 1) + '.jpg'; try { const f = new File([await (await fetch(image(i, 'm'))).blob()], nom, { type: 'image/jpeg' }); if (navigator.canShare && navigator.canShare({ files: [f] })) return await navigator.share({ files: [f] }); const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = nom; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1e4); } catch (e) { /* partage refermé */ }
  };
  async function charger() {
    if (!cle) return dire('Lien incomplet', 'Demande à la personne de te renvoyer le lien en entier.'); let r;
    try { r = await fetch(B + 'liste'); } catch (e) { return dire('Pas de réponse', 'Vérifie ta connexion, puis recharge la page.'); }
    if (r.status === 404) return dire('Ce lien n\'est plus valable', 'Le partage est terminé, ou il a été arrêté.'); if (!r.ok) return dire('Pas de réponse', 'Réessaie dans quelques minutes.');
    const o = await r.json(), d = new Date(o.fin); l = o.items; document.title = o.nom; dire(o.nom, l.length + (l.length > 1 ? ' éléments' : ' élément') + ', visibles jusqu\'au ' + d.getDate() + (d.getDate() === 1 ? 'er' : '') + ' ' + d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
    $('#mur').replaceChildren(...l.map((i, k) => { const b = document.createElement('button'), m = new Image(); m.loading = 'lazy'; m.src = image(i, 's'); m.alt = ''; b.setAttribute('aria-label', (i.v ? 'Vidéo ' : 'Photo ') + (k + 1)); b.append(m); if (i.v) { const s = document.createElement('span'); s.className = 'duree'; s.textContent = '▶ ' + (i.d ? duree(i.d) : ''); b.append(s); } b.onclick = () => ouvrir(k); return b; }));
  }
  charger();
})();
