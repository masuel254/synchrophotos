// Personnes : regroupe les visages trouvés la nuit par visages.js. Rien ne sort de la maison, et rien n'est modifié dans les photos.
// Un groupe = une personne, ou une partie de ses photos (un enfant qui grandit fait souvent plusieurs groupes) : lui donner le même prénom qu'à un autre les réunit.
// Ce que le propriétaire décide (prénoms, visages retirés, « pas la même personne ») n'est jamais défait par le regroupement automatique.
'use strict';
const fs = require('fs'), fsp = require('fs/promises'), path = require('path'), image = require('./image');
const DIM = 128, ECH = 300, NET = 30; // 128 nombres par visage, gardés sur un octet ; sous 30 points de large, un visage est trop flou pour être comparé
const SEUIL = 0.55, REUNIR = 0.65, PEUT = 0.4; // ressemblance pour entrer dans un groupe, pour réunir deux groupes tout seul, pour poser la question
const MAIN = 900, propre = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const TRANCHE = 12, respire = () => new Promise((r) => setTimeout(r, 12)); // jamais plus de quelques centièmes de seconde d'affilée : les images demandées par l'iPhone passent entre deux tranches
const coder = (v) => Buffer.from(Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * ECH)))).buffer).toString('base64');
const decoder = (v) => { if (typeof v !== 'string') v = coder(v); const b = Buffer.from(v, 'base64'); return new Int8Array(b.buffer, b.byteOffset, b.length); };
const cle = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const cos = (a, b) => { let s = 0; for (let k = 0; k < DIM; k++) s += a[k] * b[k]; return s; };

// largeur et hauteur d'un JPEG, lues dans son en-tête (sans lancer d'outil)
function taille(f) {
  let fd; try { fd = fs.openSync(f, 'r'); const b = Buffer.alloc(65536), n = fs.readSync(fd, b, 0, b.length, 0); for (let p = 2; p + 9 < n && b[p] === 0xff;) { const m = b[p + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(p + 7), b.readUInt16BE(p + 5)]; p += 2 + b.readUInt16BE(p + 2); } } catch (e) { /* absent ou illisible */ } finally { if (fd !== undefined) fs.closeSync(fd); } return [0, 0];
}

