// node --test tests/   (demande ffmpeg, exiftool, heif-enc, vipsthumbnail, zip)
'use strict';
const { test, before, after } = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync, spawn } = require('child_process');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')), RAC = path.join(D, 'disque'), SRC = path.join(D, 'src'), PORT = 18091, B = 'http://127.0.0.1:' + PORT + '/photos/';
let P, cookie = '', cle, journal = '';
const sh = (c, ...a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'pipe'] }), dors = (n) => new Promise((r) => setTimeout(r, n));
const api = async (m, p, o, h = {}) => { const r = await fetch(B + 'api/' + p, { method: m, headers: Object.assign({ 'x-sp': '1', cookie }, h), body: o === undefined ? undefined : Buffer.isBuffer(o) ? o : JSON.stringify(o) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; } return { s: r.status, j, c: r.headers.get('set-cookie') }; };
async function demarrer() { P = spawn(process.execPath, ['--max-old-space-size=160', path.join(__dirname, '..', 'serveur', 'serveur.js')], { env: Object.assign({}, process.env, { SP_DOSSIER: RAC, SP_PORT: PORT, SP_RESERVE_GO: 1, SP_ADRESSE: 'https://exemple.test', SP_ORIGINE: 'https://pages.test', TZ: 'Europe/Paris' }) }); P.stdout.on('data', (b) => { journal += b; }); P.stderr.on('data', (b) => { journal += b; }); for (let i = 0; i < 50; i++) { await dors(100); try { await fetch(B); return; } catch (e) {} } throw new Error('pas démarré ' + journal); }
const arreter = () => new Promise((r) => { P.once('exit', r); P.kill('SIGKILL'); });
async function envoyer(f, nom, coupe) { const b = fs.readFileSync(f), e = await api('POST', 'envoi', { nom, taille: b.length, date: Date.parse('2026-01-02T10:00:00Z') }); if (e.j.deja || !e.j.envoi) return e; if (coupe) { await api('PUT', 'envoi/' + e.j.envoi + '?pos=0', b.subarray(0, coupe)); return e; } const r = await api('PUT', 'envoi/' + e.j.envoi + '?pos=' + e.j.recu, b.subarray(e.j.recu)); A.equal(r.s, 200); return api('POST', 'envoi/' + e.j.envoi + '/fin'); }
const liste = async () => { const l = (await api('GET', 'liste')).j; return { i: Object.fromEntries(l.items.filter((x) => !x.z).map((x) => [x.n, x])), a: Object.fromEntries(l.albums.filter((x) => !x.z).map((x) => [x.nom, x])), rev: l.rev }; };
const photo = (n, coul, exif = []) => { const f = path.join(SRC, n); sh('convert', '-size', '900x600', 'plasma:' + coul, f); if (exif.length) sh('exiftool', '-q', '-overwrite_original', ...exif, f); return f; };

before(async () => { fs.mkdirSync(path.join(RAC, '.synchro'), { recursive: true }); fs.writeFileSync(path.join(RAC, '.synchro', 'disque'), ''); fs.mkdirSync(SRC); await demarrer(); });
after(async () => { await arreter(); fs.rmSync(D, { recursive: true, force: true }); });

test('sans le disque, le serveur refuse de démarrer', () => { const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'serveur', 'serveur.js')], { env: Object.assign({}, process.env, { SP_DOSSIER: SRC }) }); A.equal(r.status, 1); A.equal(fs.existsSync(path.join(SRC, 'Photos')), false); });
test('fermé tant qu\'on n\'est pas connecté, puis code et mot de passe', async () => {
  for (const p of ['liste', 'reglages', 'import']) A.equal((await api('GET', p)).s, 401);
  A.equal((await fetch(B + 'o/00000000000000000000')).status, 401); A.equal((await fetch(B + '..%2fserveur%2fserveur.js')).status, 404);
  const note = fs.readFileSync(path.join(RAC, 'OUVRIR SYNCHROPHOTOS.txt'), 'utf8'), code = /code : (\d{8})/.exec(note)[1]; A.match(note, /https:\/\/exemple\.test\/photos\//);
  A.equal((await api('POST', 'installer', { code: '1', motdepasse: 'abcdefgh' })).s, 401); A.equal((await api('POST', 'installer', { code, motdepasse: 'court' })).s, 400);
  const r = await api('POST', 'installer', { code, motdepasse: 'un bon mot de passe' }); A.equal(r.s, 200); A.match(r.c, /HttpOnly; Secure; SameSite=Strict/); cookie = r.c.split(';')[0];
  A.equal(fs.existsSync(path.join(RAC, 'OUVRIR SYNCHROPHOTOS.txt')), false); A.equal((await api('POST', 'installer', { code, motdepasse: 'pirate pirate' })).s, 409);
  A.equal((await api('POST', 'connexion', { motdepasse: 'non' })).s, 401); A.equal((await api('POST', 'connexion', { motdepasse: 'un bon mot de passe' })).s, 200);
  A.equal((await fetch(B + 'api/photos', { method: 'POST', headers: { cookie }, body: '{}' })).status, 403); cle = (await api('GET', 'reglages')).j.cle;
});
test('JPEG : date, position, commune, original intact, doublon refusé', async () => {
  const f = photo('IMG_0001.JPG', 'red-blue', ['-DateTimeOriginal=2024:08:14 18:30:05', '-GPSLatitude=46.2', '-GPSLatitudeRef=N', '-GPSLongitude=1.4', '-GPSLongitudeRef=W']);
  const r = await envoyer(f, 'IMG_0001.JPG'); A.equal(r.j.nouveau, true); const i = r.j.item; A.equal(new Date(i.t).toISOString(), '2024-08-14T18:30:05.000Z'); A.equal(i.v, 'Le Bois-Plage-en-Ré'); A.ok(Math.abs(i.lo + 1.4) < 1e-4);
  A.deepEqual(fs.readFileSync(path.join(RAC, 'Photos/2024/2024-08/IMG_0001.JPG')), fs.readFileSync(f)); A.ok((await envoyer(f, 'IMG_0001.JPG')).j.deja); A.equal((await envoyer(f, 'AUTRE.JPG')).j.nouveau, false);
  const o = await fetch(B + 'o/' + i.id, { headers: { cookie, range: 'bytes=0-9' } }); A.equal(o.status, 206); A.equal((await o.arrayBuffer()).byteLength, 10); A.equal((await fetch(B + 'o/' + i.id)).status, 401);
});
test('HEIC et vidéo iPhone : date et position lues', async () => {
  const j = photo('x.jpg', 'green-yellow', ['-DateTimeOriginal=2025:03:09 09:15:00', '-GPSLatitude=45.297', '-GPSLatitudeRef=N', '-GPSLongitude=6.583', '-GPSLongitudeRef=E']), h = path.join(SRC, 'IMG_0002.HEIC'); sh('heif-enc', '-q', '60', '-o', h, j);
  const r = (await envoyer(h, 'IMG_0002.HEIC')).j.item; A.equal(new Date(r.t).toISOString(), '2025-03-09T09:15:00.000Z'); A.equal(r.v, 'Val Thorens');
  const v = path.join(SRC, 'IMG_0003.MOV'); sh('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=10:duration=5', '-pix_fmt', 'yuv420p', '-movflags', 'use_metadata_tags', '-metadata', 'com.apple.quicktime.creationdate=2025-07-20T21:05:00+0200', '-metadata', 'com.apple.quicktime.location.ISO6709=+43.8400+005.9800+590/', v);
  const w = (await envoyer(v, 'IMG_0003.MOV')).j.item; A.equal(w.k, 'v'); A.equal(w.d, 5); A.equal(new Date(w.t).toISOString(), '2025-07-20T21:05:00.000Z'); A.equal(w.v, 'Valensole');
});
test('envoi coupé : reprend où il en était, même après une panne du serveur', async () => {
  const f = photo('IMG_0004.JPG', 'white-black', ['-DateTimeOriginal=2023:01:01 00:00:01']), n = fs.statSync(f).size; await envoyer(f, 'IMG_0004.JPG', 5000); fs.appendFileSync(path.join(RAC, '.synchro/catalogue.jsonl'), '{"id":"cou'); await arreter(); await demarrer();
  const e = await api('POST', 'envoi', { nom: 'IMG_0004.JPG', taille: n, date: Date.parse('2026-01-02T10:00:00Z') }); A.equal(e.j.recu, 5000); A.equal((await api('PUT', 'envoi/' + e.j.envoi + '?pos=0', Buffer.alloc(10))).s, 409); A.equal((await api('POST', 'envoi/' + e.j.envoi + '/fin')).s, 409);
  A.equal((await envoyer(f, 'IMG_0004.JPG')).j.nouveau, true); const l = await liste(); A.equal(Object.keys(l.i).length, 4); A.deepEqual(fs.readFileSync(path.join(RAC, 'Photos/2023/2023-01/IMG_0004.JPG')), fs.readFileSync(f));
});
test('raccourci : clé obligatoire, question puis envoi', async () => {
  const f = photo('IMG_0005.JPG', 'red-green', ['-DateTimeOriginal=2026:12:22 18:04:30']), q = async (m, x, b, h = {}) => { const r = await fetch(B + 'api/raccourci?' + x, { method: m, body: b, headers: Object.assign({ 'x-cle': cle }, h) }); return [r.status, await r.text()]; };
  A.equal((await fetch(B + 'api/raccourci?nom=a')).status, 401); A.deepEqual(await q('GET', 'nom=IMG_0005&date=2026-12-22T18:04:30%2B01:00'), [200, 'envoyer']);
  A.equal((await q('POST', 'nom=IMG_0005', fs.readFileSync(f), { 'content-type': 'image/jpeg' }))[0], 200); A.deepEqual(await q('GET', 'nom=IMG_0005&date=2026-12-22T18:04:30%2B01:00'), [200, 'deja']); A.ok((await liste()).i['IMG_0005.jpg']);
  A.equal((await fetch(B + 'api/liste', { headers: { 'x-cle': cle } })).status, 401);
});
test('albums, favoris, corbeille', async () => {
  let l = await liste(); const a = l.i['IMG_0001.JPG'].id, b = l.i['IMG_0004.JPG'].id, al = (await api('POST', 'albums', { nom: 'Île de Ré', ajouter: [a, b, 'faux'] })).j.album; A.equal(al.ids.length, 2); await api('POST', 'albums/' + al.id, { retirer: [b], nom: 'Ré' });
  await api('POST', 'photos', { ids: [a], action: 'favori' }); await api('POST', 'photos', { ids: [b], action: 'corbeille' }); l = await liste(); A.deepEqual(l.a['Ré'].ids, [a]); A.equal(l.i['IMG_0001.JPG'].f, 1); A.ok(l.i['IMG_0004.JPG'].x); A.equal(fs.existsSync(path.join(RAC, 'Photos/2023/2023-01/IMG_0004.JPG')), false);
  A.equal((await api('POST', 'photos', { ids: [a], action: 'effacer' })).j.ok, true); A.ok((await liste()).i['IMG_0001.JPG'], 'on n\'efface jamais hors corbeille'); await api('POST', 'photos', { ids: [b], action: 'restaurer' }); A.ok(fs.existsSync(path.join(RAC, 'Photos/2023/2023-01/IMG_0004.JPG')));
  A.equal((await api('POST', 'photos', { ids: [b], action: 'constructor' })).s, 400);
});
test('export Google en deux archives : fiches, albums, retouches, Live Photos, panne', async () => {
  const T = path.join(D, 'tk'), an = 'Takeout/Google Photos/Photos de 2019', alb = 'Takeout/Google Photos/Vacances', mk = (z, r) => { const d = path.join(T, z); Object.entries(r).forEach(([p, c]) => { const f = path.join(d, p); fs.mkdirSync(path.dirname(f), { recursive: true }); if (c && c.de) fs.copyFileSync(c.de, f); else fs.writeFileSync(f, JSON.stringify(c)); }); execFileSync('zip', ['-q', '-r', path.join(RAC, 'Import Google', z + '.zip'), 'Takeout'], { cwd: d }); };
  const fi = (t, d, g = {}) => ({ title: t, photoTakenTime: { timestamp: String(Date.parse(d) / 1000) }, geoData: { latitude: g.la || 0, longitude: g.lo || 0 }, description: g.ds || '', favorited: g.f }), p = (n, c) => ({ de: photo(n, c) }), long = 'une_photo_avec_un_nom_vraiment_tres_tres_long_1234.jpg';
  const vid = path.join(SRC, 'live.mp4'); sh('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', '-pix_fmt', 'yuv420p', vid); const G1 = p('g1.jpg', 'red-orange'), G2 = p('g2.jpg', 'blue-cyan'), G4 = p('g4.jpg', 'pink-purple');
  mk('takeout-001', { [an + '/IMG_10.jpg']: G1, [an + '/IMG_10(1).jpg']: G2, [an + '/IMG_10-modifié.jpg']: p('g3.jpg', 'brown-tan'), [an + '/IMG_11.jpg']: G4, [an + '/IMG_10.MP4']: { de: vid }, [an + '/' + long.slice(0, 42) + '.jpg']: p('g5.jpg', 'gold-navy'), [alb + '/IMG_10.jpg']: G1, [an + '/IMG_10.jpg.supplemental-metadata.json']: fi('IMG_10.jpg', '2019-07-01T10:00:00Z', { la: 50.63, lo: 3.06, ds: 'Chez nous', f: true }), [an + '/IMG_10.jpg.supplemental-metadata(1).json']: fi('IMG_10.jpg', '2019-07-02T10:00:00Z'), [an + '/' + (long.slice(0, 42) + '.jpg.suppl') + '.json']: fi(long, '2019-07-05T10:00:00Z') });
  mk('takeout-002', { [alb + '/métadonnées.json']: { title: 'Vacances d\'été' }, [an + '/IMG_11.jpg.json']: fi('IMG_11.jpg', '2019-07-03T10:00:00Z', { la: 45.297, lo: 6.583 }), 'Takeout/Google Photos/Corbeille/zut.jpg': p('g6.jpg', 'black-red') });
  const un = path.join(RAC, 'Import Google/takeout-001.zip'), de = path.join(RAC, 'Import Google/takeout-002.zip'), vieux = new Date(Date.now() - 1e6); fs.renameSync(de, path.join(D, '2.zip')); fs.utimesSync(un, vieux, vieux); const fini = async (n) => { for (let i = 0; i < 100; i++) { const r = (await api('GET', 'import')).j; if (r.archives.filter((x) => x.finie).length === n && !r.actif) return r; await dors(100); } throw new Error('import bloqué ' + journal); };
  await api('POST', 'import', { lancer: true, maintenant: true }); await dors(350); await arreter(); await demarrer(); await api('POST', 'import', { lancer: true, maintenant: true }); await fini(1); let l = await liste(); const j = (n) => new Date(l.i[n].t).toISOString();
  A.equal(j('IMG_10.jpg'), '2019-07-01T12:00:00.000Z'); A.equal(l.i['IMG_10.jpg'].v, 'Lille'); A.equal(l.i['IMG_10.jpg'].f, 1); A.equal(j('IMG_10(1).jpg'), '2019-07-02T12:00:00.000Z'); A.equal(j('IMG_10-modifié.jpg'), '2019-07-01T12:00:00.000Z'); A.equal(l.i['IMG_10.MP4'].lv, 1); A.equal(l.i['IMG_11.jpg'].dn, 1); A.ok(l.i[long], 'nom complet retrouvé'); A.deepEqual(l.a['Vacances'].ids, [l.i['IMG_10.jpg'].id]);
  fs.copyFileSync(path.join(D, '2.zip'), de); fs.utimesSync(de, vieux, vieux); await api('POST', 'import', { lancer: true, maintenant: true }); await fini(2); l = await liste(); A.equal(j('IMG_11.jpg'), '2019-07-03T12:00:00.000Z'); A.equal(l.i['IMG_11.jpg'].v, 'Val Thorens'); A.equal(l.i['IMG_11.jpg'].dn, undefined); A.ok(l.a['Vacances d\'été']); A.equal(l.i['zut.jpg'], undefined); A.equal(Object.keys(l.a).length, 2);
  fs.writeFileSync(path.join(RAC, 'Import Google/casse.zip'), 'PK nimporte'); fs.utimesSync(path.join(RAC, 'Import Google/casse.zip'), vieux, vieux); A.equal((await api('POST', 'import', { supprimer: 'casse.zip' })).s, 409); A.equal((await api('POST', 'import', { supprimer: 'takeout-001.zip' })).s, 200); A.equal(fs.existsSync(un), false);
});
test('miniatures fabriquées pour tous les formats', async () => { for (let k = 0; k < 150; k++) { const l = Object.values((await liste()).i); if (l.every((i) => i.m)) break; await dors(200); } const l = Object.values((await liste()).i); l.forEach((i) => A.equal(i.m, 1, i.n)); const r = await fetch(B + 'm/' + l[0].id + '/s', { headers: { cookie } }); A.equal(r.headers.get('content-type'), 'image/jpeg'); });
test('mot de passe oublié : un fichier « oubli » sur le disque redonne un code', async () => { fs.writeFileSync(path.join(RAC, 'oubli.txt'), ''); A.equal((await api('GET', 'etat')).j.configure, false); A.equal((await api('GET', 'liste')).s, 401); A.ok(fs.existsSync(path.join(RAC, 'OUVRIR SYNCHROPHOTOS.txt'))); });
test('aucune erreur inattendue dans le journal', () => { A.doesNotMatch(journal, /TypeError|ReferenceError|Unhandled/); });

test('appli ouverte depuis GitHub : jeton, clé de vue limitée aux images, autres sites refusés', async () => {
  const O = { origin: 'https://pages.test', 'x-sp': '1' }, co = (o) => fetch(B + 'api/connexion', { method: 'POST', headers: { 'x-sp': '1', origin: o }, body: JSON.stringify({ motdepasse: 'nouveau mot de passe' }) }).then((r) => r.json());
  await fetch(B + 'api/etat'); fs.writeFileSync(path.join(RAC, 'oubli.txt'), ''); await fetch(B + 'api/etat'); const code = /code : (\d{8})/.exec(fs.readFileSync(path.join(RAC, 'OUVRIR SYNCHROPHOTOS.txt'), 'utf8'))[1]; A.equal((await fetch(B + 'api/installer', { method: 'POST', headers: O, body: JSON.stringify({ code, motdepasse: 'nouveau mot de passe' }) })).status, 200);
  A.equal((await co('https://autre.test')).jeton, undefined); const s = await co('https://pages.test'); A.ok(s.jeton && s.vue);
  const l = await fetch(B + 'api/liste', { headers: { ...O, 'x-jeton': s.jeton } }); A.equal(l.status, 200); A.equal(l.headers.get('access-control-allow-origin'), 'https://pages.test'); A.equal(l.headers.get('access-control-allow-credentials'), null); const i = (await l.json()).items.find((x) => !x.z && !x.x);
  A.equal((await fetch(B + 'o/' + i.id + '?t=' + s.vue)).status, 200); A.equal((await fetch(B + 'o/' + i.id + '?t=' + s.jeton)).status, 401); A.equal((await fetch(B + 'api/liste?t=' + s.vue)).status, 401); A.equal((await fetch(B + 'api/liste', { headers: { 'x-jeton': s.vue } })).status, 401);
  A.equal((await fetch(B + 'api/liste', { method: 'OPTIONS', headers: O })).status, 204); await fetch(B + 'api/deconnexion', { method: 'POST', headers: { ...O, 'x-jeton': s.jeton } }); A.equal((await fetch(B + 'o/' + i.id + '?t=' + s.vue)).status, 401);
});
