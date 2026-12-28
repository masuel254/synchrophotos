// SynchroPhotos : petit serveur installé à la maison, à côté du disque de la Freebox. Aucun module à installer (Node 18 ou plus).
// Caddy fait le HTTPS devant. Rien n'est lisible sans mot de passe, sauf l'appli elle-même (vide).
'use strict';
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = 8; // lectures du disque en même temps : un travail de fond ne doit pas occuper toutes les places
const http = require('http'), fs = require('fs'), fsp = require('fs/promises'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { Magasin } = require('./magasin'), { Minis } = require('./minis'), { Takeout } = require('./takeout'), { Comparer } = require('./comparer'), { Reprise } = require('./reprise'), { Suivi } = require('./suivi'), { Preuve } = require('./preuve'), { Paquet } = require('./paquet'), { Depot } = require('./depot'), { Maj, CALME } = require('./maj'), meta = require('./meta');

const RACINE = process.env.SP_DOSSIER, PORT = +process.env.SP_PORT || 8091, BASE = (process.env.SP_BASE || '/photos').replace(/\/$/, ''), RESERVE = (+process.env.SP_RESERVE_GO || 50) * 1e9;
const ADRESSE = process.env.SP_ADRESSE || '', APPLI = [path.join(__dirname, '..', 'appli'), path.join(__dirname, '..', 'docs')].find((d) => fs.existsSync(d)) || '', MAX = 60e9;
if (!RACINE || !fs.existsSync(path.join(RACINE, '.synchro', 'disque'))) { console.error('Disque de la Freebox absent : on attend.'); process.exit(1); } // jamais d'écriture à côté du disque
const ORIGINE = process.env.SP_ORIGINE || '', LIEN = process.env.SP_LIEN || ''; // l'appli publiée sur GitHub : seule autre page autorisée à parler à ce serveur
const mag = new Magasin(RACINE), minis = new Minis(mag), imp = new Takeout(mag, minis, { reserve: RESERVE }), comp = new Comparer(mag, path.join(path.dirname(path.resolve(RACINE)), 'Photos')), suivi = new Suivi(mag.prive), preuve = new Preuve(mag.prive);
minis.regarde = () => Date.now() - lecture.t < 3000; minis.calme = () => suivi.repos() > 20e3; // pendant une copie de l'iPhone, seules les vignettes affichées à l'écran sont faites : le reste ralentirait la copie
const rep = new Reprise(mag, minis, comp, { reserve: RESERVE, occupe: () => suivi.repos() < 60e3 || imp.actif || comp.actif, ecran: () => minis.presse.size > 0 });
const MUET = +process.env.SP_MUET || 3 * 60e3, paquet = mag.paquet = new Paquet(mag, { reserve: RESERVE }), lecture = { n: 0, ms: 0, t: 0 }; // lecture : temps moyen pour servir une vignette
paquet.calme = () => suivi.repos() > 20e3 && Date.now() - lecture.t > 1500 && !minis.file.length && !imp.actif && !rep.actif && !comp.actif && dep.actif !== 'rangement'; // ni copie, ni photos en train de défiler
const dep = new Depot(mag, minis, { reserve: RESERVE, imports: imp.dossier, calme: +process.env.SP_DEPOT_CALME || undefined, occupe: () => suivi.repos() < 60e3 || imp.actif || !!rep.actif || comp.actif, ecran: () => minis.presse.size > 0 });
let visEnCours = false; const ctl = new (require('./controle').Controle)(mag, { occupe: () => suivi.repos() < 60e3 || Date.now() - lecture.t < 5e3 || imp.actif || !!rep.actif || comp.actif || dep.actif === 'rangement' || minis.presse.size > 0 || minis.grandes.length > 0 || visEnCours }); // tous les fichiers relus une fois, au calme, après les images d'écran et la recherche des visages
// Visages (visages.js, un programme à part) : on lui dit d'attendre pendant un envoi, un rangement ou une visite dans l'appli, et on lit son bilan.
const VIS = path.join(mag.prive, 'visages');
// Les images d'écran qui se préparent ne la retiennent pas : après de gros dépôts, il y en a pour des heures, et les deux avancent ensemble.
const retenue = () => (suivi.repos() < 60e3 ? 'des photos arrivent de l\'iPhone' : dep.actif === 'rangement' ? 'un dépôt Google est en train d\'être rangé' : imp.actif ? 'un import est en cours' : rep.actif || comp.actif ? 'l\'ancien dossier est en cours de lecture' : ''); // regarder ses photos ne l'arrête pas : elle est en toute dernière priorité et ne lit qu'une petite image à la fois
setInterval(() => { minis.partage = visEnCours; try { const f = path.join(VIS, 'etat.json'); visEnCours = Date.now() - fs.statSync(f).mtimeMs < 3 * 60e3 && JSON.parse(fs.readFileSync(f, 'utf8')).etat === 'marche'; } catch (e) { visEnCours = false; } if (retenue() && fs.existsSync(VIS)) fs.writeFile(path.join(VIS, 'occupe'), '', () => {}); }, 20e3);
const consigne = (dos) => { try { return JSON.parse(fs.readFileSync(path.join(dos, 'consigne.json'), 'utf8')); } catch (e) { return {}; } };
const { aVoir, rythme } = require('./visages'), { Objets, TACHE, aRegarder } = require('./objets');
const consigner = (dos, arret) => { fs.mkdirSync(dos, { recursive: true }); fs.writeFileSync(path.join(dos, 'consigne.json'), JSON.stringify({ arret: !!arret, t: Date.now() })); };
const pers = new (require('./personnes').Personnes)(mag, minis, { occupe: () => suivi.repos() < 60e3 || Date.now() - lecture.t < 3000 || minis.presse.size > 0 || dep.actif === 'rangement' });
// bilan d'un des deux programmes ; « voulue » : les photos qu'il doit regarder. Le total compte aussi celles arrivées depuis son dernier passage.
const bilanDe = (dos, voulue, cause) => { try { const e = JSON.parse(fs.readFileSync(path.join(dos, 'etat.json'), 'utf8')); delete e.ids; delete e.detail; e.age = Date.now() - (e.tic || 0); e.vu = e.der ? Date.now() - e.der : null; e.stop = !!consigne(dos).arret; e.v = 2; rythme(e); e.faits = e.faits || 0; e.images = 0; e.total = 0; for (const i of mag.items.values()) if (i.m !== 2 && voulue(i)) { e.total++; if (!i.m || i.mp) e.images++; } e.total = Math.max(e.total, e.faits); if (e.etat === 'fini' && e.total > e.faits) e.etat = 'attente'; e.cause = cause(e); return e; }
  catch (e) { return null; } };
const visages = () => bilanDe(VIS, aVoir, retenue);
// Ce qu'il y a sur les photos (objets.js) : même principe, et tout le reste passe avant. Les visages comptent comme finis quand il ne leur manque que quelques photos.
const objets = new Objets(mag), OBJ = path.join(mag.prive, TACHE.dossier);
const avantObjets = () => { let c = retenue(); if (c) return c; if (minis.file.length || minis.grandes.length) return 'la Freebox prépare encore des images'; const v = visages(); if (visEnCours || (v && !v.stop && v.etat !== 'abandon' && v.total - v.faits > 20)) return 'la reconnaissance des personnes passe avant'; c = ctl.resume(); return c.total - c.faits > 20 ? 'le contrôle des fichiers passe avant' : ''; };
const objetsBilan = () => bilanDe(OBJ, aRegarder, avantObjets);
setInterval(() => { if (fs.existsSync(OBJ) && avantObjets()) fs.writeFile(path.join(OBJ, 'occupe'), '', () => {}); }, 20e3).unref();
setInterval(() => { if (!pers.occupe()) pers.tic(); }, 60e3).unref(); // les visages trouvés dans la journée sont regroupés et découpés au calme, avant que l'on ouvre la page
// photos presque identiques : après les vignettes, sans attendre les visages (quelques minutes de travail, une fois)
const semb = new (require('./semblables').Semblables)(mag, { paquet, occupe: () => !!retenue() || !!lis.cours || Date.now() - lecture.t < 3000 || minis.presse.size > 0 || minis.file.length > 0 }); const anciennes = new (require('./anciennes').Anciennes)(mag, { images: (l) => semb.images(l), occupe: () => !!lis.cours || Date.now() - lecture.t < 3000 || minis.presse.size > 0 }); setInterval(() => semb.tic(), +process.env.SP_SEMBLABLES || 60e3).unref();
setTimeout(() => require('./dates').reprendreIphone(mag).catch((e) => console.error('Dates de l\'iPhone :', e.message)), 8000).unref();
const LX = require('./lieux'), noms = new (require('./noms').Noms)(mag, { occupe: () => minis.presse.size > 0 }); setTimeout(() => noms.tic(), +process.env.SP_NOMS || 20e3).unref(); setInterval(() => noms.tic(), 60e3).unref();
const estimes = new (require('./lieux-estimes').LieuxEstimes)(mag, { images: (l) => semb.images(l), occupe: () => !!retenue() || !!lis.cours || semb.actif || Date.now() - lecture.t < 3000 || minis.presse.size > 0 || minis.file.length > 0 }); setInterval(() => estimes.tic(), +process.env.SP_ESTIMES || 90e3).unref(); // lieu des photos WhatsApp
const parJour = new (require('./lieux-jour').LieuxJour)(mag, { dossier: OBJ, occupe: () => !!retenue() || !!lis.cours || semb.actif || estimes.actif || !noms.fini || Date.now() - lecture.t < 3000 || minis.presse.size > 0 || minis.file.length > 0 }); setInterval(() => { if (estimes.fond >= 0) parJour.tic(); }, +process.env.SP_ESTIMES || 120e3).unref(); // puis celui des autres photos, d'après leur journée
// vidéos d'un ancien format : une copie que l'iPhone sait lire, préparée au calme, ou tout de suite si on l'ouvre
const lis = new (require('./lisibles').Lisibles)(mag, { place: (n) => place(n), occupe: () => !!retenue() || minis.presse.size > 0 || minis.file.length > 0 }); setInterval(() => lis.tic(), +process.env.SP_LISIBLES || 60e3).unref(); lis.change = (i) => ctl.relire(i.id);
const ape = new (require('./apercus').Apercus)(mag, { fichier: (i) => (i.vl ? lis.copie(i.id) : mag.chemin(i)), occupe: () => !!lis.cours || !!retenue() || minis.presse.size > 0 });
// la stabilisation d'image (0.1.87 à 0.1.91) a été retirée : ses vidéos à part s'en vont, les originaux et les copies lisibles n'ont jamais changé
{ const l = [...mag.items.values()].filter((i) => i.sb); l.forEach((i) => { delete i.sb; }); if (l.length) mag.ecrire(l, true); for (const f of ['stables', 'stables.json']) fs.rm(path.join(mag.prive, f), { recursive: true, force: true }, () => {}); }
imp.ancien = (nom) => { const a = mag.albumNomme(nom); return a && [...rep.albums.values()].includes(a.id) ? a : null; };

// ---------- Réglages et mot de passe ----------
const REGF = path.join(mag.prive, 'reglages.json'); let R = {}; try { R = JSON.parse(fs.readFileSync(REGF, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const sauverR = () => { const n = REGF + '.neuf'; fs.writeFileSync(n, JSON.stringify(R), { mode: 0o600 }); fs.renameSync(n, REGF); };
const alea = (n) => crypto.randomBytes(n).toString('base64url'), sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const egal = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const scrypt = (m, s) => new Promise((ok, ko) => crypto.scrypt(String(m).normalize('NFKC'), s, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? ko(e) : ok(k.toString('hex')))));
const NOTE = path.join(RACINE, 'OUVRIR SYNCHROPHOTOS.txt'), OUBLI = ['oubli', 'oubli.txt'].map((n) => path.join(RACINE, n));
function preparer() { // premier démarrage, ou mot de passe oublié : un code est posé sur le disque, que seul le propriétaire peut lire
  if (OUBLI.some((f) => fs.existsSync(f))) { [...OUBLI, NOTE].forEach((f) => fs.rmSync(f, { force: true })); delete R.mdp; R.sessions = {}; delete R.code; }
  if (R.mdp) return;
  if (!R.code) { R.code = String(crypto.randomInt(1e7, 1e8)); sauverR(); }
  if (!fs.existsSync(NOTE)) fs.writeFileSync(NOTE, 'SynchroPhotos est installée.\r\n\r\n1. Sur l\'iPhone, ouvre dans Safari : ' + (LIEN ? LIEN + '#f=' + ADRESSE : ADRESSE + BASE + '/') + '\r\n2. Touche Partager, puis « Sur l\'écran d\'accueil ».\r\n3. Ouvre l\'appli et tape ce code : ' + R.code + '\r\n\r\nSi l\'appli demande une adresse : ' + ADRESSE + BASE + '/\r\n\r\nCe fichier disparaît tout seul après la première connexion.\r\n');
}
preparer();
R.sessions = R.sessions || {}; if (!R.cle) { R.cle = alea(24); sauverR(); }
const essais = new Map();
function frein(ip) { const e = essais.get(ip); return e && e.n >= 5 && Date.now() - e.t < Math.min(3600e3, 30e3 * 2 ** (e.n - 5)); }
function rate(ip) { const e = essais.get(ip) || { n: 0 }; e.n++; e.t = Date.now(); essais.set(ip, e); if (essais.size > 5000) essais.clear(); }
const jeton = (req) => { const m = /(?:^|;\s*)sp=([A-Za-z0-9_-]{20,64})/.exec(req.headers.cookie || ''); const x = req.headers['x-jeton']; return m ? sha(m[1]) : /^[A-Za-z0-9_-]{20,64}$/.test(x || '') ? sha(x) : null; };
// Pour les images et vidéos, une clé dans l'adresse qui permet seulement de les voir, liée à la connexion de l'iPhone
if (!R.sel) { R.sel = alea(24); sauverR(); }
const cleVue = (s) => crypto.createHmac('sha256', R.sel).update(s).digest('base64url'), connues = new Map();
function peutVoir(req, u) { if (connecte(req)) return true; const t = u.searchParams.get('t') || ''; if (t.length !== 43) return false; let s = connues.get(t); if (!s) { s = Object.keys(R.sessions).find((x) => egal(cleVue(x), t)); if (!s) return false; connues.set(t, s); } return !!R.sessions[s]; }
function connecte(req) { const j = jeton(req), s = j && R.sessions[j]; if (!s) return false; if (Date.now() - s > 30 * 864e5) { R.sessions[j] = Date.now(); sauverR(); } return true; }
function ouvrirSession(req, res) { const j = alea(32); const l = Object.entries(R.sessions).sort((a, b) => b[1] - a[1]).slice(0, 19); R.sessions = Object.fromEntries(l); R.sessions[sha(j)] = Date.now(); sauverR(); res.setHeader('Set-Cookie', 'sp=' + j + '; Path=' + BASE + '/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict'); return ORIGINE && req.headers.origin === ORIGINE ? { jeton: j, vue: cleVue(sha(j)) } : {}; }

// ---------- Outils HTTP ----------
class Refus extends Error { constructor(code, m) { super(m); this.code = code; } }
const SUR = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex' };
function json(req, res, o, code = 200) {
  let b = Buffer.from(JSON.stringify(o)); const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SUR);
  const fin = () => { h['Content-Length'] = b.length; res.writeHead(code, h); res.end(b); };
  if (b.length > 2000 && /gzip/.test(req.headers['accept-encoding'] || '')) return zlib.gzip(b, { level: 5 }, (e, z) => { if (!e) { b = z; h['Content-Encoding'] = 'gzip'; } fin(); });
  fin();
}
function corps(req, max = 2e6) { return new Promise((ok, ko) => { const c = []; let n = 0; req.on('data', (b) => { n += b.length; if (n > max) { ko(new Refus(413, 'trop gros')); req.destroy(); } else c.push(b); }); req.on('end', () => ok(Buffer.concat(c))); req.on('error', ko); req.on('aborted', () => ko(new Refus(400, 'coupé'))); }); }
async function lireJson(req) { try { const o = JSON.parse((await corps(req)).toString('utf8') || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { if (e instanceof Refus) throw e; throw new Refus(400, 'demande illisible'); } }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.heic': 'image/heic', '.heif': 'image/heif', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.3gp': 'video/3gpp', '.txt': 'text/plain; charset=utf-8' };
// image d'écran coupée par une panne de courant : elle n'a pas sa marque de fin, on la refait (vérifié une fois par image)
const entieres = new Set();
async function finie(f) { let fh; try { fh = await fsp.open(f, 'r'); const { size } = await fh.stat(), b = Buffer.alloc(2); await fh.read(b, 0, 2, Math.max(0, size - 2)); return b[0] === 0xff && b[1] === 0xd9; } catch (e) { return e.code === 'ENOENT'; } finally { if (fh) await fh.close(); } }
function fichier(req, res, f, st, h) {
  h = Object.assign({ 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString() }, SUR, h);
  let a = 0, b = st.size - 1, code = 200; const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2]) && st.size) { if (!m[1]) a = Math.max(0, st.size - +m[2]); else { a = +m[1]; if (m[2]) b = Math.min(+m[2], b); } if (a > b) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); } code = 206; h['Content-Range'] = 'bytes ' + a + '-' + b + '/' + st.size; }
  h['Content-Length'] = st.size ? b - a + 1 : 0; res.writeHead(code, h); if (req.method === 'HEAD' || !st.size) return res.end();
  const s = fs.createReadStream(f, { start: a, end: b, highWaterMark: 1 << 17 }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}

