// Photos sans date : on l'estime d'après ce que l'on sait d'elles, du plus sûr au moins sûr.
// 1. une date écrite ailleurs dans le fichier, 2. dans son nom, 3. les photos de numéro voisin, 4. les voisines du même .zip, 5. la période du .zip.
// Une date estimée reste marquée (« dn » : 1 = proche de la vérité, 2 = à la période près) et garde l'ancienne valeur (« es »). Le fichier d'origine n'est jamais modifié,
// une date corrigée à la main (elle n'a plus « dn ») n'est jamais touchée, et une vraie date trouvée plus tard remplace l'estimation.
'use strict';
const path = require('path'), meta = require('./meta');
const J = 864e5, PROCHE = 3 * J, milieu = (l) => l[l.length >> 1], tranche = (n) => { const m = /^(.*?)(\d{3,6})(?: ?\(\d+\))?$/.exec(path.basename(n, path.extname(n)).toLowerCase()); return m && { p: m[1], n: +m[2] }; };
const plausible = (t) => t > Date.UTC(1995, 0, 1) && t < Date.now() + J;

// date écrite dans le nom, sous des formes moins courantes : 12-05-2018, FB_IMG_1526123456789
function dansNom(n) {
  let t = meta.dateNom(n), r; if (t) return plausible(t) ? t : 0; const s = path.basename(n, path.extname(n));
  if ((r = /(?:^|\D)([0-3]\d)[-_.]([01]\d)[-_.]((?:19|20)\d\d)(?!\d)/.exec(s)) && +r[1] >= 1 && +r[1] <= 31 && +r[2] >= 1 && +r[2] <= 12) t = Date.UTC(+r[3], +r[2] - 1, +r[1], 12);
  else if ((r = /(?:^|\D)(1[0-9]{12})(?!\d)/.exec(s))) t = meta.murale(+r[1]);
  return plausible(t) ? t : 0;
}

// « suite » : les photos d'un .zip dans leur ordre, { n: nom, t: date ou 0 }. Rend un tableau : { t, sur } pour chaque photo sans date, null si rien ne permet de la situer.
function estimer(suite) {
  const out = suite.map(() => null), tous = suite.filter((x) => x.t).map((x) => x.t).sort((a, b) => a - b); if (tous.length < 3) return out;
  // la période du .zip, sans les quelques photos égarées (appareil mal réglé, vieille photo renvoyée)
  const q = (x) => tous[Math.min(tous.length - 1, Math.floor(x * tous.length))], de = tous.length < 20 ? tous[0] : q(0.05) - 20 * J, au = tous.length < 20 ? tous[tous.length - 1] : q(0.95) + 20 * J;
  const bon = suite.map((x) => (x.t && x.t >= de && x.t <= au ? x.t : 0)), nums = new Map(), T = suite.map((x) => tranche(x.n));
  suite.forEach((x, k) => { if (bon[k] && T[k]) { const l = nums.get(T[k].p) || []; l.push([T[k].n, bon[k]]); nums.set(T[k].p, l); } }); nums.forEach((l) => l.sort((a, b) => a[0] - b[0]));
  const entre = (a, b, r) => Math.round(a + (b - a) * r);
  suite.forEach((x, k) => {
    if (x.t) return;
    if (T[k]) { // numéros juste avant et juste après : même appareil, même moment
      const l = nums.get(T[k].p) || [], j = l.findIndex((y) => y[0] >= T[k].n), a = l[j - 1], b = l[j];
      if (j > 0 && b[0] - a[0] <= 40 && Math.abs(b[1] - a[1]) <= PROCHE) { out[k] = { t: entre(a[1], b[1], (T[k].n - a[0]) / (b[0] - a[0])), sur: 1, p: 'numero' }; return; }
    }
    const av = [], ap = []; for (let i = k - 1; i >= 0 && av.length < 3 && k - i <= 200; i--) if (bon[i]) av.push(i); for (let i = k + 1; i < suite.length && ap.length < 3 && i - k <= 200; i++) if (bon[i]) ap.push(i);
    const v = [...av, ...ap].map((i) => bon[i]), c = v.length ? milieu(v.slice().sort((a, b) => a - b)) : 0, pres = (ecart) => v.filter((t) => Math.abs(t - c) <= ecart).length / v.length;
    if (v.length < 3 || pres(45 * J) < 0.66) return; // ses voisines sont de dates trop différentes : ce .zip n'est pas rangé par date ici
    const A = av.length ? bon[av[0]] : 0, B = ap.length ? bon[ap[0]] : 0;
    if (A && B && Math.abs(A - B) <= 45 * J) out[k] = { t: entre(A, B, (k - av[0]) / (ap[0] - av[0])), sur: Math.abs(A - B) <= PROCHE && pres(15 * J) >= 0.8 ? 1 : 0, p: 'voisines' };
    else { const i = [av[0], ap[0]].filter((y) => y !== undefined && Math.abs(bon[y] - c) <= 45 * J).sort((y, z) => Math.abs(y - k) - Math.abs(z - k))[0]; out[k] = { t: i === undefined ? c : bon[i] + (i < k ? 1000 : -1000), sur: 0, p: 'voisines' }; }
  });
  if (au - de <= 800 * J) suite.forEach((x, k) => { if (!x.t && !out[k]) out[k] = { t: Math.floor(milieu(tous) / J) * J + J / 2, sur: 0, p: 'periode' }; });
  return out;
}

