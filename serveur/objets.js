// Ce qu'il y a sur les photos : plage, chien, neige, gâteau… Un programme à part, comme visages.js (mêmes précautions, sans réseau), qui passe après lui.
// Chaque photo est résumée par 512 nombres, comparés à ceux d'une liste de mots préparée d'avance (mots.json). Les nombres sont gardés : si la liste change, aucune photo n'est à regarder de nouveau.
// Modèle : TinyCLIP ViT-40M/32 (Microsoft, licence MIT), réduit à 43 Mo. Moteur : onnxruntime (MIT), celui des visages.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process'), { analyser, choisir, lirePpm, lancer } = require('./visages');
const COTE = 224, DIM = 512, FICHE = DIM + 24, MOY = [0.48145466, 0.4578275, 0.40821073], ECART = [0.26862954, 0.26130258, 0.27577711]; // une fiche : identifiant (20), sens de la photo, 3 octets libres, puis les 512 nombres

let L = null;
function mots() { // la liste des mots, prête à comparer
  if (L) return L; const o = JSON.parse(fs.readFileSync(path.join(__dirname, 'mots.json'), 'utf8')), b = Buffer.from(o.w, 'base64'), n = o.mots.length, W = new Float32Array(n * DIM);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < DIM; k++) s += b.readInt8(i * DIM + k) ** 2; s = Math.sqrt(s); for (let k = 0; k < DIM; k++) W[i * DIM + k] = b.readInt8(i * DIM + k) / s; }
  return (L = { v: o.v, n, W, noms: o.mots.map((m) => m.m[0]), tous: o.mots.map((m) => m.m), u: o.mots.map((m) => m.u), e: o.mots.map((m) => m.e), sans: o.mots.map((m) => o.sans[m.s]) });
}
// Situations, objets et lieux en plus (situations.json) : fumer, danser, jacuzzi, valise… Rien n'est écrit d'avance sur les photos : à la recherche, les nombres gardés sont comparés au mot demandé.
// Une situation se voit moins bien qu'une plage : on rend les photos de la plus ressemblante à la moins ressemblante, notées par rapport à toutes les autres de cette photothèque.
let S = null; const FORT = 3.3, LARGE = 2.4, PEUT = 1; // « fort » : montré pour le mot seul ; « large » : utile avec un prénom, un lieu ou une année, qui trient déjà
function situations() {
  if (S) return S; const o = JSON.parse(fs.readFileSync(path.join(__dirname, 'situations.json'), 'utf8')), b = Buffer.from(o.w, 'base64'); return (S = { tous: o.mots, W: o.mots.map((_, i) => new Int8Array(b.buffer, b.byteOffset + i * DIM, DIM)) });
}
// Les mots qui vont à une photo, le plus sûr d'abord. Un mot est gardé s'il ressemble assez à la photo et s'il l'emporte sur les mots concurrents ;
// « sans » : ceux qui ne sont pas ses concurrents (la mer et la plage vont ensemble, un lieu ne se compare qu'aux autres lieux).
function etiquettes(v) {
  const { n, W, noms, u, e, sans } = mots(), c = new Float64Array(n), x = new Float64Array(n); let nv = 0, max = -1, tout = 0, k; for (k = 0; k < DIM; k++) nv += v[k] * v[k]; nv = Math.sqrt(nv) || 1;
  for (let i = 0; i < n; i++) { let s = 0; const d = i * DIM; for (k = 0; k < DIM; k++) s += W[d + k] * v[k]; c[i] = s / nv; if (c[i] > max) max = c[i]; }
  for (let i = 0; i < n; i++) tout += x[i] = Math.exp(100 * (c[i] - max));
  const r = []; for (let i = 0; i < n; i++) { if (c[i] < 0.17) continue; let t = tout; for (const j of sans[i]) t -= x[j]; const p = x[i] / Math.max(1e-9, t); if ((c[i] >= 0.2 && p >= 0.15) || (c[i] >= 0.24 && p >= 0.05) || ((c[i] - u[i]) / e[i] >= 3 && p >= 0.15)) r.push([c[i], noms[i]]); }
  return r.sort((a, b) => b[0] - a[0]).map((q) => q[1]);
}
const petits = (v) => { let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); return Int8Array.from(v, (x) => Math.round(x / (m || 1) * 127)); };

