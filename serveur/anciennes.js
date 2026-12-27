// Vieilles photos papier, scannées ou rephotographiées, rangées à une date récente. Aucune photo n'est regardée de nouveau : on relit les 512 nombres gardés par la reconnaissance des images (objets.js).
// Deux avis s'ajoutent : l'aspect général d'un vieux tirage (couleurs passées, teinte décalée), connu d'avance, et un calcul qui apprend des photos du propriétaire (datées d'avant 2000, ou confirmées par lui).
// Les noir et blanc : ceux qui y ressemblent d'après les mêmes nombres, puis leurs vraies couleurs sont vérifiées sur la petite vignette. Rien n'est changé ici, et rien ne sort de la Freebox.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), { SANS_DATE } = require('./meta'), { aRegarder } = require('./objets');
const DIM = 512, FICHE = DIM + 24, AN2000 = Date.UTC(2000, 0, 1), JOUR = 864e5, PLIS = 4, MAX_EX = 1500, MAX_AUTRES = 5000, MIN_EX = 12, pause = () => new Promise((r) => setImmediate(r));

// une photo datée d'avant 2000 est forcément papier, sauf l'horloge d'un appareil jamais réglée (1er janvier 1970 ou 1980)
const avant2000 = (i) => i.t < AN2000 && i.t !== SANS_DATE && !(i.t >= 0 && i.t < JOUR) && !(i.t >= Date.UTC(1980, 0, 1) && i.t < Date.UTC(1980, 0, 2));
// 1 : vieille photo, 0 : pas une vieille photo, -1 : on ne sait pas
const connue = (i) => (i.va === 1 ? 1 : i.va === 0 ? 0 : avant2000(i) ? 1 : -1);

// régression logistique : 512 poids et un seuil. X : fiches normalisées (Float32Array), y : 0 ou 1, p : l'importance de chaque exemple
async function apprendre(X, y, p, l, tours = 30) {
  const w = new Float64Array(DIM), g = new Float64Array(DIM), vw = new Float64Array(DIM); let b = 0, vb = 0, S = 0; for (const n of l) S += p[n];
  for (let t = 0; t < tours; t++) {
    g.fill(0); let gb = 0; for (const n of l) { const o = n * DIM; let s = b; for (let k = 0; k < DIM; k++) s += w[k] * X[o + k]; const e = (1 / (1 + Math.exp(-s)) - y[n]) * p[n]; gb += e; for (let k = 0; k < DIM; k++) g[k] += e * X[o + k]; }
    for (let k = 0; k < DIM; k++) { vw[k] = 0.9 * vw[k] - 40 * (g[k] / S + 2e-4 * w[k]); w[k] += vw[k]; } vb = 0.9 * vb - 4 * gb / S; b += vb; if (t % 2) await pause();
  }
  return { w, b };
}
const note = (m, X, n) => { let s = m.b; for (let k = 0, o = n * DIM; k < DIM; k++) s += m.w[k] * X[o + k]; return s; };
// Chaque photo est notée par un calcul qui ne l'a pas vue, ni aucune photo du même jour : sinon, des photos papier rephotographiées ensemble se cacheraient l'une l'autre.
// ex : { X, y, p, jour }. Rend les calculs, et la note à partir de laquelle une photo est proposée.
async function preparer({ X, y, p, jour }) {
  const n = y.length, M = []; for (let q = 0; q < PLIS; q++) { const l = []; for (let k = 0; k < n; k++) if (jour[k] % PLIS !== q) l.push(k); M.push(await apprendre(X, y, p, l)); }
  const oui = [], non = []; for (let k = 0; k < n; k++) (y[k] ? oui : non).push(note(M[jour[k] % PLIS], X, k)); oui.sort((a, b) => a - b); non.sort((a, b) => a - b);
  return { M, oui, non };
}