class Personnes {
  constructor(mag, minis, { occupe = () => false } = {}) {
    Object.assign(this, { mag, minis, occupe }); this.dos = path.join(mag.prive, 'visages'); this.res = path.join(this.dos, 'essai.jsonl'); this.f = path.join(this.dos, 'personnes.json');
    this.lu = 0; this.lues = new Set(); this.photos = new Map(); this.V = new Int8Array(DIM * 256); this.n = 0; this.w = []; this.g = []; this.p = []; this.groupes = new Map(); this.suite = 1; this.range = {}; this.non = {}; this.actif = false; this.neufs = 0; this.rev = 0; this.file = new Map(); this.avance = []; this.rates = new Set(); this.coupes = null; this.mains = {};
    try { const o = JSON.parse(fs.readFileSync(this.f, 'utf8')); this.suite = o.suite; this.range = o.range; this.non = o.non || {}; for (const g of o.groupes) this.groupes.set(g.id, Object.assign(g, { l: [], s: new Float64Array(DIM) })); this.mains = o.mains || {}; for (const id in this.mains) this.mains[id].forEach((b, r) => { if (b) this.poser(id, r, b); }); }
    catch (e) { if (e.code !== 'ENOENT') { console.error('Personnes illisibles, mises de côté :', e.message); try { fs.renameSync(this.f, this.f + '.' + Date.now()); } catch (x) { /* disque absent */ } } this.groupes.clear(); this.range = {}; this.non = {}; this.mains = {}; this.suite = 1; }
  }
  // photo encore visible : ni corbeille, ni effacée, ni autre version d'une photo
  vive(id) { const i = this.mag.items.get(id); return !!i && !i.z && !i.x && !i.vd; }
  // ---------- Visages montrés du doigt par le propriétaire, que la recherche n'avait pas trouvés ----------
  // « mains » : pour chaque photo, les cadres dans l'ordre (vide : enlevé). Leur numéro commence à 900. Sans les 128 nombres (« sv »), ils comptent pour la personne sans servir à en trouver d'autres.
  place() { if ((this.n + 1) * DIM > this.V.length) { const w = new Int8Array(this.V.length * 2); w.set(this.V); this.V = w; } return this.n++; }
  poser(id, rang, b) {
    const k = this.place(), r = MAIN + rang; this.p[k] = id; this.w[k] = { b, c: 1, s: 1, r, sv: 1 }; this.g[k] = 0; if (!this.photos.has(id)) this.photos.set(id, []); this.photos.get(id).push(k);
    const g = this.groupes.get((this.range[id] || {})[r]); if (g) this.mettre(k, g); return k;
  }
  // il vient d'être trouvé par la recherche au même endroit : il reçoit ses nombres et sert maintenant à reconnaître la personne
  apprendre(k, f) { if (!(f.c >= NET)) return; const v = decoder(f.v), g = this.groupes.get(this.g[k]); if (v.length !== DIM) return; this.V.set(v, k * DIM); delete this.w[k].sv; this.w[k].c = f.c; if (g) { for (let j = 0; j < DIM; j++) g.s[j] += v[j]; g.u = null; g.nf = true; } }
  enlever(k) { const id = this.p[k], r = this.w[k].r; this.oter(k); this.photos.set(id, this.photos.get(id).filter((x) => x !== k)); this.p[k] = null; if (this.range[id]) delete this.range[id][r]; this.mains[id][r - MAIN] = 0; }
  // les visages d'une photo, avec leur personne ; « regardee » : la recherche est déjà passée dessus
  sur(id) {
    const l = (this.photos.get(id) || []).filter((k) => this.g[k]).map((k) => { const g = this.groupes.get(this.g[k]); return { v: this.nommer(k), b: this.w[k].b, main: this.w[k].sv, id: g.id, nom: g.nom || '', cache: g.cache ? 1 : 0, n: this.ids(g).length }; });
    return { visages: l.sort((a, b) => a.b[0] - b.b[0]), regardee: ['', '/90', '/180', '/270'].some((x) => this.lues.has(id + x)) };
  }
  nomme(nom) { return [...this.groupes.values()].find((x) => x.nom && cle(x.nom) === cle(nom)); }
  // un seul visage change de personne ; il ne reviendra pas tout seul dans l'ancienne
  placer(k, brut) {
    const nom = propre(brut); if (!nom) return null; const a = this.groupes.get(this.g[k]); let g = this.nomme(nom); if (g && g === a) return g; if (!g) { g = this.creer(); g.nom = nom; } const c = this.p[k] + ':' + this.w[k].r;
    if (a) { if (a.couv === c) delete a.couv; this.non[c] = [...new Set([...(this.non[c] || []), a.id])]; this.oter(k); } this.non[c] = (this.non[c] || []).filter((x) => x !== g.id); if (!this.non[c].length) delete this.non[c];
    this.mettre(k, g); this.noter(k); this.rev++; this.sauver(); return g;
  }
  ajouterMain(o) {
    const id = String(o.photo), i = this.mag.items.get(id), nom = propre(o.nom), b = (Array.isArray(o.b) ? o.b : []).map(Number); if (!nom || !this.vive(id) || i.k !== 'p' || b.length !== 4 || !b.every((x) => x >= 0 && x <= 1) || b[2] < 0.004 || b[3] < 0.004) return null;
    const x = b[0] + b[2] / 2, y = b[1] + b[3] / 2, la = (this.photos.get(id) || []).find((k) => { const q = this.w[k].b; return x > q[0] && x < q[0] + q[2] && y > q[1] && y < q[1] + q[3]; }); // la recherche l'avait trouvé entre-temps
    let k = la; if (k === undefined) { const l = this.mains[id] = this.mains[id] || []; if (l.length >= 99) return null; l.push(b.map((z) => +z.toFixed(4))); k = this.poser(id, l.length - 1, l[l.length - 1]); } return { g: this.placer(k, nom), v: this.nommer(k), neuf: la === undefined };
  }
  vect(k) { return this.V.subarray(k * DIM, k * DIM + DIM); }
  mettre(k, g) { g.nf = true; this.g[k] = g.id; g.l.push(k); const v = this.vect(k); for (let j = 0; j < DIM; j++) g.s[j] += v[j]; g.u = null; }
  oter(k) { const g = this.groupes.get(this.g[k]); if (!g) return; g.nf = true; g.l = g.l.filter((x) => x !== k); const v = this.vect(k); for (let j = 0; j < DIM; j++) g.s[j] -= v[j]; g.u = null; this.g[k] = 0; if (!g.l.length && !g.nom) this.groupes.delete(g.id); }
  creer() { const g = { id: this.suite++, l: [], s: new Float64Array(DIM) }; this.groupes.set(g.id, g); return g; }
  moyen(g) { if (!g.u) { const n = Math.hypot(...g.s) || 1; g.u = Float32Array.from(g.s, (x) => x / n); } return g.u; }
  ids(g) { const s = new Set(); for (const k of g.l) if (this.vive(this.p[k])) s.add(this.p[k]); return [...s]; }