class Regard {
  static async ouvrir(moteur) {
    const r = new Regard(), ort = r.ort = require(path.join(moteur, 'node_modules', 'onnxruntime-node')); ort.env.logLevel = 'error';
    r.s = await ort.InferenceSession.create(process.env.SP_IMAGE, { intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, logSeverityLevel: 3 }); return r;
  }
  async nombres(f) {
    const t = path.join(os.tmpdir(), 'objet-' + process.pid + '.ppm'), N = COTE * COTE, A = new Float32Array(3 * N);
    try {
      await new Promise((ok, ko) => execFile('vipsthumbnail', [f, '--vips-concurrency=1', '-s', COTE + 'x' + COTE + '!', '-o', t], { timeout: 120000 }, (e) => (e ? ko(new Error('image illisible')) : ok())));
      const im = lirePpm(fs.readFileSync(t)); if (im.w !== COTE || im.h !== COTE) throw new Error('image illisible');
      for (let q = 0; q < 3; q++) for (let k = 0; k < N; k++) A[q * N + k] = (im.d[k * im.c + (im.c === 1 ? 0 : q)] / 255 - MOY[q]) / ECART[q];
    } finally { fs.rmSync(t, { force: true }); }
    return petits((await this.s.run({ image: new this.ort.Tensor('float32', A, [1, 3, COTE, COTE]) })).vecteur.data);
  }
}

const ligne = (id, ro, l) => JSON.stringify({ id, ro: ro || undefined, l: l.join(',') }) + '\n';
// la liste des mots a changé : tout est relu à partir des nombres gardés, sans rouvrir une seule photo
function preparer(dos) {
  const f = path.join(dos, 'vecteurs.bin'), v = path.join(dos, 'liste'), res = path.join(dos, 'mots.jsonl'); let t = 0; try { t = fs.statSync(f).size; } catch (e) { /* rien encore */ }
  if (t % FICHE) fs.truncateSync(f, t -= t % FICHE); // coupé au milieu d'une fiche
  let avant = ''; try { avant = fs.readFileSync(v, 'utf8'); } catch (e) { /* première fois */ } if (avant === String(mots().v)) return;
  if (t) {
    const h = fs.openSync(f, 'r'), b = Buffer.alloc(FICHE * 500), s = fs.openSync(res + '.neuf', 'w');
    try { for (let n; (n = fs.readSync(h, b, 0, b.length, null)) > 0;) { let o = ''; for (let p = 0; p + FICHE <= n; p += FICHE) o += ligne(b.toString('latin1', p, p + 20), b[p + 20] * 90, etiquettes(new Int8Array(b.buffer, b.byteOffset + p + 24, DIM))); fs.writeSync(s, o); } } finally { fs.closeSync(h); fs.closeSync(s); }
    fs.renameSync(res + '.neuf', res);
  }
  fs.writeFileSync(v, String(mots().v));
}
// les visages passent d'abord : s'ils démarrent, ce programme rend la main tout de suite
const visagesEnCours = (prive) => { try { const e = JSON.parse(fs.readFileSync(path.join(prive, 'visages', 'etat.json'), 'utf8')); return e.etat === 'marche' && Date.now() - e.tic < 3 * 60e3; } catch (e) { return false; } };
// photos, captures et vidéos (leur image) ; ni corbeille, ni deuxième version, ni la vidéo d'une Live Photo
const aRegarder = (o) => !o.z && !o.x && !o.vd && !o.lv;
const TACHE = {
  dossier: 'objets', fichier: 'mots.jsonl', guette: false, cede: visagesEnCours, preparer, choisir: (c) => choisir(c, aRegarder), ouvrir: Regard.ouvrir,
  compte: (l) => { const m = /"l":"([^"]*)"/.exec(l); return m && m[1] ? m[1].split(',').length : 0; }, nombre: (o) => (o.l ? o.l.split(',').length : 0),
  async faire(c, f, id, ro, dos) { const v = await c.nombres(f), b = Buffer.alloc(FICHE); b.write(id.slice(0, 20), 'latin1'); b[20] = (ro || 0) / 90; Buffer.from(v.buffer, v.byteOffset, DIM).copy(b, 24); fs.appendFileSync(path.join(dos, 'vecteurs.bin'), b); return { id, ro, l: etiquettes(v).join(',') }; },
};