// deux directions tirées des mots du programme de reconnaissance : « vieille photo passée » moins « photo récente », et « noir et blanc » moins « en couleur »
const sens = (t) => Int8Array.from(Buffer.from(t, 'base64'));
const VIEUX = sens('AvsGGOwCCPcTGgUO6fLs/OXsBvwZ7vAb9usGExAHAQP8F+30+esK+QoUEPvnKfXwEwkFAv4GAPfwFQsO+QYNEenWB+UF+AYD+fsEIQ/7Dvfh9v/6Acn67Q0Vf+QO3QsNFBPmA/cEEw/0BRD1/hb3/gMG6v/+9grxAdv8Ge8G8Ar67iD7+fP9BPf6+NMGBQ7kA8UB/vzt8xIHSf358fIO6vcN8v0NEfP/AgwV+ewJBP4QGuf68vjoBQEGBgkM0Sr+7wYD3Qn2DfLvCBUI9vLr6xPyA//k9fwS7/H///8A+x0M8fwOFRQT9/YFEA4IGAbfBuwE+QL4DfzeBQL6AQj0B+IOCw0JCwYLCAUT/QsL5eEJAB7rDuwY9wTz9e76Dv3pAOv70QcH6wAE+d/6CPf2CQT8GAP8CfQM8vkH8wkU+wDqDgXd+/f/9PDkCvT8+gf9+uwX/AAFBezx5AYB/ur9/vr/BCUQ9PkDBhXz/g0YEe8l/+38EugcB/Ho6+ML7vP8FPwaAvoVHwXxIQfRFA7m8gAF7fRDCvj/3Qb25A3h8Q0F9RPm7BH/5Avh7Q0Cdg0LAw7+9wwLDPf1EPkE/RX98AkR+u/++dvw+w/6F+nuAAQG6w8S9PUA9f79Af0U9fUI+ALuIAgKA/ED9gkW/AnzAAYJ+hTsExng/O4SEiL/Cf0=');
const GRIS = sens('/QIR9eP8EQUmEggD6Onq/OgGDwQj/f8R9MYMJhIK7gUb7AgM5f0K9g0IB/4VQ+nvHPgI+OTz7RL1CwoF/+X3BQT0//vwCPb8DP7sBw0REwLC/P8FANr88O7+f/oB4v8V5/bkExARBUD++iz2/ff19xzx6Q4T5yMHDOQLBeIm9Rfz7hT7COzy9wT7GdMK8xHn8vID/fz9/f0FHffnC+718wAZ9/sVAhECFQ0O/fgAAe7z7vQFBPLoGf3/EP8I8RYHGfHwHQckFxf6+er+8gDu4gEc5wv7Dvb/9P0TFuwLAhfz6v77BhUJJfoH+QH7/wziGvQX8vQFP83y6hfwAhz1AsUGHhgPBAUR9RAc6goF8/4YAwgK7gT7BhEa+vQGA1L/9Pju0CgRBfQD9KX0C/ECBev8DBIFDhX++QwM3SLA9Rrk+PjU7wUQE+8N5gf24Qrt1uX7+QzwE/ns/vAl8+3/C/7y9xv7BxcFFS3r+QAm8/nuBiAT+ucFFfT1Ce308RYFC+EE+gMV+QT/BfIgEgPo9PQUDx7WKff/5ffx1xXf+QX27AoI3AXxDRbc5w4AXQUTEvD67gISARAB7vju+AIQ9/Mj7OYJGe76C/voCu/bDfAIER7/6Anq9PoMG+r8APALDPD2PxPt+fn08/AICgv/8/X7DgIH9gsI5woOEwYR7y0=');
const LU = 512, PAS = 200, MAX = 3000, dors = (n) => new Promise((r) => setTimeout(r, n)), quantile = (l, q) => l[Math.min(l.length - 1, Math.floor(l.length * q))];

