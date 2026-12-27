// Retoucher une photo : recadrer, éclaircir, contraste. Le fichier d'origine ne change jamais : seuls les réglages sont gardés, et l'on peut toujours revenir en arrière.
// Réglages « re » : [x, y, largeur, hauteur] en dix-millièmes de la photo d'origine non pivotée, puis lumière et contraste de -100 à 100. Utilise les outils d'app.js, chargé juste après.
'use strict';
const RE = {
  o: null, possible: (i) => i.k === 'p' && i.m === 1 && !i.x && !/\.gif$/i.test(i.n),
  // même calcul que la Freebox (minis.js) : ce que l'on voit ici est ce qui est enregistré
  table(l, c) { const g = Math.pow(2, -l / 100), k = 1 + c / 100 * 0.7, t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) t[v] = ((Math.pow(v / 255, g) - 0.5) * k + 0.5) * 255; return t; },
  async ouvrir(i, fin) {
    const e = document.createElement('div'), o = RE.o = { i, fin, e, r: [0, 0, 1, 1], l: i.re ? i.re[4] : 0, c: i.re ? i.re[5] : 0, f: 0 }; e.id = 'retouche'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', 'Retoucher');
    const reglette = (n, t, v) => `<label><span>${t}</span><input type="range" name="${n}" min="-100" max="100" step="1" value="${v}"><output>${v}</output></label>`;
    e.innerHTML = `<header><button class="rond" data-r="annuler" aria-label="Annuler">${ic('croix')}</button><h1>Régler la photo</h1><button class="bouton" data-r="ok" disabled>Enregistrer</button></header><div class="scene"><p>Chargement…</p></div><footer><div class="formes">${[['0', 'Libre'], ['1', 'Carré'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9']].map(([k, t]) => `<button data-f="${k}" aria-pressed="${k === '0'}">${t}</button>`).join('')}</div>${reglette('l', 'Lumière', o.l)}${reglette('c', 'Contraste', o.c)}<button class="origine" data-r="origine">Revenir à l'original</button></footer>`;
    document.body.append(e); history.pushState(Object.assign({}, history.state, { retouche: 1 }), ''); e.onclick = RE.appui; e.oninput = (x) => { o[x.target.name] = +x.target.value; x.target.nextElementSibling.value = x.target.value; RE.teinter(); };
    try {
      const u = URL.createObjectURL(await recevoir(media('m/' + i.id + '/m'), true, (o.stop = new AbortController()).signal)), m = new Image(); m.src = u; await m.decode(); URL.revokeObjectURL(u); if (RE.o !== o) return;
      const ro = i.ro || 0, q = ro % 180, k = Math.min(1, 1200 / Math.max(m.naturalWidth, m.naturalHeight)), w = Math.round(m.naturalWidth * k), h = Math.round(m.naturalHeight * k), t = document.createElement('canvas'), x = t.getContext('2d', { willReadFrequently: true }); t.width = q ? h : w; t.height = q ? w : h;
      x.translate(t.width / 2, t.height / 2); x.rotate(ro * Math.PI / 180); x.drawImage(m, -w / 2, -h / 2, w, h); Object.assign(o, { t, x, brut: x.getImageData(0, 0, t.width, t.height) });
      if (i.re) o.r = QUI.montrer(i.re.slice(0, 4).map((v) => v / 1e4), ro); $('.scene', e).innerHTML = '<div class="toile"><i class="cadre"><b></b><b></b><b></b><b></b></i></div>'; $('.toile', e).prepend(t); $('[data-r=ok]', e).disabled = false; RE.gestes(); RE.placer(); RE.teinter();
    } catch (x) { if (RE.o === o) { RE.fermer(); dire(x.message || 'Photo illisible.'); } }
  },
  placer() { const { e, r, t } = RE.o; if (!t) return; const s = $('.scene', e), k = Math.min((s.clientWidth - 40) / t.width, (s.clientHeight - 24) / t.height), b = $('.toile', e); b.style.width = t.width * k + 'px'; b.style.height = t.height * k + 'px'; RE.cadrer(r); },
  cadrer(r) { RE.o.r = r; const c = $('.cadre', RE.o.e); c.style.left = r[0] * 100 + '%'; c.style.top = r[1] * 100 + '%'; c.style.width = r[2] * 100 + '%'; c.style.height = r[3] * 100 + '%'; RE.bouton(); },
  bouton() { $('.origine', RE.o.e).hidden = !RE.o.i.re && !RE.valeur(); },
  teinter() { const o = RE.o; if (!o || !o.t || o.att) return; o.att = requestAnimationFrame(() => { o.att = 0; const t = RE.table(o.l, o.c), a = o.brut.data, d = new ImageData(o.t.width, o.t.height), b = d.data; for (let n = 0; n < a.length; n += 4) { b[n] = t[a[n]]; b[n + 1] = t[a[n + 1]]; b[n + 2] = t[a[n + 2]]; b[n + 3] = 255; } o.x.putImageData(d, 0, 0); if (RE.o === o) RE.bouton(); }); },
  // le plus grand cadre de cette forme, au même endroit
  forme(f) {
    const o = RE.o; if (!o.t) return; o.f = f; $$('[data-f]', o.e).forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === f)); if (f === '0') { o.p = 0; return; } const [a, b] = f.split(':').map(Number); o.p = a / (b || 1) * o.t.height / o.t.width; // largeur / hauteur, en parts de la photo
    let [x, y, w, h] = o.r; const cx = x + w / 2, cy = y + h / 2; if (w / h > o.p) w = h * o.p; else h = w / o.p; RE.cadrer([Math.max(0, Math.min(1 - w, cx - w / 2)), Math.max(0, Math.min(1 - h, cy - h / 2)), w, h]);
  },
  // glisser un bord ou un coin change la taille ; glisser au milieu déplace le cadre
  tirer([x, y, w, h], c, dx, dy, p) {
    const MIN = 0.08, lim = (v, a, b) => Math.max(a, Math.min(b, v)); if (!c) return [lim(x + dx, 0, 1 - w), lim(y + dy, 0, 1 - h), w, h]; let x1 = x + w, y1 = y + h, x0 = x, y0 = y;
    if (/g/.test(c)) x0 = lim(x + dx, 0, x1 - MIN); if (/d/.test(c)) x1 = lim(x1 + dx, x0 + MIN, 1); if (/h/.test(c)) y0 = lim(y + dy, 0, y1 - MIN); if (/b/.test(c)) y1 = lim(y1 + dy, y0 + MIN, 1); if (!p) return [x0, y0, x1 - x0, y1 - y0];
    let L = /[gd]/.test(c) ? x1 - x0 : (y1 - y0) * p; const maxL = /g/.test(c) ? x1 : 1 - x0, maxH = /h/.test(c) ? y1 : 1 - y0; L = Math.max(Math.min(L, maxL, maxH * p), Math.min(maxL, maxH * p, Math.max(MIN, MIN * p))); const H = L / p; return [/g/.test(c) ? x1 - L : x0, /h/.test(c) ? y1 - H : y0, L, H];
  },
  gestes() {
    const o = RE.o, s = $('.scene', o.e); let g = null;
    s.onpointerdown = (e) => {
      if (g) return; const b = $('.toile', s).getBoundingClientRect(), [x, y, w, h] = o.r, X0 = b.left + x * b.width, Y0 = b.top + y * b.height, X1 = X0 + w * b.width, Y1 = Y0 + h * b.height, px = e.clientX, py = e.clientY, mx = Math.min(30, (X1 - X0) / 3), my = Math.min(30, (Y1 - Y0) / 3); if (px < X0 - 34 || px > X1 + 34 || py < Y0 - 34 || py > Y1 + 34) return;
      g = { id: e.pointerId, x: px, y: py, r: o.r, b, c: (py < Y0 + my ? 'h' : py > Y1 - my ? 'b' : '') + (px < X0 + mx ? 'g' : px > X1 - mx ? 'd' : '') }; s.setPointerCapture(e.pointerId); e.preventDefault();
    };
    s.onpointermove = (e) => { if (g && e.pointerId === g.id) RE.cadrer(RE.tirer(g.r, g.c, (e.clientX - g.x) / g.b.width, (e.clientY - g.y) / g.b.height, o.p)); }; s.onpointerup = s.onpointercancel = (e) => { if (g && e.pointerId === g.id) g = null; };
  },
  // les réglages à enregistrer, ou rien si la photo est comme l'original
  valeur() {
    const { r, i, l, c } = RE.o; let v = QUI.remettre(r, i.ro || 0).map((x) => Math.round(Math.max(0, Math.min(1, x)) * 1e4)); v[2] = Math.min(v[2], 1e4 - v[0]); v[3] = Math.min(v[3], 1e4 - v[1]); if (v[0] < 40 && v[1] < 40 && v[2] > 9920 && v[3] > 9920) v = [0, 0, 1e4, 1e4]; v = [...v, l, c]; return String(v) === '0,0,10000,10000,0,0' ? null : v;
  },
  async appui(ev) {
    const o = RE.o, f = ev.target.closest('[data-f]'), b = ev.target.closest('[data-r]'); if (f) return RE.forme(f.dataset.f); if (!b) return; const a = b.dataset.r; if (a === 'annuler') return history.back();
    if (a === 'origine') { Object.assign(o, { l: 0, c: 0 }); $$('input', o.e).forEach((x) => { x.value = 0; x.nextElementSibling.value = 0; }); RE.forme('0'); if (o.t) RE.cadrer([0, 0, 1, 1]); return RE.teinter(); }
    const re = RE.valeur(); if (String(re) === String(o.i.re || null)) return history.back(); b.disabled = true; b.textContent = 'Un instant…';
    try { await action([o.i.id], 'retoucher', { re }); if (RE.o === o) RE.fermer(); o.fin(); dire(re ? 'Photo retouchée. L\'original est gardé.' : 'Photo d\'origine remise.'); }
    catch (x) { b.disabled = false; b.textContent = 'Enregistrer'; dire(x.statut === 400 ? '« Régler » marchera dès que la Freebox aura installé la dernière version. Regarde la ligne « Mise à jour » dans Sauvegarde.' : x.message); }
  },
  fermer(parRetour) { const o = RE.o; if (!o) return; RE.o = null; o.stop?.abort(); o.e.remove(); if (!parRetour && history.state?.retouche) history.back(); },
};
addEventListener('popstate', () => { if (RE.o && !history.state?.retouche) RE.fermer(true); }); addEventListener('resize', () => { if (RE.o) RE.placer(); });