  // les nouvelles lignes du programme de nuit, par petits morceaux ; une ligne pas encore finie attendra
  async lire() {
    let fh; try { fh = await fsp.open(this.res, 'r'); } catch (e) { if (e.code === 'ENOENT') return 0; throw e; } let n = 0;
    try {
      const b = Buffer.alloc(1 << 20);
      for (;;) {
        const { bytesRead } = await fh.read(b, 0, b.length, this.lu), fin = b.subarray(0, bytesRead).lastIndexOf(10); if (fin < 0) break;
        for (const l of b.toString('utf8', 0, fin).split('\n')) { let o; try { o = JSON.parse(l); } catch (e) { continue; } if (o && o.id && Array.isArray(o.f)) n += this.recevoir(o); }
        this.lu += fin + 1; await respire();
      }
    } finally { await fh.close(); }
    return n;
  }
  recevoir(o) { // une photo pivotée est regardée une seconde fois : seuls les visages pas encore vus s'ajoutent, avec des numéros à part
    const q = o.id + (o.ro ? '/' + o.ro : ''); if (this.lues.has(q)) return 0; this.lues.add(q); if (!this.photos.has(o.id)) this.photos.set(o.id, []);
    const deja = this.photos.get(o.id).slice(), base = (o.ro || 0) / 90 * 100, milieu = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2], dedans = ([x, y], b) => x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + b[3]; let n = 0;
    for (let k = 0; k < o.f.length && k < 100; k++) { const x = deja.find((q) => dedans(milieu(o.f[k].b), this.w[q].b)); if (x === undefined) n += this.ajouter(o.id, base + k, o.f[k]); else if (this.w[x].sv) this.apprendre(x, o.f[k]); } return n;
  }
  ajouter(id, rang, f) {
    if (!(f.c >= NET)) return 0; const v = decoder(f.v); if (v.length !== DIM) return 0;
    const k = this.place(); this.V.set(v, k * DIM); this.p[k] = id; this.w[k] = { b: f.b, c: f.c, s: f.s, r: rang }; this.g[k] = 0; this.photos.get(id).push(k);
    const g = this.groupes.get((this.range[id] || {})[rang]); if (g) this.mettre(k, g); return 1; // déjà rangé avant un redémarrage
  }
  // à qui ressemble ce visage ? la moyenne de ses trois plus proches dans chaque groupe
  proches(k) {
    const v = this.vect(k), id = this.p[k], pris = new Set(this.photos.get(id).map((x) => this.g[x])), non = new Set(this.non[id + ':' + this.w[k].r] || []), r = [];
    for (const g of this.groupes.values()) {
      if (!g.l.length || pris.has(g.id) || non.has(g.id)) continue; let a = -1e9, b = -1e9, c = -1e9, nets = 0; // jamais deux fois la même personne sur une photo
      for (const x of g.l) { if (this.w[x].sv) continue; nets++; let s = 0; const o = x * DIM, V = this.V; for (let j = 0; j < DIM; j++) s += v[j] * V[o + j]; if (s > a) { c = b; b = a; a = s; } else if (s > b) { c = b; b = s; } else if (s > c) c = s; }
      const n = Math.min(3, nets); if (n) r.push([(n === 1 ? a : n === 2 ? (a + b) / 2 : (a + b + c) / 3) / (ECH * ECH), g]);
    }
    return r.sort((x, y) => y[0] - x[0]);
  }
  async tic() {
    if (this.actif) return; this.actif = true;
    try {
      await this.lire(); let t = Date.now(), faits = 0;
      const l = []; for (let k = 0; k < this.n; k++) if (!this.g[k] && this.vive(this.p[k])) l.push(k); l.sort((a, b) => this.w[b].c - this.w[a].c); // les visages les plus nets d'abord
      for (const k of l) { if (this.g[k]) continue; const [m] = this.proches(k); this.mettre(k, m && m[0] >= SEUIL ? m[1] : this.creer()); this.noter(k); faits++; if (Date.now() - t > TRANCHE) { await this.souffler(); t = Date.now(); } }
      if (faits) { await this.reunir(); this.rev++; this.sauver(); }
      if (faits || !this.pret) { this.pret = true; await this.preparer(); }
    } catch (e) { console.error('Personnes :', e.code || e.message); } finally { this.actif = false; }
  }
  async souffler() { await respire(); while (this.occupe()) await new Promise((r) => setTimeout(r, 1000)); }
  noter(k) { const o = this.range[this.p[k]] = this.range[this.p[k]] || {}; o[this.w[k].r] = this.g[k]; }
  // deux groupes qui se ressemblent beaucoup n'en font qu'un, sauf s'ils ont deux prénoms, si on a dit non, ou s'ils sont souvent côte à côte sur les photos
  possible(a, b) { if ((a.nom && b.nom && cle(a.nom) !== cle(b.nom)) || (a.non || []).includes(b.id) || (b.non || []).includes(a.id) || (!!a.cache !== !!b.cache && (a.nom || b.nom))) return false; const s = new Set(a.l.map((k) => this.p[k])); let n = 0; for (const k of b.l) if (s.has(this.p[k])) n++; return n <= Math.min(a.l.length, b.l.length) * 0.05; }
  // Seuls les groupes qui ont changé (« nf ») sont comparés aux autres : le reste l'a déjà été.
  async reunir() {
    for (let tour = 0; tour < 5; tour++) {
      const G = [...this.groupes.values()].filter((g) => g.l.length > 1).sort((a, b) => b.l.length - a.l.length); let t = Date.now(), bouge = false; const neufs = []; G.forEach((g, n) => { if (g.nf) neufs.push(n); g.nf = false; }); const N = new Set(neufs), tous = G.map((g, n) => n);
      for (let x = 0; x < G.length; x++) for (const y of N.has(x) ? tous : neufs) {
        if (y === x || (N.has(x) && N.has(y) && y < x)) continue; const a = G[Math.min(x, y)], b = G[Math.max(x, y)]; if (!this.groupes.has(G[x].id)) break; if (!this.groupes.has(G[y].id)) continue;
        if (cos(this.moyen(a), this.moyen(b)) >= REUNIR && this.possible(a, b)) { this.fondre(a, b); bouge = true; } if (Date.now() - t > TRANCHE) { await this.souffler(); t = Date.now(); }
      }
      if (!bouge) return;
    }
  }
  fondre(a, b) { // b rejoint a ; le prénom et les refus sont gardés
    if (!a.nom && b.nom) a.nom = b.nom; if (!a.couv && b.couv) a.couv = b.couv; if (b.cache && !a.nom) a.cache = 1; // le même inconnu, retrouvé sur d'autres photos : la question n'est pas reposée
    a.non = [...new Set([...(a.non || []), ...(b.non || [])])].filter((x) => x !== a.id && x !== b.id);
    for (const g of this.groupes.values()) if (g.non && g.non.includes(b.id)) g.non = [...new Set(g.non.map((x) => (x === b.id ? a.id : x)))].filter((x) => x !== g.id);
    for (const c in this.non) if (this.non[c].includes(b.id)) this.non[c] = this.non[c].map((x) => (x === b.id ? a.id : x));
    for (const k of b.l) { this.mettre(k, a); this.noter(k); } this.groupes.delete(b.id);
  }
  sauver() {
    clearTimeout(this.ts); this.ts = setTimeout(() => this.ecrire(true), 1500);
  }
  // « plusTard » : l'écriture se fait sans faire attendre les images ; une écriture plus récente la remplace
  ecrire(plusTard) {
    clearTimeout(this.ts); this.ts = null; if (!fs.existsSync(path.join(this.mag.prive, 'disque'))) return;
    const o = { suite: this.suite, groupes: [...this.groupes.values()].map((g) => ({ id: g.id, nom: g.nom, cache: g.cache, non: g.non && g.non.length ? g.non : undefined, couv: g.couv })), mains: this.mains, non: this.non, range: this.range }, n = this.f + '.neuf', no = this.no = (this.no || 0) + 1;
    if (plusTard) { this.ecrit = true; const m = this.f + '.neuf' + no; return (async () => { try { await fsp.mkdir(this.dos, { recursive: true }); await fsp.writeFile(m, JSON.stringify(o), { mode: 0o600 }); if (this.no === no) fs.renameSync(m, this.f); else await fsp.rm(m, { force: true }); } catch (e) { console.error('Personnes non enregistrées :', e.code || e.message); } finally { if (this.no === no) this.ecrit = false; } })(); }
    try { fs.mkdirSync(this.dos, { recursive: true }); fs.writeFileSync(n, JSON.stringify(o), { mode: 0o600 }); fs.renameSync(n, this.f); } catch (e) { console.error('Personnes non enregistrées :', e.code || e.message); }
  }

  // ---------- Pour l'appli ----------
  tete(g) { // le visage qui représente le groupe : choisi, sinon net et proche des autres
    const T = g.tt; if (T && T.u && T.u === g.u && T.c === g.couv && this.vive(this.p[T.k])) return this.nommer(T.k); // déjà choisi, rien n'a changé
    const l = g.l.filter((k) => this.vive(this.p[k])); if (!l.length) return null; const c = g.couv ? l.find((k) => this.p[k] + ':' + this.w[k].r === g.couv) : undefined; const u = this.moyen(g); if (c !== undefined) { g.tt = { u, c: g.couv, k: c }; return this.nommer(c); }
    let m = l[0], v = -1; for (const k of l) { const s = cos(this.vect(k), u) / ECH + Math.min(this.w[k].c, 160) / 400; if (s > v) { v = s; m = k; } } g.tt = { u, c: g.couv, k: m }; return this.nommer(m);
  }
  nommer(k) { return this.p[k] + '-' + this.w[k].r; }
  vue(g) { const l = this.ids(g); return { id: g.id, nom: g.nom || '', cache: g.cache ? 1 : 0, n: l.length, tete: this.tete(g) }; }
  liste() {
    const l = [], seuls = []; let visages = 0; for (const g of this.groupes.values()) { const v = this.vue(g); if (!v.n) continue; visages += v.n; if (v.n > 1 || v.nom || v.cache) l.push(v); else seuls.push(v); }
    l.sort((a, b) => (b.nom ? 1 : 0) - (a.nom ? 1 : 0) || b.n - a.n); return { rev: this.rev, groupes: l, seuls: seuls.slice(0, 400), nSeuls: seuls.length, visages, photos: this.photos.size, range: this.actif };
  }
  un(id, visage) {
    const g = this.chez(id, visage); if (!g) return null; const l = g.l.filter((k) => this.vive(this.p[k])), proches = [];
    if (l.length) for (const h of this.groupes.values()) { if (h === g || !h.l.length || h.cache) continue; const s = cos(this.moyen(g), this.moyen(h)); if (s >= PEUT) proches.push([s + (h.nom && !g.nom ? 1 : 0), h]); } // une personne déjà nommée est proposée en premier
    const bons = []; for (const [, h] of proches.sort((a, b) => b[0] - a[0]).slice(0, 40)) if (bons.length < 6 && this.possible(g, h) && this.ids(h).length) bons.push(h);
    return Object.assign(this.vue(g), { visages: l.map((k) => ({ id: this.p[k], v: this.nommer(k) })), proches: bons.map((h) => this.vue(h)), connus: g.nom ? undefined : this.connus(g) });
  }
  // les personnes déjà nommées, à toucher pour ranger ce visage (l'appli les classe par ordre alphabétique)
  connus(g) {
    const l = []; for (const h of this.groupes.values()) if (h !== g && h.nom && !h.cache && h.l.length && !(g.non || []).includes(h.id) && !(h.non || []).includes(g.id)) { const v = this.vue(h); if (v.n) l.push(v); }
    return l;
  }
  visage(nom) { const m = /^([0-9a-f]{20})-([0-9]{1,3})$/.exec(nom), l = m && this.photos.get(m[1]); return l ? l.find((k) => this.w[k].r === +m[2]) : undefined; }
  // un groupe a pu rejoindre un autre pendant que sa page était ouverte : un de ses visages dit où il est maintenant
  chez(id, visage) { const g = this.groupes.get(+id); if (g || !visage) return g; const k = this.visage(String(visage)); return k === undefined ? undefined : this.groupes.get(this.g[k]); }
  // La réponse vaut pour les visages que l'on avait sous les yeux (« vus »), jamais pour ceux qui les ont rejoints sous un autre prénom.
  vise(o) {
    const g = this.groupes.get(+o.id), avant = cle(o.etait || ''); if (g && (o.etait === undefined || cle(g.nom || '') === avant)) return { g };
    if (!Array.isArray(o.vus)) return { g: g || (Array.isArray(o.visages) ? this.chez(0, o.visages[0]) : undefined) };
    const l = o.vus.slice(0, 5000).map((x) => this.visage(String(x))).filter((k) => k !== undefined), ou = [...new Set(l.map((k) => this.g[k]))], d = ou.length === 1 ? this.groupes.get(ou[0]) : undefined; if (!l.length) return {};
    if (d && ((o.action === 'reunir' && d === this.chez(o.avec, o.avecV)) || (o.action === 'nom' && d.nom && cle(d.nom) === cle(o.nom || '')))) return { g: d, deja: true }; // déjà rangé tout seul au bon endroit
    if (d && cle(d.nom || '') === avant) return { g: d };
    const r = this.creer(); for (const k of l) { const a = this.groupes.get(this.g[k]); if (a && a.couv === this.p[k] + ':' + this.w[k].r) delete a.couv; this.oter(k); this.mettre(k, r); this.noter(k); } return { g: r };
  }
  agir(o) {
    if (o.action === 'placer') { const k = this.visage(String(o.visage)); return k === undefined ? null : this.placer(k, o.nom); }
    const { g, deja } = this.vise(o); if (!g) return null; if (deja) return g; let r = g;
    if (o.action === 'nom') { // le même prénom qu'un autre groupe : c'est la même personne
      const nom = propre(o.nom); if (!nom) delete g.nom; else { const h = [...this.groupes.values()].find((x) => x !== g && x.nom && cle(x.nom) === cle(nom)); if (h) { this.fondre(h, g); r = h; } else { if (!g.nom) delete g.cache; g.nom = nom; } } // un inconnu à qui l'on donne un prénom redevient visible
    } else if (o.action === 'reunir') { const h = this.chez(o.avec, o.avecV); if (!h || (g.nom && h.nom && h !== g && cle(g.nom) !== cle(h.nom))) return null; if (h === g) return g; if (h.nom && !g.nom) { this.fondre(h, g); r = h; } else this.fondre(g, h); }
    else if (o.action === 'differents') { const h = this.chez(o.avec, o.avecV); if (!h || h === g) return null; if (o.annuler) [[g, h], [h, g]].forEach(([a, b]) => { a.non = (a.non || []).filter((x) => x !== b.id); a.nf = true; }); else g.non = [...new Set([...(g.non || []), h.id])]; }
    else if (o.action === 'detacher') { // « Annuler » juste après une réunion : ces visages reforment leur groupe
      const l = (Array.isArray(o.visages) ? o.visages : []).slice(0, 50000).map((x) => this.visage(String(x))).filter((k) => k !== undefined && this.g[k] === g.id); if (!l.length || l.length >= g.l.length) return null;
      r = this.creer(); for (const k of l) { if (g.couv === this.p[k] + ':' + this.w[k].r) g.couv = undefined; this.oter(k); this.mettre(k, r); this.noter(k); }
    } else if (o.action === 'retirer') { // « ce n'est pas cette personne » : chaque visage repart dans son propre groupe, et ne revient jamais dans celui-ci
      for (const x of (Array.isArray(o.visages) ? o.visages : []).slice(0, 2000)) { const k = this.visage(String(x)); if (k === undefined || this.g[k] !== g.id) continue; const c = this.p[k] + ':' + this.w[k].r; if (g.couv === c) delete g.couv; if (this.w[k].sv) { this.enlever(k); continue; } this.non[c] = [...new Set([...(this.non[c] || []), g.id])]; this.oter(k); const [m] = this.proches(k); this.mettre(k, m && m[0] >= SEUIL ? m[1] : this.creer()); this.noter(k); }
    } else if (o.action === 'cacher') { if (o.cache) g.cache = 1; else delete g.cache; }
    else if (o.action === 'couverture') { const k = this.visage(String(o.visage)); if (k === undefined || this.g[k] !== g.id) return null; g.couv = this.p[k] + ':' + this.w[k].r; }
    else return null;
    this.rev++; this.sauver(); return this.groupes.has(r.id) ? r : null;
  }
  // Le visage découpé dans l'image d'écran, gardé pour la fois suivante. Un seul découpage à la fois : la dernière demande passe devant,
  // celles d'une page déjà quittée sont oubliées, et les visages que l'appli va montrer sont préparés d'avance quand la file est vide.
  chemin(nom) { return path.join(this.dos, 'tetes', nom.slice(0, 2), nom + '.jpg'); }
  decoupe(nom, parti) {
    const k = this.visage(nom), f = this.chemin(nom); if (k === undefined) return Promise.resolve(null); if (this.coupes ? this.coupes.has(nom) : image.plein(f)) return Promise.resolve(f);
    return new Promise((ok) => {
      const d = this.file.get(nom) || { k, f, l: [] }; this.file.delete(nom); this.file.set(nom, d); d.l.push(ok); // remise en fin de file, d'où l'on sert
      if (this.reveil) this.reveil(); if (parti) parti(() => { d.l = d.l.filter((x) => x !== ok); if (!d.l.length && this.file.get(nom) === d) this.file.delete(nom); ok(null); }); this.servir();
    });
  }
  async servir() {
    if (this.sert) return; this.sert = true;
    try {
      for (;;) {
        const nom = [...this.file.keys()].pop();
        if (nom) { const d = this.file.get(nom); this.file.delete(nom); const bon = await this.couper(d.k, d.f).catch(() => false); if (bon && this.coupes) this.coupes.add(nom); d.l.forEach((ok) => ok(bon ? d.f : null)); continue; }
        const v = this.avance.shift(); if (!v) break; if (this.coupes.has(v) || this.rates.has(v)) continue; const k = this.visage(v); if (k === undefined) continue;
        if (this.occupe()) { this.avance.unshift(v); await new Promise((r) => { this.reveil = r; setTimeout(r, 2000); }); continue; } if (await this.couper(k, this.chemin(v)).catch(() => false)) this.coupes.add(v); else this.rates.add(v); await new Promise((r) => setTimeout(r, 50));
      }
    } finally { this.sert = false; }
  }
  // Les visages déjà découpés, lus une seule fois, dossier par dossier. Demander chacun au disque de la Freebox arrêtait tout le serveur pendant ce temps, chaque minute.
  async inventaire() {
    const s = new Set(), d = path.join(this.dos, 'tetes'); let l = []; try { l = await fsp.readdir(d); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const x of l) for (const n of await fsp.readdir(path.join(d, x)).catch(() => [])) if (/^[0-9a-f]{20}-[0-9]{1,3}\.jpg$/.test(n)) s.add(n.slice(0, -4)); this.coupes = s;
  }
  async preparer() { // les portraits des groupes d'abord, puis les premiers visages de chaque page
    if (!this.coupes) await this.inventaire(); const l = [], tm = (k) => (this.mag.items.get(this.p[k]) || {}).t || 0, s = new Set(); let t = Date.now();
    for (const g of [...this.groupes.values()]) {
      const v = g.l.filter((k) => this.vive(this.p[k])); if (!v.length) continue; const seul = v.length < 2 && !g.nom && !g.cache; // un visage vu une seule fois n'a que son portrait
      l.push({ nom: g.nom ? 1 : 0, n: v.length, tete: this.tete(g), v: seul ? [] : v.map((k) => [tm(k), k]).sort((a, b) => b[0] - a[0]).slice(0, 60).map((x) => this.nommer(x[1])) });
      if (Date.now() - t > TRANCHE) { await this.souffler(); t = Date.now(); }
    }
    l.sort((a, b) => b.nom - a.nom || b.n - a.n); l.forEach((g) => s.add(g.tete)); l.forEach((g) => g.v.forEach((x) => s.add(x)));
    this.avance = [...s].filter((v) => v && !this.rates.has(v) && !this.coupes.has(v)); this.servir();
  }
  async couper(k, f) {
    const i = this.mag.items.get(this.p[k]); if (!i || i.z) return false; if (i.mp) await this.minis.grande(i).catch(() => {});
    const src = this.mag.miniature(i.id, 'm'), [W, H] = taille(src); if (!W || !H) return false;
    const [x, y, w, h] = this.w[k].b, c = Math.max(8, Math.min(W, H, Math.round(Math.max(w * W, h * H) * 1.5))), g = (m, M) => Math.max(0, Math.min(M - c, Math.round(m - c / 2))), t = path.join(this.mag.tmp, 'tete-' + this.nommer(k));
    try {
      if ((await image.lancer('vips', ['crop', src, t + '-a.jpg[Q=82,strip]', String(g((x + w / 2) * W, W)), String(g((y + h / 2) * H, H)), String(c), String(c)])) === null) return false; let p = t + '-a.jpg';
      if (c > 320 && (await image.lancer('vipsthumbnail', [p, '-s', '240x240', '-o', t + '-b.jpg[Q=80,strip]'])) !== null && image.plein(t + '-b.jpg')) p = t + '-b.jpg';
      if (!image.plein(p)) return false; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(p, f + '.neuf'); fs.renameSync(f + '.neuf', f); return true;
    } finally { fs.rmSync(t + '-a.jpg', { force: true }); fs.rmSync(t + '-b.jpg', { force: true }); }
  }
}
module.exports = { Personnes, coder, decoder };