// à quel calcul va chaque photo : un même jour reste ensemble, et les exemples se partagent en parts égales. Un jour qui en contient trop (« 1er janvier 1986 » pour tout un carton) est partagé entre tous.
function plis(ex) {
  const n = new Map(), m = new Map(), q = new Array(PLIS).fill(0), jour = (i) => Math.floor(i.t / JOUR), mele = (x) => Math.abs((x * 2654435761) | 0) % PLIS; for (const i of ex) n.set(jour(i), (n.get(jour(i)) || 0) + 1);
  for (const [j, c] of [...n].sort((a, b) => b[1] - a[1])) { if (c > ex.length / PLIS) { m.set(j, -1); for (let k = 0; k < PLIS; k++) q[k] += c / PLIS; } else { const k = q.indexOf(Math.min(...q)); m.set(j, k); q[k] += c; } }
  return (i) => { const k = m.get(jour(i)); return k === undefined ? mele(jour(i)) : k < 0 ? mele(parseInt(i.id.slice(-7), 16)) : k; };
}
// une petite image (24 x 24, rouge vert bleu) est-elle en noir et blanc, même jaunie ? La teinte suit alors la lumière partout ; on mesure ce qui s'en écarte, bords exclus
function sansCouleur(p, N = 24) {
  let pire = 0; for (const c of [0, 2]) {
    const n = [], S = new Float64Array(5), B = new Float64Array(3); for (let y = 4; y < N - 4; y++) for (let x = 4; x < N - 4; x++) { const o = (y * N + x) * 3, l = (p[o] * 0.299 + p[o + 1] * 0.587 + p[o + 2] * 0.114) / 255, u = p[o + c] / 255 - l; n.push([l, u]); let q = 1; for (let k = 0; k < 5; k++) { S[k] += q; if (k < 3) B[k] += q * u; q *= l; } }
    const m = [[S[0] + 1e-9, S[1], S[2], B[0]], [S[1], S[2] + 1e-9, S[3], B[1]], [S[2], S[3], S[4] + 1e-9, B[2]]]; // courbe la plus proche : teinte = a + b.lumière + c.lumière²
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { if (j === k) continue; const f = m[j][k] / m[k][k]; for (let q = k; q < 4; q++) m[j][q] -= f * m[k][q]; }
    const r = m.map((l, k) => l[3] / l[k]); let e = 0; for (const [l, u] of n) e += (u - r[0] - r[1] * l - r[2] * l * l) ** 2; pire = Math.max(pire, Math.sqrt(e / n.length) * 255);
  }
  return pire < 3;
}