// ---------- Envois (reprise après coupure : on renvoie seulement ce qui manque) ----------
const ENV = path.join(mag.prive, 'envois'); fs.mkdirSync(ENV, { recursive: true });
const occupes = new Set(); let dernierMorceau = 0; // envoi depuis l'appli : une minute de calme suffit, elle sait reprendre
function menage() { // envois abandonnés depuis 7 jours, restes d'une coupure
  try { fs.readdirSync(ENV).forEach((n) => { const f = path.join(ENV, n); if (Date.now() - fs.statSync(f).mtimeMs > 7 * 864e5) fs.rmSync(f, { force: true }); }); fs.readdirSync(mag.tmp).forEach((n) => { const f = path.join(mag.tmp, n); if (Date.now() - fs.statSync(f).mtimeMs > 864e5) fs.rmSync(f, { force: true }); }); } catch (e) { console.error('Ménage :', e.message); }
  for (const i of [...mag.items.values()]) if (i.x && !i.z && Date.now() - i.x > 60 * 864e5) { try { mag.effacer(i); mag.ecrire([i]); } catch (e) { console.error(e.message); } } // corbeille : 60 jours
  lis.purger(); mag.harmoniser(); mag.sauvegarder();
}
const ficheE = (id) => { if (!/^[0-9a-f]{32}$/.test(id)) throw new Refus(404, 'envoi inconnu'); try { return JSON.parse(fs.readFileSync(path.join(ENV, id + '.json'), 'utf8')); } catch (e) { throw new Refus(404, 'envoi inconnu'); } };
const recu = (id) => { try { return fs.statSync(path.join(ENV, id + '.bin')).size; } catch (e) { return 0; } };
function place(n) { if (mag.libre() < n + RESERVE) throw new Refus(507, 'Plus assez de place sur la Freebox.'); }
// Écrit ce qui arrive par paquets de 1 Mo. « mes » reçoit l'empreinte du fichier (inutile de le relire ensuite) et le temps passé sur le disque.
async function ecrireFlux(req, f, pos, max, mes) {
  const fh = await fsp.open(f, pos ? 'r+' : 'w'), h = mes && crypto.createHash('sha256'); let n = pos, q = pos, l = [], disque = 0;
  const vider = async () => { if (n === q) return; const b = l.length > 1 ? Buffer.concat(l) : l[0], t = Date.now(); l = []; if (h) h.update(b); for (let k = 0; k < b.length;) k += (await fh.write(b, k, b.length - k, q + k)).bytesWritten; q += b.length; disque += Date.now() - t; };
  try { try { for await (const b of req) { if (n + b.length > max) throw new Refus(413, 'fichier plus gros que prévu'); l.push(b); n += b.length; if (n - q >= 1 << 20) await vider(); } } finally { await vider(); } } finally { const t = Date.now(); await fh.sync().catch(() => {}); await fh.close(); disque += Date.now() - t; }
  if (mes) { mes.h = h.digest('hex'); mes.disque = disque; } return n;
}
const vue = (i) => (i.z || i.vd ? { id: i.id, z: 1, r: i.r } : { id: i.id, n: i.n, k: i.k, s: i.s, t: i.t, d: i.d, la: i.la, lo: i.lo, v: i.v, c: i.c, vc: i.vc, vp: i.vp, vr: i.vr, nv: i.nv, pa: i.pa, le: i.le, f: i.f, x: i.x, m: i.m, ro: i.ro, re: i.re, vl: i.vl, so: i.so, og: i.og && { x: i.og.x, s: i.og.s }, va: i.va, dn: i.dn, ds: i.ds, lv: i.lv, ap: i.ap, vs: mag.versions.autres(i).map((x) => x.s), r: i.r });
const vueA = (a) => (a.z ? { id: a.id, z: 1, r: a.r } : { id: a.id, nom: a.nom, ids: a.ids, c: a.couv, av: a.av, lb: a.libre, pf: a.pf, re: a.re && a.re.map((x) => ({ id: x.id, nom: x.nom, n: x.ids.length })), r: a.r });
// date envoyée par le raccourci : ISO 8601, ou telle que l'iPhone l'écrit en français (« 22 déc. 2026 à 18:04 », « 22/12/2026 18:04:30 »)
const MOIS = ['janv', 'fév', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
const dateIso = (s) => {
  s = String(s || '').normalize('NFC').toLowerCase(); const utc = (a, m, j, r) => { const h = /(\d{1,2})[:h](\d\d)(?::(\d\d))?/.exec(r); return h ? Date.UTC(+a, m - 1, +j, +h[1], +h[2], +(h[3] || 0)) : null; };
  let m = /^(\d{4})-(\d\d)-(\d\d)[t ](.*)$/.exec(s); if (m) return utc(m[1], +m[2], m[3], m[4]);
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/.exec(s); if (m) return utc(m[3], +m[2], m[1], m[4]);
  m = /(\d{1,2})(?:er)? ([a-zéû]+)\.? (\d{4})(.*)$/.exec(s); const k = m ? MOIS.findIndex((x) => m[2].startsWith(x)) : -1; return k < 0 ? null : utc(m[3], k + 1, m[1], m[4]);
};

// champs « noms » et « dates » envoyés par le raccourci, en JSON ou en formulaire, sans tenir compte des majuscules
function champs(t, type) {
  let e = null; const m = /^multipart\/.*boundary="?([^";]+)/i.exec(type || '');
  if (m) e = t.split('--' + m[1]).map((x) => /name="([^"]+)"[^]*?\r?\n\r?\n([^]*?)\r?\n?$/.exec(x)).filter(Boolean).map((x) => [x[1], x[2]]);
  else try { const o = JSON.parse(t); if (o && typeof o === 'object') e = Object.entries(o); } catch (x) { if (/^[^\n]*noms=/i.test(t)) e = [...new URLSearchParams(t)]; }
  return e && Object.fromEntries(e.map(([k, v]) => [k.trim().toLowerCase(), v]));
}

