// Montage photo : composé sur l'iPhone, la Freebox ne fait que ranger le résultat.
'use strict';
const montage = (() => {
  const T = 1 / 3, MAX = 6;
  // dispositions : [x, y, largeur, hauteur] en parts de l'image
  const DISPO = {
    2: [[[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]], [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]], [[0, 0, 1, 0.66], [0, 0.66, 1, 0.34]]],
    3: [[[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], [[0, 0, 1, T], [0, T, 1, T], [0, 2 * T, 1, T]]],
    4: [[[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]], [[0, 0, 1, 0.6], [0, 0.6, T, 0.4], [T, 0.6, T, 0.4], [2 * T, 0.6, T, 0.4]], [[0, 0, 0.6, 1], [0.6, 0, 0.4, T], [0.6, T, 0.4, T], [0.6, 2 * T, 0.4, T]]],
    5: [[[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, T, 0.5], [T, 0.5, T, 0.5], [2 * T, 0.5, T, 0.5]], [[0, 0, 1, 0.4], [0, 0.4, 0.5, 0.3], [0.5, 0.4, 0.5, 0.3], [0, 0.7, 0.5, 0.3], [0.5, 0.7, 0.5, 0.3]], [[0, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0, 0.5, T], [0.5, T, 0.5, T], [0.5, 2 * T, 0.5, T]]],
    6: [[0, 1, 2, 3, 4, 5].map((n) => [(n % 2) / 2, Math.floor(n / 2) * T, 0.5, T]), [0, 1, 2, 3, 4, 5].map((n) => [(n % 3) * T, Math.floor(n / 3) / 2, T, 0.5]), [[0, 0, 2 * T, 0.5], [2 * T, 0, T, 0.25], [2 * T, 0.25, T, 0.25], [0, 0.5, T, 0.5], [T, 0.5, T, 0.5], [2 * T, 0.5, T, 0.5]]],
  };
  // photos posées en vrac : [centre x, centre y, largeur, angle]
  const VRAC = { 2: [[0.4, 0.29, 0.66, -4], [0.6, 0.71, 0.66, 4]], 3: [[0.41, 0.26, 0.6, 1], [0.34, 0.79, 0.5, 1], [0.66, 0.57, 0.5, -5]], 4: [[0.29, 0.24, 0.5, -4], [0.71, 0.28, 0.5, 5], [0.3, 0.72, 0.5, 4], [0.71, 0.76, 0.5, -4]], 5: [[0.28, 0.2, 0.44, -5], [0.73, 0.23, 0.44, 4], [0.27, 0.79, 0.44, 5], [0.74, 0.78, 0.44, -4], [0.5, 0.5, 0.46, -2]], 6: [[0.28, 0.19, 0.42, -4], [0.73, 0.2, 0.42, 4], [0.27, 0.5, 0.42, 3], [0.74, 0.51, 0.42, -4], [0.28, 0.81, 0.42, -3], [0.73, 0.82, 0.42, 5]] };
  const STYLES = [['fin', 'Bord fin', '#ffffff'], ['large', 'Grand bord', '#ffffff'], ['plein', 'Sans bord', '#ffffff'], ['rond', 'Coins arrondis', '#cfe0fb'], ['noir', 'Photos en vrac, cadre noir', '#d5dad3'], ['blanc', 'Photos en vrac, cadre blanc', '#b9cbe0']];
  const FONDS = ['#ffffff', '#111318', '#d5dad3', '#b9cbe0', '#cfe0fb', '#f3d9c9', '#f6e6a8', '#c9dfc1', '#e3c6dc', '#a63a3a', '#1f4d3a', '#12386e'], NOMS = ['Blanc', 'Noir', 'Gris vert', 'Bleu gris', 'Bleu clair', 'Pêche', 'Jaune', 'Vert clair', 'Rose', 'Rouge', 'Vert sapin', 'Bleu nuit'];
  const FORMATS = { haut: ['Vertical', 1440, 2560], carre: ['Carré', 2048, 2048], large: ['Horizontal', 2560, 1440] };
  let M = null;

  const chute = (s) => s === 'noir' || s === 'blanc';
  function places(W, H) { // où va chaque photo, dans une image de W × H
    const n = M.n, u = Math.min(W, H);
    const vrac = W > H ? VRAC[n].map((v, k) => [0.02 + (k + 0.5) / n * 0.96, 0.5 + (k % 2 ? 1 : -1) * (n > 3 ? 0.12 : 0.04), [0.6, 0.55, 0.48, 0.42, 0.38][n - 2], v[3]]) : VRAC[n];
    if (chute(M.style)) return vrac.map(([cx, cy, l, a]) => { const w = l * (W > H ? H : W === H ? W * 0.74 : W), b = w * 0.05, pw = w - 2 * b, ph = pw * 1.27, h = ph + b + w * 0.19; return { cx: cx * W, cy: cy * H, a: a * Math.PI / 180, x: -w / 2 + b, y: -h / 2 + b, w: pw, h: ph, cadre: [-w / 2, -h / 2, w, h] }; });
    const m = { fin: 0.022, large: 0.1, plein: 0, rond: 0.035 }[M.style] * u, e = { fin: 0.022, large: 0.05, plein: 0, rond: 0.03 }[M.style] * u, w0 = W - 2 * m + e, h0 = H - 2 * m + e;
    return DISPO[n][M.dispo].map(([x, y, w, h]) => { const pw = w * w0 - e, ph = h * h0 - e; return { cx: m + x * w0 + pw / 2, cy: m + y * h0 + ph / 2, a: 0, x: -pw / 2, y: -ph / 2, w: pw, h: ph, r: M.style === 'rond' ? u * 0.04 : 0 }; });
  }
  const coins = (x, X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
  const echelle = (p, q) => Math.max(q.w / p.img.naturalWidth, q.h / p.img.naturalHeight) * p.z;
  function borner(p, q) { // la photo couvre toujours sa case
    const e = echelle(p, q), mx = Math.max(0, (p.img.naturalWidth * e - q.w) / 2) / q.w, my = Math.max(0, (p.img.naturalHeight * e - q.h) / 2) / q.h; p.x = Math.max(-mx, Math.min(mx, p.x)); p.y = Math.max(-my, Math.min(my, p.y));
  }
  function peindre(c, W, H, apercu) {
    c.width = W; c.height = H; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = M.fond; x.fillRect(0, 0, W, H);
    places(W, H).forEach((q, n) => {
      const p = M.photos[n]; x.save(); x.translate(q.cx, q.cy); x.rotate(q.a);
      if (q.cadre) { x.save(); x.shadowColor = 'rgba(0,0,0,.28)'; x.shadowBlur = W * 0.012; x.shadowOffsetY = W * 0.005; x.fillStyle = M.style === 'noir' ? '#0b0b0c' : '#fdfdfb'; coins(x, ...q.cadre, q.cadre[2] * 0.012); x.fill(); x.restore(); }
      x.save(); if (q.r) coins(x, q.x, q.y, q.w, q.h, q.r); else { x.beginPath(); x.rect(q.x, q.y, q.w, q.h); } x.clip(); x.fillStyle = '#8a8f98'; x.fill();
      if (p.img) { borner(p, q); const e = echelle(p, q), w = p.img.naturalWidth * e, h = p.img.naturalHeight * e; x.drawImage(p.img, -w / 2 + p.x * q.w, q.y + q.h / 2 - h / 2 + p.y * q.h, w, h); } x.restore();
      if (apercu && M.choix === n) { x.strokeStyle = '#4c8df6'; x.lineWidth = W * 0.012; if (q.r) { coins(x, q.x, q.y, q.w, q.h, q.r); x.stroke(); } else x.strokeRect(q.x, q.y, q.w, q.h); } x.restore();
    });
  }
  let prevu = 0; const voir = () => { cancelAnimationFrame(prevu); prevu = requestAnimationFrame(() => { if (M) { const [, W, H] = FORMATS[M.format]; peindre($('#mc-toile'), W / 2, H / 2, true); } }); };
  function charger(i) { const p = { i, z: 1, x: 0, y: 0, img: null }, im = new Image(); if (LOIN) im.crossOrigin = 'anonymous'; p.pret = new Promise((ok, ko) => { im.onload = () => { p.img = im; if (im.naturalHeight > im.naturalWidth) p.y = 0.04; if (M) voir(); ok(); }; im.onerror = () => { if (!im.dataset.o) { im.dataset.o = 1; im.src = orig(i); } else ko(new Error('Une photo est illisible : ' + i.n)); }; }); p.pret.catch((e) => dire(e.message)); im.src = i.m === 1 ? mini(i, 'm') : orig(i); return p; }

  const dessin = (l) => `<svg viewBox="0 0 40 40" aria-hidden="true">${l.map(([x, y, w, h]) => `<rect x="${6 + x * 28 + 1.2}" y="${4 + y * 32 + 1.2}" width="${w * 28 - 2.4}" height="${h * 32 - 2.4}" rx="1"/>`).join('')}</svg>`;
  function commandes() {
    $('#mc-n').textContent = M.n; $('#mc-moins').disabled = M.n <= 2; $('#mc-plus').disabled = M.n >= MAX; const v = chute(M.style), r = $('#mc-choix'), pos = r.scrollLeft;
    r.innerHTML = DISPO[M.n].map((l, n) => `<button data-d="${n}" aria-label="Disposition ${n + 1}" aria-pressed="${!v && n === M.dispo}">${dessin(l)}</button>`).join('') + STYLES.map(([s, t]) => `<button data-s="${s}" class="st ${s}" aria-label="${t}" aria-pressed="${s === M.style}"><i></i><i></i></button>`).join(''); r.scrollLeft = pos;
    $('#mc-fonds').hidden = M.style === 'plein'; $$('#mc-fonds button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === M.fond));
  }
  const maj = () => { M.choix = -1; commandes(); voir(); };

  function ouvrir(items) {
    const l = items.filter((i) => i && i.k === 'p'); if (l.length < 2) return dire(items.length > l.length ? 'Choisis au moins 2 photos. Les vidéos ne vont pas dans un montage.' : 'Choisis au moins 2 photos.'); if (l.length > MAX) return dire('Un montage contient ' + MAX + ' photos au plus.');
    if (items.length > l.length) dire('Les vidéos ont été laissées de côté.');
    M = { n: l.length, dispo: 0, style: 'fin', fond: '#ffffff', format: 'haut', choix: -1, photos: [] }; M.photos = l.map(charger); finSel();
    const B = $('#montage'); B.hidden = false; B.innerHTML = `<header><span></span><button class="rond" id="mc-opt" aria-label="Format">${ic('points')}</button></header><div class="scene"><canvas id="mc-toile" role="img" aria-label="Aperçu du montage"></canvas></div><div class="compte"><button id="mc-moins" aria-label="Une photo de moins">−</button><strong id="mc-n" aria-live="polite"></strong><button id="mc-plus" aria-label="Une photo de plus">+</button></div><div id="mc-choix" class="defile"></div><div id="mc-fonds" class="defile">${FONDS.map((f, n) => `<button data-f="${f}" aria-label="Fond ${NOMS[n]}" style="background:${f}"></button>`).join('')}</div><footer><button class="pil" id="mc-non">Annuler</button><span></span><button class="pil" id="mc-part" aria-label="Partager">${ic('partage')}</button><button class="pil fort" id="mc-ok">Enregistrer</button></footer>`;
    history.pushState({ p: R.prof, montage: 1 }, ''); commandes(); voir(); gestes($('#mc-toile'));
    $('#mc-choix').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.d) { M.dispo = +b.dataset.d; if (chute(M.style)) { M.style = 'fin'; M.fond = '#ffffff'; } } else { M.style = b.dataset.s; M.fond = STYLES.find((s) => s[0] === M.style)[2]; } maj(); };
    $('#mc-fonds').onclick = (e) => { const f = e.target.closest('button')?.dataset.f; if (f) { M.fond = f; maj(); } };
    $('#mc-moins').onclick = () => { if (M.n > 2) { M.n--; M.dispo = 0; maj(); } }; // la photo reste en réserve pour « + »
    $('#mc-plus').onclick = () => { if (M.n >= MAX) return; if (M.photos[M.n]) { M.n++; M.dispo = 0; maj(); } else ajouter(); };
    $('#mc-non').onclick = () => history.back(); $('#mc-ok').onclick = enregistrer; $('#mc-part').onclick = async () => { try { envoyerA([await fichier()]); } catch (e) { dire(e.message); } };
    $('#mc-opt').onclick = () => feuille(`<h1>Format</h1><div class="lignes">${Object.entries(FORMATS).map(([k, f]) => ligne(M.format === k ? 'ok' : 'rond', f[0], '', '', `data-k="${k}"`)).join('')}</div>`, (f) => { f.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; f.onclick = null; M.format = k; fermerF(); maj(); }; });
  }
  function ajouter() { // les photos les plus proches dans le temps d'abord
    const t = M.photos[0].i.t, deja = new Set(M.photos.map((p) => p.i.id)), l = E.tri.filter((i) => i.k === 'p' && !deja.has(i.id)).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t)).slice(0, 120);
    feuille(`<h1>Ajouter une photo</h1><div class="plus">${l.map((i) => `<button data-i="${i.id}" aria-label="Photo du ${esc(fCourt(i.t))}">${imgde(i)}</button>`).join('')}</div>`, (f) => { f.onclick = (e) => { const i = E.items.get(e.target.closest('[data-i]')?.dataset.i); if (!i) return; f.onclick = null; fermerF(); M.photos.push(charger(i)); M.n++; M.dispo = 0; maj(); }; });
  }
  function gestes(c) { // glisser : recadrer ; pincer : agrandir ; toucher deux photos : les échanger
    const D = new Map(); let g = null; const pt = (e) => { const r = c.getBoundingClientRect(), W = FORMATS[M.format][1] / 2, H = FORMATS[M.format][2] / 2, k = W / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, W, H]; };
    const sous = ([X, Y, W, H]) => { const l = places(W, H); for (let n = l.length - 1; n >= 0; n--) { const q = l[n], dx = X - q.cx, dy = Y - q.cy, a = dx * Math.cos(q.a) + dy * Math.sin(q.a), b = dy * Math.cos(q.a) - dx * Math.sin(q.a); if (a >= q.x && a <= q.x + q.w && b >= q.y && b <= q.y + q.h) return { n, q }; } return null; };
    const ecart = () => { const [a, b] = [...D.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); const p = pt(e); D.set(e.pointerId, p); if (D.size === 1) { const s = sous(p); g = s && { ...s, x0: p[0], y0: p[1], ph: M.photos[s.n], X: M.photos[s.n].x, Y: M.photos[s.n].y, loin: 0 }; } else if (g && D.size === 2) { g.pince = ecart(); g.z = g.ph.z; g.loin = 99; } };
    c.onpointermove = (e) => { if (!D.has(e.pointerId)) return; const p = pt(e); D.set(e.pointerId, p); if (!g) return; if (g.pince) { if (D.size < 2) return; g.ph.z = Math.max(1, Math.min(4, g.z * ecart() / g.pince)); return voir(); } const dx = p[0] - g.x0, dy = p[1] - g.y0; g.loin = Math.max(g.loin, Math.hypot(dx, dy)); if (g.loin < 14) return; g.ph.x = g.X + dx / g.q.w; g.ph.y = g.Y + dy / g.q.h; voir(); };
    c.onpointerup = c.onpointercancel = (e) => { D.delete(e.pointerId); if (D.size) return; const q = g; g = null; if (!q || e.type !== 'pointerup' || q.loin >= 14) return; if (M.choix < 0) { M.choix = q.n; dire('Touche une autre photo pour les échanger.', null, null, 2500); } else { const a = M.choix, b = q.n; M.choix = -1; if (a !== b) { [M.photos[a], M.photos[b]] = [M.photos[b], M.photos[a]]; [a, b].forEach((n) => { M.photos[n].x = M.photos[n].y = 0; M.photos[n].z = 1; }); } } voir(); };
  }
  async function fichier() {
    await Promise.all(M.photos.slice(0, M.n).map((p) => p.pret)); const c = document.createElement('canvas'), [, W, H] = FORMATS[M.format]; peindre(c, W, H); const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92)); c.width = c.height = 0; if (!b) throw new Error('Le montage n\'a pas pu être créé.');
    return new File([b], 'Montage ' + new Date(maintenant()).toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.') + '.jpg', { type: 'image/jpeg' });
  }
  async function enregistrer() {
    const b = $('#mc-ok'), ici = M; if (b.disabled) return; b.disabled = true; b.textContent = 'Envoi…';
    try {
      const r = await unFichier(await fichier(), {}), id = r.id, l = ici.photos.slice(0, ici.n).map((p) => p.i), v = l.every((i) => i.v && i.v === l[0].v) && l[0]; await api('POST', 'photos', { ids: [id], action: 'date', t: maintenant() });
      if (v && v.la !== undefined) await api('POST', 'photos', { ids: [id], action: 'lieu', la: v.la, lo: v.lo }); await sync(); if (M === ici) history.back(); dire('Montage enregistré', 'Voir', () => lecteur([E.items.get(id)], id));
    } catch (e) { dire(e.message); if (M === ici) { b.disabled = false; b.textContent = 'Enregistrer'; } }
  }
  function fermer() { if (!M) return; M = null; const B = $('#montage'); B.hidden = true; B.textContent = ''; if (R.sale) rafraichir(); }
  addEventListener('popstate', () => { if (M && !history.state?.montage) { if (!$('#feuille').hidden) fermerF(); fermer(); } });
  return { ouvrir, fermer, ouvert: () => !!M };
})();
