// Nom d'une position : village ou ville, île, région, pays. Sans aucun service extérieur (données GeoNames, CC BY 4.0 ; îles : voir iles.js).
'use strict';
const fs = require('fs'), path = require('path'), iles = require('./iles');
// ce qui décrit le lieu d'une photo : position, nom affiché, pays, commune voisine, endroit précis, région, nom donné à la main, position approximative, lieu estimé
const CHAMPS = ['la', 'lo', 'v', 'c', 'vc', 'vp', 'vr', 'nv', 'pa', 'le'];
let G = null, R = null, T = null, tL = null;
const liberer = () => { clearTimeout(tL); tL = setTimeout(() => { G = T = null; }, 10 * 60e3); tL.unref(); }; // la liste ne reste pas en mémoire quand personne ne s'en sert
function charger() {
  liberer();
  G = new Map(); R = fs.readFileSync(path.join(__dirname, 'regions.tsv'), 'utf8').split('\n');
  fs.readFileSync(path.join(__dirname, 'lieux.tsv'), 'utf8').split('\n').forEach((l) => {
    const p = l.split('\t'); if (p.length < 5) return;
    const k = Math.floor(+p[1]) + ',' + Math.floor(+p[2]);
    const o = G.get(k); if (o) o.push(l); else G.set(k, [l]);
  });
}
const km = (a, b, c, d) => { let y = Math.abs(b - d); if (y > 180) y = 360 - y; return Math.hypot((a - c) * 111.2, y * 111.2 * Math.cos(a * Math.PI / 180)); };
// la commune la plus proche : { v, c, la, lo, p: habitants, r: région, d: km }
function commune(la, lo) {
  if (!G) charger();
  let best = null, bd = 40, bk = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    let x = Math.floor(lo) + j; if (x < -180) x += 360; if (x > 179) x -= 360;
    (G.get((Math.floor(la) + i) + ',' + x) || []).forEach((l) => {
      const p = l.split('\t'), d = km(la, lo, +p[1], +p[2]), score = d - Math.min(6, Math.sqrt(+p[4]) / 100); // une grande ville s'étend plus loin que son centre
      if (score < bd) { bd = score; best = p; bk = d; }
    });
  }
  return best && { v: best[0], c: best[3], la: +best[1], lo: +best[2], p: +best[4], r: R[+best[5] || 0] || '', d: bk };
}
// Le nom d'une position : { v: nom affiché, c: pays, vr: région ou grande île, vc: commune voisine, vp: village précis }.
// Sur une île, le nom de l'île passe avant celui d'une ville du continent (Ilha Grande, pas Angra dos Reis), et avant un village sur une petite île.
function chercher(la, lo) {
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
  const m = commune(la, lo), i = iles.chercher(la, lo); if (!m && !(i && i.v)) return null; if (!i || !i.v) return { v: m.v, c: m.c, ...(m.r && m.r !== m.v ? { vr: m.r } : {}) };
  const j = m && iles.chercher(m.la, m.lo), dessus = !!j && j.k === i.k; let o;
  if (!dessus || (i.a < 250 && m.p < 5000)) { o = { v: i.v, c: i.c }; if (m && m.c === i.c && m.r) o.vr = m.r; if (dessus && m.d < 2.5) o.vp = m.v; else if (m && !dessus) o.vc = m.v; } else o = { v: m.v, c: m.c, vr: i.v };
  if (o.vr === o.v) delete o.vr; if (o.vp === o.v) delete o.vp; return o;
}
const plat = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-'’]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^st /, 'saint ').replace(/^ste /, 'sainte ');
// une lettre de différence au plus : « Praia de braixo » trouve « Praia de Baixo »
function presque(a, b) { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; const x = a.slice(i), y = b.slice(i); return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)); }
// Une ville ou une île d'après le début de son nom : le nom exact d'abord, puis la France, puis les plus grandes. « pres » : une ville plus connue, pour distinguer deux communes du même nom.
function villes(texte, max = 12) {
  const q = plat(texte); if (q.length < 2) return []; if (!G) charger(); if (!T) { T = []; for (const c of G.values()) for (const x of c) T.push([plat(x.slice(0, x.indexOf('\t'))), x]); }
  const chercher_ = (bon) => { const l = []; for (const [n, x] of T) if (bon(n)) { const p = x.split('\t'); l.push({ v: p[0], c: p[3], la: +p[1], lo: +p[2], p: +p[4], r: R[+p[5] || 0] || '', s: (n === q ? 4 : n.startsWith(q) ? 1 : 0) + (p[3] === 'FR' ? 2 : 0) }); } for (const x of iles.liste()) { const n = plat(x.v); if (bon(n)) l.push({ v: x.v, c: x.c, la: x.la, lo: x.lo, p: 1e6, r: '', g: 'île', s: (n === q || n.replace(/^ile (de |d |du |des |aux )?/, '') === q ? 5 : 1) + (x.c === 'FR' ? 2 : 0) }); } return l; };
  let l = chercher_((n) => n.startsWith(q) || n.includes(' ' + q)); if (!l.length && q.length > 4) l = chercher_((n) => n[0] === q[0] && presque(n, q));
  return l.sort((a, b) => b.s - a.s || b.p - a.p).slice(0, max).map(({ s, ...v }) => {
    let pres = '', d0 = 40; if (v.p < 50000) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const x of G.get((Math.floor(v.la) + i) + ',' + (Math.floor(v.lo) + j)) || []) { const p = x.split('\t'); if (+p[4] < 20000 || p[0] === v.v) continue; const d = km(v.la, v.lo, +p[1], +p[2]); if (d < d0) { d0 = d; pres = p[0]; } }
    if (!v.r) delete v.r; if (v.g) delete v.p; return Object.assign(v, pres ? { pres } : {});
  });
}
// le nom choisi dans la liste, s'il s'agit bien d'une commune à cet endroit (anciennes versions de l'appli)
function nommee(nom, la, lo) { const n = plat(nom); if (!n) return null; if (!G) charger(); for (const x of G.get(Math.floor(la) + ',' + Math.floor(lo)) || []) { const p = x.split('\t'); if (plat(p[0]) === n && km(la, lo, +p[1], +p[2]) < 3) return { v: p[0], c: p[3], ...(R[+p[5] || 0] ? { vr: R[+p[5]] } : {}) }; } return null; }