async function api(req, res, u, p) {
  const M = req.method, ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim(), oui = (o) => json(req, res, Object.assign({ ok: true }, o));
  if (p === 'etat' && M === 'GET') { preparer(); return oui({ configure: !!R.mdp, connecte: connecte(req) }); }

  // raccourci iPhone : une clé à part, qui permet seulement d'envoyer
  if (p === 'raccourci') {
    if (frein(ip)) throw new Refus(429, 'Trop d\'essais, réessaie plus tard.');
    if (!egal(sha(req.headers['x-cle'] || u.searchParams.get('cle') || ''), sha(R.cle))) { rate(ip); if (u.searchParams.has('liste')) suivi.refuser('la clé ne correspond pas'); throw new Refus(401, 'clé refusée'); }
    if (M === 'GET' && u.searchParams.has('liste')) { suivi.refuser('la demande est partie en GET au lieu de POST'); throw new Refus(405, 'méthode POST attendue'); }
    const nom = path.basename(String(req.headers['x-nom'] ? decodeURIComponent(req.headers['x-nom']) : u.searchParams.get('nom') || '')), brut = String(u.searchParams.get('date') || '').trim().slice(0, 60), t = dateIso(brut), trace = t || (/\d/.test(brut) ? brut : undefined);
    if (M === 'GET') { // « deja » ou « envoyer », en texte simple pour le raccourci
      suivi.total(u.searchParams.get('total')); const i = nom && mag.dejaRaccourci(nom, { cle: trace, t, precise: /\d:\d\d:\d\d/.test(brut), rang: suivi.rang(nom + '|' + brut) }); if (nom) { suivi.verifier(nom + '|' + brut, !!i); preuve.demande({ cle: nom + '|' + brut, nom, t, total: +String(u.searchParams.get('total') || '').replace(/[^0-9]/g, '') || 0, la: !!i }); } res.writeHead(200, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, SUR)); return res.end(i ? 'deja' : 'envoyer'); }
    if (M !== 'POST') throw new Refus(405, 'non');
    if (u.searchParams.has('liste')) { // une seule question pour toute la liste : noms et dates, un par ligne. Réponse : les numéros des photos à envoyer (la première est 1), ou « rien »
      const non = (m) => { suivi.refuser(m); return new Refus(400, m); }, o = champs((await corps(req, 8e6)).toString('utf8'), req.headers['content-type']); if (!o) throw non('la liste est arrivée dans un format inconnu');
      const lignes = (x) => (Array.isArray(x) ? x.flat() : String(x || '').split(/\r\n|\r|\n/)).map((y) => String(y).trim()).filter(Boolean), N = lignes(o.noms).map((x) => path.basename(x)), vus = new Map(), env = [], bilan = []; let D = lignes(o.dates).map((x) => x.slice(0, 60));
      if (D.length !== N.length) { const l = String(o.dates || '').match(/\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:?\d\d)?/g) || []; if (l.length === N.length) D = l; } // dates à la suite sur une seule ligne
      if (!N.length || N.length !== D.length) throw non('la liste est arrivée avec ' + N.length + (N.length > 1 ? ' noms' : ' nom') + ' et ' + D.length + (D.length > 1 ? ' dates' : ' date')); // au moindre décalage, on ne devine pas
      N.forEach((nom, k) => { const c = nom + '|' + D[k], rang = (vus.get(c) || 0) + 1, t = dateIso(D[k]); vus.set(c, rang); const la = !!mag.dejaRaccourci(nom, { cle: t || (/\d/.test(D[k]) ? D[k] : undefined), t, precise: /\d:\d\d:\d\d/.test(D[k]), rang }); if (!la) env.push(k + 1); bilan.push({ cle: c, nom, t, la }); }); preuve.liste(bilan);
      suivi.liste(N.length, env.length); derniere('raccourci', false); res.writeHead(200, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, SUR)); return res.end(env.length ? env.join('\n') : 'rien');
    }
    if (/^(application\/json|text\/|multipart\/|application\/x-www-form)/i.test(req.headers['content-type'] || '')) { suivi.refuser('un envoi est arrivé sans fichier photo'); throw new Refus(415, 'un fichier photo est attendu'); } // un texte ne doit jamais être rangé comme une photo
    suivi.debutEnvoi(); let bilan = null; const t0 = Date.now(), mes = {}; try {
    place(+req.headers['content-length'] || 0);
    const tmp = path.join(mag.tmp, 'rac-' + alea(9)), ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase(); let n;
    req.setTimeout(MUET, () => req.destroy(new Error('envoi muet'))); // un iPhone verrouillé en plein envoi peut laisser la connexion ouverte sans plus rien envoyer : tout le reste attendrait
    try { n = await ecrireFlux(req, tmp, 0, MAX, mes); mes.recu = Date.now(); req.setTimeout(0); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    if (req.headers['content-length'] && n !== +req.headers['content-length']) { fs.rmSync(tmp, { force: true }); throw new Refus(400, 'envoi coupé'); }
    const ext = Object.entries({ '.heic': 'image/heic', '.jpg': 'image/jpeg', '.png': 'image/png', '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.gif': 'image/gif' }).find((x) => x[1] === ct);
    const vrai = signature(tmp) || (ext && ext[0]) || ''; let f = nom || 'photo'; if (!meta.type(f)) f += vrai || '.jpg';
    const r = await mag.ranger(tmp, f, { q: 'raccourci', t, rk: trace, h: mes.h }); bilan = r; preuve.recue(nom + '|' + brut); suivi.mesurer(mes.recu - t0 - mes.disque, mes.disque + Date.now() - mes.recu, n); if (!r.item.m) minis.demander(r.item.id); derniere('raccourci', r.nouveau); return oui({ nouveau: r.nouveau });
    } finally { suivi.finEnvoi(bilan); }
  }
  if (M !== 'GET' && M !== 'HEAD' && req.headers['x-sp'] !== '1') throw new Refus(403, 'demande refusée'); // aucune autre page web ne peut agir à notre place

  if (p === 'installer' && M === 'POST') {
    if (frein(ip)) throw new Refus(429, 'Trop d\'essais, réessaie plus tard.');
    const o = await lireJson(req); if (R.mdp) throw new Refus(409, 'SynchroPhotos a déjà un mot de passe.');
    if (!egal(String(o.code || '').replace(/\s/g, ''), R.code)) { rate(ip); throw new Refus(401, 'Ce code n\'est pas le bon.'); }
    if (String(o.motdepasse || '').length < 8) throw new Refus(400, 'Choisis au moins 8 caractères.');
    const s = alea(16), h = await scrypt(o.motdepasse, s); if (R.mdp) throw new Refus(409, 'déjà fait'); R.mdp = { s, h }; delete R.code; const se = ouvrirSession(req, res); fs.rmSync(NOTE, { force: true }); return oui(se);
  }
  if (p === 'connexion' && M === 'POST') {
    if (frein(ip)) throw new Refus(429, 'Trop d\'essais, réessaie dans quelques minutes.');
    const o = await lireJson(req); if (!R.mdp || !egal(await scrypt(o.motdepasse || '', R.mdp.s), R.mdp.h)) { rate(ip); throw new Refus(401, 'Mot de passe incorrect.'); }
    essais.delete(ip); return oui(ouvrirSession(req, res));
  }
  if (!connecte(req)) throw new Refus(401, 'connexion nécessaire');
  let m;
  if (p === 'deconnexion' && M === 'POST') { delete R.sessions[jeton(req)]; sauverR(); return oui(); }
  if (p === 'liste' && M === 'GET') { const d = +u.searchParams.get('depuis') || 0; return oui({ rev: mag.rev, items: [...mag.items.values()].filter((i) => i.r > d).map(vue), albums: [...mag.albums.values()].filter((a) => a.r > d).map(vueA) }); }

  if (p === 'envoi' && M === 'POST') {
    const o = await lireJson(req), taille = +o.taille, zip = /\.zip$/i.test(String(o.nom || '')); if (!zip && !meta.type(String(o.nom || ''))) throw new Refus(415, 'Ce type de fichier n\'est pas géré.'); if (!(taille > 0 && taille <= MAX)) throw new Refus(400, 'taille incorrecte');
    if (zip) { const a = imp.connue(o.nom, taille); if (a) return oui({ deja: a, archive: a }); }
    const d = !zip && mag.connue(o.nom, { taille }); if (d && !d.z) { if (d.x) { const g = [mag.versions.principale(d)]; g.push(...mag.versions.autres(g[0])); g.forEach((i) => mag.sortir(i)); mag.ecrire(g); } return oui({ deja: mag.versions.principale(d).id }); }
    place(taille); const id = sha([o.nom, taille, zip ? 'archive' : o.date].join('|')).slice(0, 32); fs.writeFileSync(path.join(ENV, id + '.json'), JSON.stringify({ nom: String(o.nom), taille, date: +o.date || null })); return oui({ envoi: id, recu: recu(id) });
  }
  if ((m = /^envoi\/([0-9a-f]{32})(\/fin)?$/.exec(p))) {
    const id = m[1], e = ficheE(id), f = path.join(ENV, id + '.bin'); if (occupes.has(id)) throw new Refus(409, 'envoi déjà en cours'); occupes.add(id); dernierMorceau = Date.now();
    try {
      if (M === 'PUT' && !m[2]) { const pos = +u.searchParams.get('pos') || 0, r = recu(id); if (pos !== r) return json(req, res, { ok: false, recu: r }, 409); await ecrireFlux(req, f, pos, e.taille); return oui({ recu: recu(id) }); }
      if (M === 'POST' && m[2]) {
        if (recu(id) !== e.taille) return json(req, res, { ok: false, recu: recu(id) }, 409);
        if (/\.zip$/i.test(e.nom)) { const a = imp.recevoir(f, e.nom); fs.rmSync(path.join(ENV, id + '.json'), { force: true }); return oui({ archive: a }); }
        const r = await mag.ranger(f, e.nom, { q: 'appli', tf: e.date ? meta.murale(e.date) : null, restaurer: true }); fs.rmSync(path.join(ENV, id + '.json'), { force: true });
        if (!r.item.m) setTimeout(() => minis.demander(r.item.id), 20000); // l'iPhone envoie ses miniatures juste après
        derniere('appli', r.nouveau); return oui({ item: vue(r.item), nouveau: r.nouveau });
      }
      throw new Refus(405, 'non');
    } finally { occupes.delete(id); dernierMorceau = Date.now(); }
  }
  if ((m = /^mini\/([0-9a-f]{20})$/.exec(p)) && M === 'PUT') { // deux JPEG faits par l'iPhone : [taille du petit sur 4 octets][petit][grand]
    const i = mag.items.get(m[1]); if (!i || i.z) throw new Refus(404, 'inconnue'); const b = await corps(req, 6e6), n = b.length > 8 ? b.readUInt32BE(0) : 0, a = b.subarray(4, 4 + n), g = b.subarray(4 + n), jpg = (x) => x.length > 200 && x[0] === 0xff && x[1] === 0xd8 && x[2] === 0xff;
    if (!jpg(a) || !jpg(g)) throw new Refus(400, 'miniature illisible'); if (i.m !== 1) { fs.mkdirSync(path.dirname(mag.miniature(i.id, 's')), { recursive: true }); fs.writeFileSync(mag.miniature(i.id, 's'), a); fs.writeFileSync(mag.miniature(i.id, 'm'), g); i.m = 1; mag.ecrire([i]); } return oui();
  }
  if (p === 'photos' && M === 'POST') {
    const o = await lireJson(req), l = (Array.isArray(o.ids) ? o.ids : []).slice(0, 5000).map((x) => mag.items.get(String(x))).filter((i) => i && !i.z && !i.vd), faits = [], F = { favori: (i) => { i.f = 1; }, nonfavori: (i) => { delete i.f; }, corbeille: (i) => mag.jeter(i), restaurer: (i) => mag.sortir(i), effacer: (i) => mag.effacer(i), separer: (i) => { faits.push(...mag.versions.separer(i)); }, lieu: (i) => { if (o.sans) { if (i.le) i.ls = 1; /* refusé : ne sera plus proposé */ LX.CHAMPS.forEach((k) => { delete i[k]; }); } else mag.lieu(i, +o.la, +o.lo, String(o.v || '').slice(0, 100), o.main ? { c: /^[A-Z]{2}$/.test(o.c) ? o.c : '', pa: !!o.pa } : null); }, nommer: (i) => { if (i.la !== undefined) mag.baptiser(i, o.v || '', i.nv ? i.c : ''); }, date: (i) => { i.t = +o.t; delete i.dn; }, legende: (i) => { const d = String(o.ds || '').trim().slice(0, 2000); if (d) i.ds = d; else delete i.ds; }, ancienne: (i) => { if (i.k !== 'p') return; if (o.va === 1 || o.va === 0) i.va = o.va; else delete i.va; }, pivoter: (i) => { if (i.k !== 'p') return; i.ro = ((i.ro || 0) + +o.d) % 360; if (!i.ro) delete i.ro; }, retoucher: (i) => { if (i.k !== 'p') return; if (o.re) i.re = o.re.map(Number); else delete i.re; mag.oublierRetouches(i.id, i.re && i.re.join('_')); }, decaler: (i) => { if (!i.es) i.es = { t: i.t, p: 'deplacee' }; i.t = i.t === require('./meta').SANS_DATE ? +o.t : i.t + +o.d; delete i.dn; } }[o.action];
    if (!Object.hasOwn({ favori: 1, nonfavori: 1, corbeille: 1, restaurer: 1, effacer: 1, separer: 1, lieu: 1, nommer: 1, date: 1, legende: 1, decaler: 1, pivoter: 1, retoucher: 1, ancienne: 1 }, o.action)) throw new Refus(400, 'action inconnue');
    if (o.action === 'lieu' && !o.sans && !(Math.abs(o.la) <= 90 && Math.abs(o.lo) <= 180)) throw new Refus(400, 'position incorrecte'); if (o.action === 'decaler' && (!Number.isFinite(+o.d) || !Number.isFinite(+o.t) || Math.abs(+o.d) > 2e5 * 864e5)) throw new Refus(400, 'date incorrecte'); if (o.action === 'pivoter' && ![90, 180, 270].includes(+o.d)) throw new Refus(400, 'sens incorrect'); if (o.action === 'date' && !Number.isFinite(+o.t)) throw new Refus(400, 'date incorrecte');
    if (o.action === 'retoucher' && o.re && !(Array.isArray(o.re) && o.re.length === 6 && o.re.every(Number.isInteger) && o.re[0] >= 0 && o.re[1] >= 0 && o.re[2] >= 100 && o.re[3] >= 100 && o.re[0] + o.re[2] <= 1e4 && o.re[1] + o.re[3] <= 1e4 && Math.abs(o.re[4]) <= 100 && Math.abs(o.re[5]) <= 100)) throw new Refus(400, 'réglage incorrect');
    let err = null; if (['corbeille', 'restaurer', 'effacer'].includes(o.action)) l.push(...l.flatMap((i) => mag.versions.autres(i))); // les autres versions suivent la photo affichée
    for (const i of l) { try { F(i); faits.push(i); } catch (e) { err = e; } } mag.ecrire(faits); if (o.action === 'separer') faits.forEach((i) => { if (!i.m) minis.demander(i.id); }); if (err) throw err; return oui({ nombre: faits.length });
  }
  if ((m = /^albums(?:\/(a[0-9a-f]{12}))?$/.exec(p)) && M === 'POST') {
    const o = await lireJson(req); let a = m[1] ? mag.albums.get(m[1]) : null; if (m[1] && (!a || a.z)) throw new Refus(404, 'album inconnu'); if (!a) { if (!String(o.nom || '').trim()) throw new Refus(400, 'Donne un nom à l\'album.'); a = mag.album(o.nom); }
    else if (o.reunir) {
      const b = mag.albums.get(String(o.reunir)); if (!b || b.z || b === a) throw new Refus(404, 'L\'autre album n\'existe plus.'); if (a.pf > Date.now() && !['garder', 'stop'].includes(o.lien) && b.ids.some((x) => !a.ids.includes(x))) throw new Refus(409, 'Cet album est partagé par un lien. Recommence pour choisir si le lien continue.');
      if (o.lien === 'stop') part.arreter(a); if (b.pf) part.arreter(b); mag.reunir(a, b); mag.ecrire([a, b]); return oui({ albums: [vueA(a), vueA(b)] });
    } else if (o.separer) { const b = mag.separerAlbum(a, String(o.separer)); if (!b) throw new Refus(404, 'Ces albums ne sont plus réunis.'); mag.ecrire([a, b]); return oui({ albums: [vueA(a), vueA(b)] }); }
    else if (o.supprimer) { a.z = 1; a.ids = []; mag.ecrire([a]); return oui(); } else if (o.nom !== undefined && String(o.nom).trim()) mag.renommer(a, o.nom, o.libre);
    if (Array.isArray(o.ajouter)) { const s = new Set(a.ids); o.ajouter.forEach((x) => { const i = mag.items.get(String(x)); if (i && !i.z) s.add(mag.versions.principale(i).id); }); a.ids = [...s]; } if (Array.isArray(o.retirer)) { const s = new Set(o.retirer); a.ids = a.ids.filter((x) => !s.has(x)); } if (o.couverture && a.ids.includes(o.couverture)) a.couv = o.couverture;
    if (!m[1]) mag.harmoniser(a); // album neuf : le mois manquant est pris dans ses photos, si elles sont sûres
    mag.ecrire([a]); return oui({ album: vueA(a) });
  }
  if (p === 'comparer' && M === 'GET') return oui(comp.rapport());
  if (p === 'comparer' && M === 'POST') { comp.demander(await lireJson(req)); return oui(comp.rapport()); } // lecture seule : aucune action ne touche l'ancien dossier
  if (p === 'reprise' && M === 'GET') return oui(rep.resume());
  if (p === 'reprise' && M === 'POST') { rep.demander(await lireJson(req)); return oui(rep.resume()); } // copie seulement : l'ancien dossier reste tel quel
  if (p === 'minis' && M === 'POST') { const o = await lireJson(req), ids = (Array.isArray(o.ids) ? o.ids : []).slice(0, 100).map(String); minis.devant(ids); return oui({ items: ids.map((x) => mag.items.get(x)).filter((i) => i && !i.z && !i.vd && i.m).map(vue) }); } // vignettes attendues à l'écran
  if (p === 'import' && M === 'GET') return oui(imp.resume());
  if (p === 'import' && M === 'POST') { const o = await lireJson(req); if (o.supprimer) imp.supprimer(String(o.supprimer)); else imp.demander(o); return oui(imp.resume()); }
  if (p === 'depot' && M === 'GET') return oui(dep.resume());
  if (p === 'depot/zip' && M === 'GET') { const d = dep.contenu(+u.searchParams.get('j')); if (!d) throw new Refus(404, 'Ce dépôt n\'est plus dans le journal.'); return oui(d); }
  if (p === 'fichiers' && M === 'GET') return oui(dep.fichiers(u.searchParams.get('q'))); // cherche un nom, photos cachées et corbeille comprises
  if (p === 'controle' && M === 'GET') return oui(ctl.resume());
  if (p === 'villes' && M === 'GET') { const q = String(u.searchParams.get('q') || '').slice(0, 80); if (!u.searchParams.has('loin')) return oui({ villes: LX.villes(q) }); try { return oui({ villes: await LX.loin(q) }); } catch (e) { throw new Refus(502, 'La recherche de lieux ne répond pas. Réessaie dans un moment, ou déplace la carte.'); } }
  if (p === 'personnes' && M === 'GET' && u.searchParams.has('photo')) { const id = u.searchParams.get('photo'); if (!mag.items.has(id)) throw new Refus(404, 'Cette photo n\'existe plus.'); return oui(pers.sur(id)); }
  if (p === 'personnes' && M === 'GET') { pers.tic(); return oui(Object.assign(pers.liste(), { nuit: visages() })); }
  if ((m = /^personnes\/([0-9]{1,9})$/.exec(p)) && M === 'GET') { if (u.searchParams.has('ids')) { const g = pers.groupes.get(+m[1]); if (!g) throw new Refus(404, 'Ce groupe n\'existe plus.'); return oui({ ids: pers.ids(g) }); } const g = pers.un(m[1], u.searchParams.get('v')); if (!g) throw new Refus(404, 'Ce groupe n\'existe plus.'); return oui({ groupe: g }); }
  if (p === 'personnes' && M === 'POST') {
    const o = await lireJson(req); if (o.action === 'analyse') { consigner(VIS, o.arret); return oui({ nuit: visages() }); }
    if (o.action === 'ajouter') { const r = pers.ajouterMain(o); if (!r) throw new Refus(400, 'Ce visage ne peut pas être ajouté.'); return oui({ groupe: pers.vue(r.g), visage: r.v, neuf: r.neuf }); }
    const g = pers.agir(o); return oui({ groupe: g ? pers.vue(g) : null });
  }
  if (p === 'objets' && M === 'GET') { const mot = u.searchParams.get('mot'); if (mot === null) return oui({ mots: await objets.liste(), nuit: objetsBilan() }); const ids = await objets.ids(mot); if (ids) return oui({ ids }); const r = await objets.proches(mot, u.searchParams.has('plus')); if (!r) throw new Refus(404, 'Ce mot n\'est pas dans la liste.'); return oui(r); }
  if (p === 'objets' && M === 'POST') { consigner(OBJ, (await lireJson(req)).arret); return oui({ nuit: objetsBilan() }); }
  if (p === 'partages' && M === 'GET') return oui({ partage: part.de(String(u.searchParams.get('album'))) });
  if (p === 'partages' && M === 'POST') { const o = await lireJson(req), a = mag.albums.get(String(o.album)); if (!a || a.z) throw new Refus(404, 'album inconnu'); if (o.arret) part.arreter(a); else if (!part.ouvrir(a, o.jours)) throw new Refus(400, 'durée incorrecte'); return oui({ partage: part.de(a.id), album: vueA(a) }); }
  if (p === 'apercu' && M === 'GET') { const i = mag.items.get(String(u.searchParams.get('id'))); if (!i || i.z) throw new Refus(404, 'Cette vidéo n\'existe plus.'); return oui(ape.demander(i)); }
  if (p === 'alertes' && (M === 'GET' || M === 'POST')) { // prévenir quand les photos n'arrivent plus
    if (M === 'POST') { const o = await lireJson(req); try { if (o.jours !== undefined) ale.regler(+o.jours); if (o.abonner) await ale.abonner(o.abonner); if (o.desabonner) ale.desabonner(String(o.desabonner)); if (o.essai) { const x = ale.e.abonnes.find((y) => y.u === o.essai); if (!x) throw new Error('Ce téléphone n\'est plus abonné.'); await ale.envoyer(x, 'Essai réussi. Cette alerte ne viendra que si les photos n\'arrivent plus.'); } } catch (e) { throw new Refus(409, e.message); } }
    return oui({ ...ale.resume(), choix: CHOIX, cle: ale.cle(), adresses: ale.e.abonnes.map((x) => x.u) });
  }
  if (p === 'lisible' && M === 'POST') { const o = await lireJson(req);
    if (o.faire) { // ne garder que la copie, revenir en arrière, ou effacer l'original de la corbeille
      const i = mag.items.get(String(o.id)); if (!i || i.z || i.k !== 'v') throw new Refus(404, 'Cette vidéo n\'existe plus.'); if (o.faire === 'bilan') { const b = await lis.bilan(i); if (!b) throw new Refus(409, 'La copie n\'est pas prête.'); return oui(b); }
      if (!['remplacer', 'rendre', 'oter'].includes(o.faire)) throw new Refus(400, 'action inconnue'); try { await lis[o.faire](i, o.accord === true); } catch (e) { throw new Refus(409, e.code ? 'Le disque a refusé. Rien n\'est perdu, réessaie plus tard.' : e.message); } return oui();
    }
    const r = await lis.demander(String(o.id), !!o.forcer); if (!r) throw new Refus(404, 'Cette vidéo n\'existe plus.'); return oui(r); }
  if (p === 'anciennes' && M === 'GET') return oui(await anciennes.resume());
  if (p === 'semblables' && M === 'GET') return oui(semb.resume());
  if (p === 'semblables' && M === 'POST') { const o = await lireJson(req), ids = (Array.isArray(o.garder) ? o.garder : []).map(String).filter((x) => mag.items.has(x)).slice(0, 50); if (ids.length > 1) await semb.garder(ids); return oui(); } // « tout garder » : ce groupe n'est plus proposé
  if (p === 'depot/periode' && M === 'POST') { const o = await lireJson(req); return oui(dep.periode((Array.isArray(o.ids) ? o.ids : []).slice(0, 5000).map(String))); }
  if (p === 'depot' && M === 'POST') { dep.regler(await lireJson(req)); return oui(dep.resume()); }
  if (p === 'maj' && M === 'GET') return oui(await maj.etat());
  if (p === 'maj' && M === 'POST') {
    const e = await maj.etat(); if (!e.possible) throw new Refus(409, 'La mise à jour se fera toute seule.'); if (!e.neuve) throw new Refus(502, 'Impossible de vérifier les mises à jour pour le moment.');
    if (e.neuve !== e.ici) maj.demander(); return oui(await maj.etat());
  }
  if (p === 'suivi' && M === 'GET') {
    preuve.revoir((x) => { const brut = x.cle.slice(x.cle.lastIndexOf('|') + 1); return mag.dejaRaccourci(x.nom, { cle: x.t || (/\d/.test(brut) ? brut : undefined), t: x.t, precise: /\d:\d\d:\d\d/.test(brut) }); });
    return oui(Object.assign(suivi.resume(), { preuve: preuve.resume() }));
  }
  if (p === 'suivi' && M === 'POST') { if ((await lireJson(req)).oublier) preuve.oublier(); return oui({ preuve: preuve.resume() }); } // seulement la liste affichée : aucune photo n'est touchée
  if (p === 'reglages' && M === 'GET') { let s = 0, n = 0, v = 0, lv = 0, x = 0, vd = 0, ill = 0; for (const i of mag.items.values()) if (!i.z) { s += i.s; if (i.vd) { vd++; continue; } if (i.x) { x++; continue; } if (i.m === 2) ill++; if (i.lv) lv++; else if (i.k === 'v') v++; else n++; } const st = fs.statfsSync(RACINE); return oui({ corbeille: x, versions: vd, illisibles: ill, photos: n, videos: v, live: lv, octets: s, libre: st.bavail * st.bsize, total: st.blocks * st.bsize, reserve: RESERVE, minis: minis.file.length + (minis.actif && minis.vus.size > minis.file.length ? 1 : 0), grandes: minis.grandes.length, paquet: { reste: paquet.actif ? paquet.reste : 0, ms: lecture.n > 9 ? Math.round(lecture.ms) : 0 }, dernier: R.dernier || {}, cle: R.cle, version: VERSION, visages: visages(), objets: objetsBilan(), lisibles: lis.resume(), alerte: ale.resume(), controle: (({ liste, ...x }) => x)(ctl.resume()) }); }
  if (p === 'cle' && M === 'POST') { R.cle = alea(24); sauverR(); return oui({ cle: R.cle }); }
  throw new Refus(404, 'inconnu');
}
function signature(f) { const b = Buffer.alloc(16), fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); const s = b.toString('latin1'); if (b[0] === 0xff && b[1] === 0xd8) return '.jpg'; if (s.startsWith('\x89PNG')) return '.png'; if (s.startsWith('GIF8')) return '.gif'; if (s.slice(4, 8) === 'ftyp') return /^(heic|heix|mif1|heim|heis|hevc)/.test(s.slice(8, 12)) ? '.heic' : s.slice(8, 10) === 'qt' ? '.mov' : '.mp4'; return ''; }
let tD; function derniere(q, nouveau) { const j = new Date().toISOString().slice(0, 10), d = (R.dernier = R.dernier || {}); if (!d[q] || d[q].j !== j) d[q] = { j, n: 0 }; d[q].t = Date.now(); if (nouveau) d[q].n++; clearTimeout(tD); tD = setTimeout(sauverR, 2000); }
let VERSION = ''; try { VERSION = JSON.parse(fs.readFileSync(path.join(APPLI, 'version.json'), 'utf8')).version; } catch (e) {}
const { Alertes, CHOIX } = require('./alertes'), ale = new Alertes(mag.prive, preuve, { essai: process.env.SP_POUSSER || '' }); setInterval(() => ale.verifier().catch((e) => console.error('Alerte :', e.message)), 30 * 60e3).unref();
const maj = new Maj({ dossier: process.env.SP_MAJ || '', adresse: process.env.SP_VERSION || '', version: VERSION, attente: () => Math.max(0, occupes.size || dep.actif === 'rangement' ? 60e3 : 60e3 - (Date.now() - dernierMorceau), CALME - suivi.repos()) });

