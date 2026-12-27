// Reconnaissance des personnes : cherche les visages de toutes les photos, jour et nuit, quand la Freebox est tranquille, en plusieurs fois. Le serveur les regroupe ensuite (personnes.js).
// Programme à part, lancé par le système (synchrophotos-visages.timer), avec sa propre limite de mémoire et sans aucun accès au réseau : rien ne sort de la maison.
// Il s'arrête de lui-même si les caméras ou la mémoire en souffrent, et attend quand SynchroPhotos range ou reçoit des photos. Il reprend où il en était au passage suivant.
// Modèles : YuNet (visages, licence MIT) et SFace (reconnaissance, Apache 2.0), du dépôt opencv_zoo. Moteur : onnxruntime (MIT).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process'), { coder } = require('./personnes');
const QUOTA = 0.8, DELAI = 2 * 3600e3, ESSAIS = 12; // part du processeur accordée (la même que CPUQuota dans installer.sh) ; après une coupure, on attend deux heures ; au bout de douze de suite, on abandonne
const COTE = 640, LU = 1280, SEUIL = 0.8, N = 112;
// place des yeux, du nez et de la bouche dans un visage remis droit
const REF = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

function lirePpm(b) {
  let p = 0; const v = [];
  while (v.length < 4) { while (b[p] <= 32) p++; if (b[p] === 35) { while (b[p] !== 10) p++; continue; } let s = ''; while (b[p] > 32) s += String.fromCharCode(b[p++]); v.push(s); }
  return { w: +v[1], h: +v[2], c: v[0] === 'P5' ? 1 : 3, d: b.subarray(p + 1) };
}
// un point de l'image, entre quatre pixels ; « ordre » : place du rouge, du vert et du bleu dans la sortie
function point(im, x, y, ordre, sortie, k, plan) {
  const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, { w, h, c, d } = im;
  for (let q = 0; q < 3; q++) {
    const g = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : d[(j * w + i) * c + (c === 1 ? 0 : q)]);
    sortie[ordre[q] * plan + k] = (g(X, Y) * (1 - a) + g(X + 1, Y) * a) * (1 - b) + (g(X, Y + 1) * (1 - a) + g(X + 1, Y + 1) * a) * b;
  }
}
// rotation, taille et déplacement qui amènent les cinq repères d'un visage sur REF ; rend le chemin inverse
function redresser(p) {
  let mx = 0, my = 0, rx = 0, ry = 0, a = 0, b = 0, n = 0;
  for (let i = 0; i < 5; i++) { mx += p[i][0] / 5; my += p[i][1] / 5; rx += REF[i][0] / 5; ry += REF[i][1] / 5; }
  for (let i = 0; i < 5; i++) { const x = p[i][0] - mx, y = p[i][1] - my, u = REF[i][0] - rx, v = REF[i][1] - ry; a += u * x + v * y; b += u * y - v * x; n += u * u + v * v; }
  a /= n; b /= n; return (u, v) => [a * (u - rx) - b * (v - ry) + mx, b * (u - rx) + a * (v - ry) + my];
}
function trier(F) { // un seul cadre par visage
  const K = []; F.sort((a, b) => b.s - a.s);
  for (const g of F) if (K.every((q) => { const l = Math.max(0, Math.min(g.x + g.w, q.x + q.w) - Math.max(g.x, q.x)), h = Math.max(0, Math.min(g.y + g.h, q.y + q.h) - Math.max(g.y, q.y)), I = l * h; return I / (g.w * g.h + q.w * q.h - I) < 0.3; })) K.push(g);
  return K;
}