class Anciennes {
  constructor(mag, { images, occupe }) {
    Object.assign(this, { mag, images, occupe }); this.v = path.join(mag.prive, 'objets', 'vecteurs.bin'); this.f = path.join(mag.prive, 'anciennes.json'); this.o = { l: [], nb: {} }; this.enCours = null; this.erreur = '';
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); if (Array.isArray(o.l) && o.nb) this.o = o; } catch (e) { /* jamais lancé */ }
  }
  async ecrire() { const n = this.f + '.neuf'; await fsp.writeFile(n, JSON.stringify(this.o)); await fsp.rename(n, this.f); }
  photo(id) { const i = this.mag.items.get(id); return i && i.k === 'p' && i.m === 1 && aRegarder(i) && !/screen ?shot|capture/i.test(i.n) ? i : null; }
  async taille() { try { return Math.floor((await fsp.stat(this.v)).size / FICHE); } catch (e) { return 0; } }
  // ce qui fait refaire le calcul : des réponses nouvelles, ou assez de photos regardées depuis
  reponses() { let a = 0, b = 0; for (const i of this.mag.items.values()) if (i.k === 'p' && aRegarder(i)) { const c = connue(i); if (c === 1) a++; else if (c === 0) b++; } return a + '/' + b; }
  async fiches(f) { // toutes les fiches, l'une après l'autre : f(rang, les 536 octets)
    const h = await fsp.open(this.v, 'r'), b = Buffer.alloc(FICHE * LU); try { for (let p = 0, n = 0; ;) { const { bytesRead } = await h.read(b, 0, b.length, p), k = Math.floor(bytesRead / FICHE); if (!k) return; for (let q = 0; q < k; q++) f(n++, b.subarray(q * FICHE, (q + 1) * FICHE)); p += k * FICHE; await pause(); } } finally { await h.close(); }
  }
  async calculer(taille, rep) {
    while (this.occupe()) await dors(1500); // une vidéo est en cours de conversion : la mémoire ne suffit pas pour les deux
    const der = new Map(); await this.fiches((n, b) => { der.set(b.toString('latin1', 0, 20), n); }); const ex = [], non = [], autres = []; // la dernière fiche d'une photo est la bonne
    for (const [id, n] of der) { const i = this.photo(id); if (!i) { der.delete(id); continue; } const c = connue(i); if (c === 1) ex.push([n, i]); else if (c === 0) non.push([n, i]); else autres.push([n, i]); }
    const part = (l, m) => (l.length <= m ? l : Array.from({ length: m }, (_, k) => l[Math.floor(k * l.length / m)])), E = part(ex, MAX_EX), A = [...part(non, MAX_AUTRES / 2), ...part(autres, MAX_AUTRES)], L = [...E, ...A], ou = new Map(L.map((x, k) => [x[0], k])), X = new Float32Array(L.length * DIM), y = new Uint8Array(L.length).fill(1, 0, E.length), p = new Float64Array(L.length).fill(1), pli = plis(E.map((x) => x[1])), jour = L.map((x) => pli(x[1]));
    p.fill(Math.min(A.length / Math.max(1, E.length), 20) * 0.5, 0, E.length);
    const nombres = (b, v, o) => { let s = 0; for (let k = 0; k < DIM; k++) { const q = b.readInt8(24 + k); s += q * q; } s = Math.sqrt(s) || 1; for (let k = 0; k < DIM; k++) v[o + k] = b.readInt8(24 + k) / s; }, produit = (v, o, m) => { let s = 0; for (let k = 0; k < DIM; k++) s += v[o + k] * m[k]; return s; };
    await this.fiches((n, b) => { const k = ou.get(n); if (k !== undefined) nombres(b, X, k * DIM); });
    const T = []; for (let k = E.length; k < L.length; k++) T.push(produit(X, k * DIM, VIEUX)); const my = T.reduce((a, b) => a + b, 0) / (T.length || 1), et = Math.sqrt(T.reduce((a, b) => a + (b - my) ** 2, 0) / (T.length || 1)) || 1, aspect = (v, o) => (produit(v, o, VIEUX) - my) / et;
    const apprend = E.length >= MIN_EX && A.length >= MIN_EX, r = apprend ? await preparer({ X, y, p, jour }) : null, noter = (v, o, q) => aspect(v, o) + (r ? note(r.M[q], v, o / DIM) : 0);
    // seuil : la note au-dessus de laquelle on retrouve la plupart des vieilles photos déjà connues ; plus sévère quand il y a peu d'exemples
    let seuil = 2; if (r) { const s = []; for (let k = 0; k < E.length; k++) s.push(noter(X, k * DIM, jour[k])); s.sort((a, b) => a - b); const a = []; for (let k = E.length; k < L.length; k++) a.push(noter(X, k * DIM, jour[k])); a.sort((x, z) => x - z); seuil = Math.max(quantile(s, E.length >= PAS ? 0.1 : 0.35), quantile(a, 0.85)); } // jamais plus d'une photo sur sept
    const v = new Float32Array(DIM), oui = [], gris = [], rang = new Map(); for (const [id, n] of der) rang.set(n, id);
    await this.fiches((n, b) => { const id = rang.get(n); if (!id) return; const i = this.photo(id); if (!i) return; nombres(b, v, 0); if (produit(v, 0, GRIS) > 0) gris.push(id); if (connue(i) === -1) { const s = noter(v, 0, pli(i)); if (s >= seuil) oui.push([id, s]); } });
    oui.sort((a, b) => b[1] - a[1]); this.o = { ...this.o, l: oui.slice(0, r ? MAX : 400).map((x) => x[0]), vus: der.size, exemples: ex.length, taille, rep }; await this.ecrire();
    const G = new Set(gris), nb = {}; for (const id of gris) if (this.o.nb[id] !== undefined) nb[id] = this.o.nb[id]; this.o.nb = nb; const reste = [...G].filter((id) => nb[id] === undefined);
    for (let k = 0; k < reste.length; k += 48) { while (this.occupe()) await dors(1500); const t = Date.now(), l = reste.slice(k, k + 48), m = await this.images(l); for (const id of l) if (m.has(id)) nb[id] = sansCouleur(m.get(id)) ? 1 : 0; await dors(Math.min(2000, Date.now() - t)); }
    await this.ecrire();
  }
  async resume() {
    const taille = await this.taille(), rep = this.reponses(), o = this.o; if (!this.enCours && taille && (o.rep !== rep || !(o.taille <= taille && taille - o.taille <= o.taille * 0.02))) { this.erreur = ''; this.enCours = this.calculer(taille, rep).catch((e) => { this.erreur = e.message; console.error('Vieilles photos :', e.message); }).finally(() => { this.enCours = null; }); }
    let faits = 0, total = 0; for (const i of this.mag.items.values()) if (i.k === 'p' && aRegarder(i)) total++; faits = Math.min(taille, total);
    return { calcul: !!this.enCours, erreur: this.erreur, faits, total, exemples: +rep.split('/')[0], ids: this.o.l.filter((x) => { const i = this.photo(x); return i && connue(i) === -1; }), nb: Object.keys(this.o.nb).filter((x) => this.o.nb[x] && this.photo(x)) };
  }
}
module.exports = { Anciennes, preparer, note, avant2000, connue, sansCouleur, DIM, FICHE, MIN_EX, VIEUX, GRIS };