// « suites » : les identifiants des photos déposées, .zip par .zip, dans l'ordre. Rend le nombre de dates posées.
async function poser(mag, suites, souffler) {
  const faits = { retrouvees: 0, estimees: 0, periode: 0 }, pas = (n) => new Promise((r) => setTimeout(r, n));
  const poserUne = (i, t, sur, p) => { if (!i.dn || i.z || i.vd) return; if (!i.es) i.es = { t: i.t, p }; else i.es.p = p; i.t = t; if (p === 'fichier') { delete i.dn; delete i.es; faits.retrouvees++; } else { i.dn = sur ? 1 : 2; faits[sur ? 'estimees' : 'periode']++; } mag.ecrire([i]); };
  for (const i of [...mag.items.values()]) {
    if (!i.dn || i.z || i.x || i.vd || i.es) continue; const libre = i.t === meta.SANS_DATE || i.q === 'depot'; await souffler(); let m = {}; try { m = await meta.lire(mag.chemin(i), i.n); } catch (e) { /* illisible : les autres indices */ }
    const ok = (t) => plausible(t) && (libre || Math.abs(t - i.t) < 400 * J), n = dansNom(i.n); // photo de l'ancien dossier : l'année de son dossier fait foi
    if (m.t && ok(m.t)) poserUne(i, m.t, 1, 'fichier'); else if (n && ok(n)) poserUne(i, n, 1, 'nom'); await pas(20);
  }
  for (const s of suites) {
    const l = s.map((id) => mag.items.get(id)).map((i) => i && mag.versions.principale(i)).filter((i) => i && !i.z && !i.lv); if (!l.some((i) => i.dn && !i.es && i.q === 'depot')) continue; await souffler();
    estimer(l.map((i) => ({ n: i.n, t: i.dn && i.es?.p !== 'nom' ? 0 : i.t }))).forEach((e, k) => { const i = l[k]; if (e && i.q === 'depot' && !i.es) poserUne(i, e.t, e.sur, e.p); });
  }
  return faits;
}
// Photos de l'iPhone rangées à une vieille date cachée dans l'image (0.1.100 et avant) : on reprend celle que l'iPhone avait donnée. Une seule fois, sans toucher aux dates corrigées à la main.
async function reprendreIphone(mag) {
  const fs = require('fs'), path = require('path');
  const f = path.join(mag.prive, 'dates-iphone.json'); if (fs.existsSync(f)) return 0; let n = 0;
  for (const i of [...mag.items.values()]) { const t = (i.rk || [])[0]; if (i.z || i.q !== 'raccourci' || i.dn || i.es || typeof t !== 'number' || Math.abs(t - i.t) < 36e5) continue; const m = await meta.lire(mag.chemin(i), i.n); if (m.fa && m.t === i.t) { i.t = t; mag.ecrire([i]); n++; } }
  fs.writeFileSync(f, JSON.stringify({ n })); return n;
}
module.exports = { estimer, dansNom, poser, reprendreIphone };