class Chercheur {
  static async ouvrir(moteur) {
    const c = new Chercheur(), ort = c.ort = require(path.join(moteur, 'node_modules', 'onnxruntime-node')); ort.env.logLevel = 'error';
    const o = { intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, logSeverityLevel: 3 };
    c.det = await ort.InferenceSession.create(path.join(moteur, 'yunet.onnx'), o); c.rec = await ort.InferenceSession.create(path.join(moteur, 'sface.onnx'), o);
    return c;
  }
  async lire(f) {
    const t = path.join(os.tmpdir(), 'visage-' + process.pid + '.ppm');
    try {
      await new Promise((ok, ko) => execFile('vipsthumbnail', [f, '--vips-concurrency=1', '-s', LU + 'x' + LU + '>', '-o', t], { timeout: 120000 }, (e) => (e ? ko(new Error('image illisible')) : ok())));
      return lirePpm(fs.readFileSync(t));
    } finally { fs.rmSync(t, { force: true }); }
  }
  async visages(f) {
    const im = await this.lire(f), e = Math.min(1, COTE / Math.max(im.w, im.h)), A = new Float32Array(3 * COTE * COTE), F = [];
    for (let y = 0; y < Math.floor(im.h * e); y++) for (let x = 0; x < Math.floor(im.w * e); x++) point(im, (x + 0.5) / e - 0.5, (y + 0.5) / e - 0.5, [2, 1, 0], A, y * COTE + x, COTE * COTE);
    const r = await this.det.run({ [this.det.inputNames[0]]: new this.ort.Tensor('float32', A, [1, 3, COTE, COTE]) }), borne = (x) => Math.min(1, Math.max(0, x));
    for (const s of [8, 16, 32]) {
      const c = r['cls_' + s].data, o = r['obj_' + s].data, b = r['bbox_' + s].data, k = r['kps_' + s].data, W = COTE / s;
      for (let i = 0; i < W * W; i++) {
        const sc = Math.sqrt(borne(c[i]) * borne(o[i])); if (sc < SEUIL) continue;
        const X = i % W, Y = Math.floor(i / W), w = Math.exp(b[i * 4 + 2]) * s, h = Math.exp(b[i * 4 + 3]) * s;
        F.push({ s: sc, x: ((X + b[i * 4]) * s - w / 2) / e, y: ((Y + b[i * 4 + 1]) * s - h / 2) / e, w: w / e, h: h / e, p: [0, 1, 2, 3, 4].map((q) => [(X + k[i * 10 + q * 2]) * s / e, (Y + k[i * 10 + q * 2 + 1]) * s / e]) });
      }
    }
    const l = [];
    for (const g of trier(F)) {
      const de = redresser(g.p), X = new Float32Array(3 * N * N); for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) { const [x, y] = de(u, v); point(im, x, y, [0, 1, 2], X, v * N + u, N * N); }
      const q = await this.rec.run({ [this.rec.inputNames[0]]: new this.ort.Tensor('float32', X, [1, 3, N, N]) }), d = Array.from(q[this.rec.outputNames[0]].data), n = Math.hypot(...d);
      l.push({ s: +g.s.toFixed(2), b: [g.x / im.w, g.y / im.h, g.w / im.w, g.h / im.h].map((z) => +z.toFixed(4)), c: Math.round(Math.min(g.w, g.h)), v: d.map((z) => +(z / n).toFixed(4)) });
    }
    return l;
  }
}

// ---------- Ce que l'on surveille ----------
const PLEIN = 'Mémoire presque pleine : ';
const lisible = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
// un gros fichier, ligne par ligne, par morceaux : lu d'un coup, il prenait des dizaines de Mo pour rien. Une dernière ligne sans fin de ligne est rendue aussi.
function lignes(f, voir) {
  let h; try { h = fs.openSync(f, 'r'); } catch (e) { return; }
  try { const b = Buffer.alloc(1 << 18); let r = Buffer.alloc(0); for (let n; (n = fs.readSync(h, b, 0, b.length, null)) > 0;) { const m = Buffer.concat([r, b.subarray(0, n)]); let p = 0; for (let q; (q = m.indexOf(10, p)) >= 0; p = q + 1) voir(m.toString('utf8', p, q)); r = Buffer.from(m.subarray(p)); } if (r.length) voir(r.toString('utf8')); } finally { fs.closeSync(h); }
}
const dispo = () => Math.round((+(/MemAvailable:\s+(\d+)/.exec(lisible('/proc/meminfo')) || [])[1] || 0) / 1024); // Mo encore libres dans la machine
const groupe = () => '/sys/fs/cgroup' + ((/^0::(.*)$/m.exec(lisible('/proc/self/cgroup')) || [])[1] || '/introuvable');
const memoire = () => Math.round((+lisible(groupe() + '/memory.peak') || +lisible(groupe() + '/memory.current') || process.memoryUsage().rss) / 1048576);
const processeur = () => { const m = /usage_usec (\d+)/.exec(lisible(groupe() + '/cpu.stat')), u = process.resourceUsage(); return m ? +m[1] / 1000 : (u.userCPUTime + u.systemCPUTime) / 1000; };
function cameras() { // enregistrements en cours
  let n = 0; for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p)) { const c = lisible('/proc/' + p + '/cmdline'); if (/^(\S*\/)?ffmpeg\0/.test(c) && c.includes('segment_atclocktime')) n++; } return n;
}
const dors = (ms) => new Promise((r) => setTimeout(r, ms));