const CSP = "default-src 'self'; img-src 'self' blob: data: https://tile.openstreetmap.org; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
// album partagé par un lien : la seule porte ouverte sans mot de passe, limitée aux photos de cet album et à sa date de fin
const part = new (require('./partage').Partage)(mag, { place }); setInterval(() => part.nettoyer(), 3600e3).unref(); part.lisible = (id) => lis.copie(id);
async function invite(req, res, m) {
  const ip = 'lien ' + String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim(); if (frein(ip)) throw new Refus(429, 'Trop d\'essais, réessaie plus tard.');
  const x = part.album(m[1]); if (!x) { rate(ip); throw new Refus(404, 'Ce lien n\'est plus valable.'); } essais.delete(ip); const cache = { 'Cache-Control': 'private, max-age=600' };
  if (m[2] === 'liste') return json(req, res, { ok: true, nom: x.a.nom, fin: x.fin, items: part.items(x.a).map((i) => ({ id: i.id, v: i.k === 'v' ? 1 : undefined, d: i.k === 'v' ? i.d : undefined, g: i.ro || i.re ? (i.ro || 0) + (i.re ? '_' + i.re.join('_') : '') : undefined })) });
  const i = part.item(x.a, m[3] || m[5]); if (!i) throw new Refus(404, 'inconnue');
  if (m[5]) { if (i.k !== 'v') throw new Refus(404, 'inconnue'); if (!part.prete(i)) { const r = await Promise.race([part.preparer(i), new Promise((ok) => setTimeout(() => ok(null), 800))]); if (r === false) throw new Refus(415, 'Cette vidéo ne peut pas être montrée.'); if (r === null) { res.writeHead(202, Object.assign({ 'Cache-Control': 'no-store' }, SUR)); return res.end(); } } const f = part.copie(i); return fichier(req, res, f, await fsp.stat(f), cache); }
  if (m[4] === 'm' && i.mp) await minis.grande(i).catch((e) => console.error('Miniature impossible :', i.id, e.message)); const f = await minis.vue(i, m[4], i.k === 'p' && i.ro, i.k === 'p');
  const st = f && await fsp.stat(f).catch(() => null); if (!st) { minis.demander(i.id, true); throw new Refus(404, 'pas encore prête'); } if (!res.destroyed) return fichier(req, res, f, st, cache);
}
const tour = (u, i) => { const r = +u.searchParams.get('ro'); return i.k === 'p' && [90, 180, 270].includes(r) ? r : 0; }; // le sens est dans l'adresse : l'iPhone garde chaque image sans risque de confusion
const serveur = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'); let p = u.pathname;
    if (p === BASE) { res.writeHead(301, { Location: BASE + '/' }); return res.end(); }
    if (!p.startsWith(BASE + '/')) throw new Refus(404, 'inconnu'); p = p.slice(BASE.length + 1);
    if (ORIGINE && /^(api|m|o|l|b)\//.test(p)) { res.setHeader('Access-Control-Allow-Origin', ORIGINE); res.setHeader('Vary', 'Origin'); if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT', 'Access-Control-Allow-Headers': 'x-sp, x-jeton, content-type', 'Access-Control-Max-Age': '86400' }); return res.end(); } }
    if (/^(m|o|l|partage)\/|^api\/(liste|albums)/.test(p)) lecture.t = Date.now(); // quelqu'un regarde : le travail de fond attend quelques secondes
    if (p.startsWith('api/')) return await api(req, res, u, p.slice(4));
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refus(405, 'non');
    let m; if ((m = /^partage\/([A-Za-z0-9_-]{43})\/(liste|m\/([0-9a-f]{20})\/(s|m)|v\/([0-9a-f]{20}))$/.exec(p))) return await invite(req, res, m);
    if ((m = /^l\/([0-9a-f]{20})$/.exec(p))) { // la copie lisible d'une ancienne vidéo
      if (!peutVoir(req, u)) throw new Refus(401, 'connexion nécessaire'); const i = mag.items.get(m[1]); if (!i || i.z || !i.vl) throw new Refus(404, 'inconnue'); const f = lis.copie(i.id), st = await fsp.stat(f).catch(() => null);
      if (!st && i.so) throw new Refus(404, 'introuvable'); if (!st) { delete i.vl; delete lis.e[i.id]; mag.ecrire([i], true); throw new Refus(404, 'pas encore prête'); } return fichier(req, res, f, st, { 'Cache-Control': 'private, max-age=86400' });
    }
    if ((m = /^b\/([0-9a-f]{20})$/.exec(p))) { // les petites vues de la barre de lecture
      if (!peutVoir(req, u)) throw new Refus(401, 'connexion nécessaire'); const i = mag.items.get(m[1]), f = ape.image(m[1]), st = i && !i.z && await fsp.stat(f).catch(() => null); if (!st) throw new Refus(404, 'pas encore prête'); return fichier(req, res, f, st, { 'Cache-Control': 'private, max-age=2592000' });
    }
    if ((m = /^m\/([0-9a-f]{20}-[0-9]{1,3})\/v$/.exec(p))) { // un visage
      if (!peutVoir(req, u)) throw new Refus(401, 'connexion nécessaire'); const i = mag.items.get(m[1].slice(0, 20)); if (!i || i.z) throw new Refus(404, 'inconnue');
      const couper = () => pers.decoupe(m[1], (f2) => res.on('close', f2)); let f = await couper(); if (f && !await fsp.stat(f).then((s) => s.size > 200, () => false)) { if (pers.coupes) pers.coupes.delete(m[1]); f = await couper(); } if (f && tour(u, i)) f = await minis.pivotee(i, f, tour(u, i)); if (res.destroyed) return; if (!f) throw new Refus(404, 'pas encore prête'); return fichier(req, res, f, await fsp.stat(f), { 'Cache-Control': 'private, max-age=31536000, immutable' });
    }
    if ((m = /^m\/([0-9a-f]{20})\/(s|m)$/.exec(p)) || (m = /^o\/([0-9a-f]{20})$/.exec(p))) {
      if (!peutVoir(req, u)) throw new Refus(401, 'connexion nécessaire'); const i = mag.items.get(m[1]); if (!i || i.z) throw new Refus(404, 'inconnue');
      if (m[2] === 'm' && i.mp) await minis.grande(i).catch((e) => console.error('Miniature impossible :', i.id, e.message)); 
      const debut = Date.now(); if (m[2] === 's') { lecture.t = debut; res.on('finish', () => { const d = Date.now() - debut; lecture.n = Math.min(lecture.n + 1, 100); lecture.ms += (d - lecture.ms) / lecture.n; }); }
      const ro = tour(u, i), re = i.k === 'p' && !!i.re && u.searchParams.has('re'), v = m[2] === 's' && i.m === 1 && !ro && !re ? await paquet.lire(i.id) : null; if (v) { res.writeHead(200, Object.assign({ 'Content-Type': 'image/jpeg', 'Content-Length': v.length, 'Cache-Control': 'private, max-age=31536000, immutable' }, SUR)); return res.end(req.method === 'HEAD' ? undefined : v); }
      if (m[2] === 'm' && !entieres.has(i.id)) { entieres.add(i.id); if (i.m === 1 && !await finie(mag.miniature(i.id, 'm'))) { if (/\.jpe?g$/i.test(i.p)) { i.mp = 1; await minis.grande(i).catch(() => {}); } else { i.m = 0; minis.demander(i.id, true); throw new Refus(404, 'pas encore prête'); } } }
      let f = m[2] ? mag.miniature(i.id, m[2]) : mag.chemin(i), st; try { st = await fsp.stat(f); } catch (e) { if (m[2] && i.m === 1 && e.code === 'ENOENT') { i.m = 0; delete i.mp; } if (m[2]) minis.demander(i.id, true); throw new Refus(404, 'pas encore prête'); }
      if (ro || re) { f = await minis.vue(i, m[2] || 'o', ro, re); if (!f) throw new Refus(404, 'pas encore prête'); st = await fsp.stat(f); if (res.destroyed) return; }
      // une adresse d'avant la dernière retouche n'est pas gardée par l'iPhone
      const h = { 'Cache-Control': 'private, max-age=31536000, immutable' }; if (u.searchParams.has('re') && (!re || u.searchParams.get('re') !== i.re.join('_'))) h['Cache-Control'] = 'no-store'; if (!m[2]) { h['Content-Security-Policy'] = "sandbox; default-src 'none'"; if (u.searchParams.has('dl')) h['Content-Disposition'] = "attachment; filename*=UTF-8''" + encodeURIComponent(ro || re ? i.n.replace(/\.[^.]*$/, '') + '.jpg' : i.so ? i.n.replace(/\.[^.]*$/, '') + '.mp4' : i.n); }
      return fichier(req, res, f, st, h);
    }
    if (!/^[A-Za-z0-9._-]*$/.test(p)) throw new Refus(404, 'inconnu');
    const f = path.join(APPLI, p || 'index.html'); let st; try { st = await fsp.stat(f); } catch (e) { throw new Refus(404, 'inconnu'); } if (!st.isFile()) throw new Refus(404, 'inconnu');
    return fichier(req, res, f, st, { 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP });
  } catch (e) {
    const sain = e instanceof Refus || (Number.isInteger(e.code) && e.code >= 400 && e.code < 600); if (!sain) console.error(req.method, req.url.split('?')[0], e);
    if (res.headersSent) return res.destroy(); const code = sain ? e.code : e.code === 'ENOSPC' ? 507 : 500;
    if (!req.complete) res.setHeader('Connection', 'close'); json(req, res, { ok: false, erreur: sain ? e.message : code === 507 ? 'Le disque de la Freebox est plein.' : 'Problème sur le serveur.' }, code);
  }
});
serveur.requestTimeout = 0; serveur.headersTimeout = 60000; serveur.keepAliveTimeout = 65000;
serveur.listen(PORT, '127.0.0.1', () => { console.log('SynchroPhotos ' + VERSION + ' : ' + mag.items.size + ' éléments, port ' + PORT); menage(); setTimeout(() => minis.manquantes(), 5000); });
setTimeout(() => paquet.remplir(), 20e3); setInterval(() => paquet.remplir(), 10 * 60e3); setInterval(menage, 6 * 3600e3); setInterval(() => imp.tic(), 60e3); setInterval(() => rep.tic(), 60e3); setInterval(() => dep.tic(), Math.min(15e3, dep.calme)); setTimeout(() => rep.tic(), 15e3); setInterval(() => maj.tic(), 10e3); setTimeout(() => imp.tic(), 10e3); setTimeout(() => pers.tic(), 8e3); setInterval(() => pers.tic(), 5 * 60e3); setInterval(() => ctl.tic(), +process.env.SP_CONTROLE || 60e3);
// mise à jour : on laisse finir les photos en cours d'envoi vers l'écran (8 secondes au plus)
process.on('SIGTERM', () => { lis.arreter(); ape.arreter(); ctl.fin = semb.fin = true; if (pers.ts || pers.ecrit) pers.ecrire(); suivi.sauver(); sauverR(); serveur.close(() => process.exit(0)); serveur.closeIdleConnections(); setTimeout(() => process.exit(0), 8000); });