// Plages, monuments, quartiers : seulement quand on le demande, le nom tapé (et rien d'autre) est cherché sur OpenStreetMap par le service Photon.
const GENRES = { beach: 'plage', island: 'île', islet: 'îlot', archipelago: 'archipel', bay: 'baie', peak: 'sommet', volcano: 'volcan', cape: 'cap', waterfall: 'cascade', lake: 'lac', water: 'lac', suburb: 'quartier', quarter: 'quartier', neighbourhood: 'quartier', village: 'village', hamlet: 'hameau', locality: 'lieu-dit', town: 'ville', city: 'ville', castle: 'château', museum: 'musée', viewpoint: 'point de vue', theme_park: 'parc d\'attractions', zoo: 'zoo', park: 'parc', national_park: 'parc national', nature_reserve: 'réserve naturelle', ruins: 'ruines', monument: 'monument', memorial: 'monument', restaurant: 'restaurant', hotel: 'hôtel', camp_site: 'camping', place_of_worship: 'lieu de culte', stadium: 'stade', aerodrome: 'aéroport', attraction: 'site', marina: 'port', square: 'place' };
const vus = new Map(); let dernier = 0;
async function loin(texte, demander = fetch) {
  const q = String(texte).normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 80), cle = plat(q); if (cle.length < 3) return []; if (vus.has(cle)) return vus.get(cle);
  const t = Math.max(0, dernier + 1100 - Date.now()); dernier = Date.now() + t; if (t) await new Promise((r) => setTimeout(r, t)); // une demande par seconde au plus
  const r = await demander('https://photon.komoot.io/api?limit=15&lang=fr&q=' + encodeURIComponent(q), { redirect: 'error', signal: AbortSignal.timeout(12e3), headers: { 'User-Agent': 'SynchroPhotos', Accept: 'application/json' } }); if (!r.ok) throw new Error('recherche refusée (' + r.status + ')');
  const l = []; for (const f of (await r.json()).features || []) {
    const p = f.properties || {}, [lo, la] = (f.geometry && f.geometry.coordinates) || []; if (!p.name || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
    if (/^(highway|building|railway|power|barrier|office)$/.test(p.osm_key || '') || l.some((x) => plat(x.v) === plat(p.name) && km(x.la, x.lo, la, lo) < 1.5)) continue;
    const s = (x) => String(x || '').slice(0, 80); l.push({ v: s(p.name), c: /^[A-Z]{2}$/i.test(p.countrycode || '') ? p.countrycode.toUpperCase() : '', la: +la.toFixed(6), lo: +lo.toFixed(6), g: GENRES[p.osm_value] || '', ou: [p.city && p.city !== p.name ? s(p.city) : '', s(p.state)].filter(Boolean).join(', ') });
  }
  vus.set(cle, l); if (vus.size > 200) vus.delete(vus.keys().next().value); return l;
}
module.exports = { CHAMPS, chercher, villes, nommee, loin, km };