// une photo où chercher des visages : ni vidéo, ni capture d'écran, ni corbeille, ni deuxième version de la même photo
const aVoir = (o) => o.k === 'p' && !o.z && !o.x && !o.vd && !/\.(png|gif)$/i.test(o.n);
// toutes les photos à regarder, la plus récente d'abord (celles de la veille passent donc avant la suite des anciennes)
function choisir(catalogue, voulue = aVoir) {
  const m = new Map(); lignes(catalogue, (l) => { if (!l) return; let o; try { o = JSON.parse(l); } catch (e) { return; } if (o.id) { if (o.m === 1 && voulue(o)) m.set(o.id, [o.t, o.ro ? o.id + '/' + o.ro : o.id]); else m.delete(o.id); } });
  return [...m.values()].sort((a, b) => b[0] - a[0]).map((x) => x[1]); // photo pivotée : « id/90 », à regarder de nouveau dans le bon sens
}
// cadre trouvé dans l'image pivotée, ramené à l'image d'origine (x, y, largeur, hauteur, de 0 à 1)
const redresse = ([x, y, w, h], ro) => (ro === 90 ? [y, 1 - x - w, h, w] : ro === 180 ? [1 - x - w, 1 - y - h, w, h] : ro === 270 ? [1 - y - h, x, h, w] : [x, y, w, h]).map((q) => +q.toFixed(4));
// Le propriétaire a touché « Arrêter » dans l'appli, ou « Reprendre » (l'heure compte : elle annule un abandon)
const consigne = (dos) => { try { return JSON.parse(fs.readFileSync(path.join(dos, 'consigne.json'), 'utf8')); } catch (e) { return {}; } };

// la durée d'une photo suit la part de processeur accordée : après un changement, on repart du temps de calcul mesuré
const rythme = (e) => { if (e.q !== QUOTA) { if (e.cpu) e.ms = Math.round(e.cpu / QUOTA); e.q = QUOTA; } return e; };

// Ce que fait ce programme avec chaque photo. objets.js en a une autre version : tout le reste (attentes, mémoire, caméras, reprise) est commun.
// « guette » : attendre un quart d'heure si la Freebox est occupée ; « cede » : raison de rendre la main tout de suite.
const VISAGES = {
  dossier: 'visages', fichier: 'essai.jsonl', guette: true, cede: () => false, preparer: () => {}, choisir, ouvrir: Chercheur.ouvrir, // « essai.jsonl » : commencé par l'essai du 24/12/2026, la suite s'y ajoute
  compte: (l) => l.split('"b":').length - 1, nombre: (o) => o.f.length,
  faire: async (c, f, id, ro) => ({ id, ro, f: (await c.visages(f)).map((g) => Object.assign(g, { b: redresse(g.b, ro), v: coder(g.v) })) }),
};