// Côté serveur : quels mots, sur quelles photos. Le fichier est lu au fur et à mesure, sans bloquer l'appli.
class Objets {
  constructor(mag) { this.mag = mag; this.f = path.join(mag.prive, TACHE.dossier, TACHE.fichier); this.vider(); }
  vider() { this.p = 0; this.ino = 0; this.m = new Map(); this.reste = ''; this.memo = null; }
  lire() { return (this.enCours = this.enCours || this.suite().finally(() => { this.enCours = null; })); }
  async suite() {
    let h; try { h = await fs.promises.open(this.f, 'r'); } catch (e) { if (e.code === 'ENOENT') { this.vider(); return; } throw e; }
    try {
      const s = await h.stat(); if (s.ino !== this.ino || s.size < this.p) { this.vider(); this.ino = s.ino; } if (s.size === this.p) return;
      const rang = new Map(mots().noms.map((n, i) => [n, i])), b = Buffer.alloc(1 << 18);
      for (;;) {
        const { bytesRead } = await h.read(b, 0, b.length, this.p); if (!bytesRead) break; this.p += bytesRead; const l = (this.reste + b.toString('latin1', 0, bytesRead)).split('\n'); this.reste = l.pop(); // latin1 : un accent coupé entre deux lectures ne se perd pas
        for (const x of l) { const m = /^\{"id":"([0-9a-f]{20})"(?:,"ro":\d+)?,"l":"([^"]*)"\}$/.exec(x); if (m) this.m.set(m[1], m[2] ? String.fromCharCode(...Buffer.from(m[2], 'latin1').toString('utf8').split(',').map((n) => rang.get(n)).filter((n) => n !== undefined)) : ''); }
        await new Promise((r) => setImmediate(r));
      }
      this.memo = null;
    } finally { await h.close(); }
  }
  visibles() { const r = []; for (const [id, l] of this.m) { const i = l && this.mag.items.get(id); if (i && aRegarder(i)) r.push([i, l]); } return r; }
  // tous les mots connus, avec le nombre de photos et la plus récente où il est le plus sûr
  async liste() {
    await this.lire(); if (this.memo && Date.now() - this.memo.t < 60e3) return this.memo.l; const n = mots().tous.map((m) => ({ m, n: 0 }));
    for (const [i, l] of this.visibles()) for (let k = 0; k < l.length; k++) { const o = n[l.charCodeAt(k)]; o.n++; const s = (k === 0 ? 1e15 : 0) + i.t; if (!(o.s >= s)) { o.s = s; o.c = i.id; } }
    n.forEach((o) => { delete o.s; }); n.push(...situations().tous.map((m) => ({ m, s: 1 }))); this.memo = { t: Date.now(), l: n }; return n;
  }
  // les photos d'une situation, la plus ressemblante d'abord ; « fort » : combien sont assez sûres pour le mot seul. Une recherche à la fois, les dernières gardées en mémoire
  // « plus » : aussi celles qui y ressemblent un peu, pour un prénom qui n'a sinon aucun résultat
  proches(mot, plus) {
    const k = situations().tous.findIndex((m) => m[0] === mot); if (k < 0) return Promise.resolve(null); this.vus = this.vus || new Map();
    return (this.tour = (this.tour || Promise.resolve()).catch(() => {}).then(async () => {
      const f = path.join(this.mag.prive, TACHE.dossier, 'vecteurs.bin'); let h; try { h = await fs.promises.open(f, 'r'); } catch (e) { if (e.code === 'ENOENT') return { ids: [], fort: 0 }; throw e; }
      try {
        const t = (await h.stat()).size, v = this.vus.get(mot); if (v && v.t === t) return this.rendre(v, plus); const w = situations().W[k], b = Buffer.alloc(FICHE * 400), n = new Map();
        for (let p = 0; ;) {
          let q = 0; while (q < b.length) { const { bytesRead } = await h.read(b, q, b.length - q, p + q); if (!bytesRead) break; q += bytesRead; } if (q < FICHE) break; p += q;
          for (let a = 0; a + FICHE <= q; a += FICHE) { let s = 0, l = 0; const d = new Int8Array(b.buffer, b.byteOffset + a + 24, DIM); for (let i = 0; i < DIM; i++) { const x = d[i]; s += x * w[i]; l += x * x; } n.set(b.toString('latin1', a, a + 20), s / (Math.sqrt(l) || 1)); }
          await new Promise((r) => setImmediate(r)); // l'appli répond entre deux paquets
        }
        let m = 0, e = 0; for (const x of n.values()) m += x; m /= n.size || 1; for (const x of n.values()) e += (x - m) ** 2; e = Math.sqrt(e / (n.size || 1)) || 1; const l = []; for (const [id, x] of n) { const z = (x - m) / e; if (z >= PEUT) l.push([id, z]); } l.sort((x, y) => y[1] - x[1]);
        this.vus.delete(mot); this.vus.set(mot, { t, l }); if (this.vus.size > 15) this.vus.delete(this.vus.keys().next().value); return this.rendre({ l }, plus);
      } finally { await h.close(); }
    }));
  }
  rendre({ l }, plus) { const g = l.filter(([id]) => { const i = this.mag.items.get(id); return i && aRegarder(i); }); const r = { ids: g.filter((x) => x[1] >= LARGE).map((x) => x[0]), fort: g.filter((x) => x[1] >= FORT).length }; if (plus) r.plus = g.slice(r.ids.length).map((x) => x[0]); return r; }
  async ids(mot) { await this.lire(); const k = mots().noms.indexOf(mot); return k < 0 ? null : this.visibles().filter((x) => x[1].includes(String.fromCharCode(k))).map((x) => x[0].id); }
}
module.exports = { Objets, Regard, TACHE, mots, situations, etiquettes, petits, aRegarder, FICHE };

if (require.main === module) lancer(TACHE, 'Photos');