async function analyser({ racine, moteur, tache = VISAGES, duree = 4.75 * 3600e3, pause = 30000, minDepart = 300, minMarche = 90, chercheur }) {
  const debut = Date.now(), prive = path.join(racine, '.synchro'), dos = path.join(prive, tache.dossier), etatF = path.join(dos, 'etat.json'), res = path.join(dos, tache.fichier), mini = path.join(prive, 'mini');
  fs.mkdirSync(dos, { recursive: true }); let e = {}; try { e = JSON.parse(fs.readFileSync(etatF, 'utf8')); } catch (x) { /* première nuit */ }
  if (e.v !== 2) e = { v: 2, memoire: e.memoire, ms: e.ms, cpu: e.cpu, soucis: 0, nuits: 0 }; // l'essai sur 100 photos est fini : maintenant, toutes
  const sauver = (o) => { Object.assign(e, o, { tic: Date.now() }); const n = etatF + '.neuf'; fs.writeFileSync(n, JSON.stringify(e)); fs.renameSync(n, etatF); };
  const arreter = (raison) => { sauver({ etat: e.soucis >= ESSAIS ? 'abandon' : 'arret', raison, pause: false }); return e; };
  const serre = (raison) => { e.soucis = Math.max(0, e.soucis - 1); sauver({ etat: 'attente', raison, apres: 0, pause: false }); return e; }; // mémoire prise par autre chose : rien d'anormal, on revient à la prochaine minuterie
  const occupe = () => { try { return Date.now() - fs.statSync(path.join(dos, 'occupe')).mtimeMs < Math.max(50000, pause); } catch (x) { return false; } };
  if (e.essai !== 2) Object.assign(e, { essai: 2, soucis: 0, apres: 0 }); // règles d'attente revues le 26/12/2026 : on repart sans les anciens abandons
  if (tache.cede(prive)) return e;
  for (let k = 0; tache.guette && k < 34 && occupe() && !consigne(dos).arret; k++) await dors(pause); // occupée au moment où la minuterie sonne : on guette le calme un quart d'heure, sans rien charger en mémoire
  const c0 = consigne(dos); if (c0.arret) return e; if (c0.t > (e.repris || 0)) Object.assign(e, { soucis: 0, apres: 0, repris: c0.t }); if (occupe() || e.apres > Date.now()) return e; rythme(e);
  if (e.soucis >= ESSAIS) { sauver({ etat: 'abandon', raison: e.raison || 'Interrompu ' + ESSAIS + ' fois de suite.' }); return e; } // coupé à chaque fois, par exemple par la limite de mémoire
  tache.preparer(dos); const vus = new Set(); let rates = 0, visages = 0, avec = 0;
  lignes(res, (l) => { const m = /^\{"id":"([^"]+)"(?:,"ro":(\d+))?/.exec(l), q = m && (m[2] ? m[1] + '/' + m[2] : m[1]); if (!m || !l.endsWith('}') || vus.has(q)) return; vus.add(Buffer.from(q).toString()); /* une copie : sinon chaque identifiant garde toute sa ligne en mémoire */ if (l.includes('"rate":1')) rates++; const n = tache.compte(l); visages += n; if (n) avec++; });
  const toutes = tache.choisir(path.join(prive, 'catalogue.jsonl')), ids = toutes.filter((id) => !vus.has(id)); let faits = toutes.length - ids.length;
  const bilan = () => ({ total: toutes.length, faits, rates, visages, avec, memoire: Math.max(e.memoire || 0, memoire()) });
  if (!ids.length) { sauver(Object.assign({ etat: 'fini', raison: '', fin: Date.now(), pause: false, soucis: 0, apres: 0 }, bilan())); return e; }
  const image = (id) => path.join(mini, id.slice(0, 2), id.split('/')[0] + '-m.jpg'), cale = () => { sauver(Object.assign({ etat: 'attente', raison: '', pause: false, soucis: 0, apres: 0 }, bilan())); return e; };
  if (!ids.some((id) => fs.existsSync(image(id)))) return cale(); // leurs images d'écran ne sont pas encore faites
  const libre = dispo(); sauver(Object.assign({ etat: 'marche', raison: '', apres: Date.now() + DELAI, nuits: (e.nuits || 0) + 1, soucis: (e.soucis || 0) + 1, libreDepart: libre, libreMin: libre }, bilan()));
  process.once('SIGTERM', () => { e.apres = 0; e.soucis = Math.max(0, e.soucis - 1); arreter('Interrompu.'); process.exit(0); });
  if (libre < minDepart) return serre('La mémoire est prise par autre chose, ' + libre + ' Mo libres sur les ' + minDepart + ' nécessaires.');
  let cam = Infinity; for (let k = 0; k < 3; k++) { cam = Math.min(cam, cameras()); await dors(pause / 15); } sauver({ cameras: cam });
  if (vus.size) fs.appendFileSync(res, '\n'); // après une coupure, repartir sur une ligne propre
  let manque = 0, vu = 0; const garde = () => { // rend une raison d'arrêter, ou rien
    const l = dispo(); if (l < e.libreMin) e.libreMin = l; if (l < minMarche) return PLEIN + l + ' Mo libres.';
    if (Date.now() - vu >= pause) { vu = Date.now(); if (consigne(dos).arret) return 'Arrêté par toi.'; manque = cameras() < cam ? manque + 1 : 0; if (manque >= 5) return 'Une caméra n\'enregistrait plus.'; } return '';
  };
  const finir = (r) => (r.startsWith(PLEIN) ? serre(r) : arreter(r)), trop = () => Date.now() - debut > duree, c = chercheur || await tache.ouvrir(moteur); let n = 0, note = 0;
  for (const id of ids) {
    let r, k = 0; if (tache.cede(prive)) return cale(); while (occupe() && !trop()) { if (tache.cede(prive)) return cale(); if ((r = garde())) return finir(r); if (++k > 20) return cale(); sauver({ pause: true }); await dors(pause); } // occupée depuis dix minutes : on rend la mémoire, la minuterie relancera
    if (trop()) return cale(); // assez pour cette fois
    if ((r = garde())) return finir(r);
    const f = image(id); if (!fs.existsSync(f)) continue; // son image d'écran n'est pas encore faite : une autre fois
    const t = Date.now(), u = processeur(); const [nu, r0] = id.split('/'), ro = +r0 || undefined, d = ro && path.join(os.tmpdir(), 'visage-' + process.pid + '-d.jpg'); let o;
    try { if (ro) await new Promise((ok, ko) => execFile('vips', ['rot', f, d + '[Q=90]', 'd' + ro], { timeout: 120000 }, (x) => (x ? ko(new Error('image illisible')) : ok()))); o = await tache.faire(c, d || f, nu, ro, dos); } catch (x) { o = { id: nu, ro, f: [], rate: 1 }; rates++; } finally { if (d) fs.rmSync(d, { force: true }); }
    fs.appendFileSync(res, JSON.stringify(o) + '\n'); faits++; e.der = Date.now(); const nv = o.rate ? 0 : tache.nombre(o); visages += nv; if (nv) avec++; const p = 1 / Math.min(200, ++n + (e.ms ? 20 : 0)); if (!o.rate) { e.ms = Math.round((e.ms || 0) * (1 - p) + (Date.now() - t) * p); e.cpu = Math.round((e.cpu || 0) * (1 - p) + (processeur() - u) * p); }
    if (Date.now() - note > pause / 6) { note = Date.now(); sauver(Object.assign({ pause: false, soucis: n >= 50 ? 0 : e.soucis, apres: n >= 50 ? 0 : e.apres }, bilan())); }
  }
  sauver(Object.assign({ etat: faits >= toutes.length ? 'fini' : 'attente', fin: Date.now(), pause: false, soucis: 0, apres: 0 }, bilan())); return e;
}
function lancer(tache, nom) {
  const racine = process.env.SP_DOSSIER; if (!racine || !fs.existsSync(path.join(racine, '.synchro', 'disque'))) { console.error('Disque de la Freebox absent.'); process.exit(0); }
  const n = (x) => +process.env[x] || undefined;
  analyser({ racine, tache, moteur: process.env.SP_MOTEUR, duree: n('SP_DUREE_MS'), pause: n('SP_PAUSE_MS'), minDepart: n('SP_MIN_DEPART') }).then((e) => { console.log(nom + ' : ' + e.etat + ', ' + (e.faits || 0) + ' sur ' + (e.total || 0) + (e.raison ? ', ' + e.raison : '')); process.exit(0); })
    .catch((x) => { console.error(nom + ' :', x.message); const f = path.join(racine, '.synchro', tache.dossier, 'etat.json'); try { const e = JSON.parse(fs.readFileSync(f, 'utf8')); e.soucis = (e.soucis || 0) + (e.etat === 'marche' ? 0 : 1); e.apres = Date.now() + DELAI; e.etat = e.soucis >= ESSAIS ? 'abandon' : 'arret'; e.raison = 'Le programme de reconnaissance n\'a pas démarré.'; e.detail = String(x.message).slice(0, 300); e.tic = Date.now(); fs.writeFileSync(f, JSON.stringify(e)); } catch (y) { /* disque absent */ } process.exit(1); });
}
module.exports = { analyser, lancer, redresse, QUOTA, rythme, Chercheur, choisir, aVoir, redresser, trier, lirePpm };
if (require.main === module) lancer(VISAGES, 'Visages');
