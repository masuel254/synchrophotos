// Réduit une photo HEIC de l'iPhone avec très peu de mémoire.
// Une photo de l'iPhone est une mosaïque de carreaux (souvent 512 x 512) compressés en HEVC. Les outils habituels ouvrent toute la photo d'un coup :
// près de 400 Mo pour 48 millions de points. Ici ffmpeg reçoit les carreaux un par un, réduit chacun, puis assemble. Mémoire : quelques dizaines de Mo.
'use strict';
const fs = require('fs'), { spawn } = require('child_process');

function* boites(b, a, z) { while (a + 8 <= z) { let n = b.readUInt32BE(a), h = 8; if (n === 1) { n = Number(b.readBigUInt64BE(a + 8)); h = 16; } else if (n === 0) n = z - a; if (n < h || a + n > z) return; yield { t: b.toString('latin1', a + 4, a + 8), d: a + h, f: a + n }; a += n; } }
const lire = (fd, p, n) => { const b = Buffer.alloc(n); if (fs.readSync(fd, b, 0, n, p) !== n) throw new Error('fichier coupé'); return b; };

function analyser(fd) {
  const taille = fs.fstatSync(fd).size; let p = 0, M = null;
  while (p + 16 <= taille && !M) { const b = lire(fd, p, 16); let n = b.readUInt32BE(0); if (n === 1) n = Number(b.readBigUInt64BE(8)); else if (n === 0) n = taille - p; if (n < 8) throw new Error('fichier abîmé'); if (b.toString('latin1', 4, 8) === 'meta') { if (n > 8e6) throw new Error('en-tête trop gros'); M = lire(fd, p, n); } p += n; }
  if (!M) throw new Error('pas une photo HEIC');
  const R = { type: {}, loc: {}, refs: {}, props: [], assoc: {}, idat: null, prim: 0 };
  for (const x of boites(M, 12, M.length)) {
    const v = M[x.d]; let q = x.d + 4; const u = (n) => { const r = n ? M.readUIntBE(q, n) : 0; q += n; return r; }, gros = (n) => { if (n === 8) { const r = Number(M.readBigUInt64BE(q)); q += 8; return r; } return u(n); };
    if (x.t === 'pitm') R.prim = u(v ? 4 : 2);
    else if (x.t === 'iinf') { u(v ? 4 : 2); for (const e of boites(M, q, x.f)) { const w = M[e.d]; if (w < 2) continue; const g = w === 2 ? 2 : 4, id = M.readUIntBE(e.d + 4, g); R.type[id] = M.toString('latin1', e.d + 6 + g, e.d + 10 + g); } }
    else if (x.t === 'iloc') {
      const s = u(2), so = s >> 12, sl = (s >> 8) & 15, sb = (s >> 4) & 15, si = v ? s & 15 : 0, nb = u(v < 2 ? 2 : 4);
      for (let k = 0; k < nb; k++) { const id = u(v < 2 ? 2 : 4), m = v ? u(2) & 15 : 0; u(2); const base = gros(sb), ne = u(2), ex = []; for (let j = 0; j < ne; j++) { gros(si); const o = gros(so); ex.push([base + o, gros(sl)]); } R.loc[id] = { m, ex }; }
    } else if (x.t === 'iref') { for (const e of boites(M, q, x.f)) { const g = v ? 4 : 2, de = M.readUIntBE(e.d, g), n = M.readUInt16BE(e.d + g), l = []; for (let j = 0; j < n; j++) l.push(M.readUIntBE(e.d + g + 2 + j * g, g)); (R.refs[e.t] = R.refs[e.t] || {})[de] = l; } }
    else if (x.t === 'idat') R.idat = M.subarray(x.d, x.f);
    else if (x.t === 'iprp') for (const e of boites(M, x.d, x.f)) {
      if (e.t === 'ipco') for (const c of boites(M, e.d, e.f)) R.props.push({ t: c.t, b: M.subarray(c.d, c.f) });
      else if (e.t === 'ipma') { const w = M[e.d], large = M[e.d + 3] & 1; let a = e.d + 4; const nb = M.readUInt32BE(a); a += 4; for (let k = 0; k < nb; k++) { const id = M.readUIntBE(a, w ? 4 : 2); a += w ? 4 : 2; const n = M[a++], l = (R.assoc[id] = R.assoc[id] || []); for (let j = 0; j < n; j++) { l.push(large ? M.readUInt16BE(a) & 0x7fff : M[a] & 0x7f); a += large ? 2 : 1; } } }
    }
  }
  return R;
}
const donnees = (fd, R, id) => { const l = R.loc[id]; if (!l) throw new Error('carreau absent'); if (l.ex.reduce((s, e) => s + e[1], 0) > 6e7) throw new Error('carreau trop gros'); if (l.m === 1) return Buffer.concat(l.ex.map(([o, n]) => R.idat.subarray(o, o + n))); if (l.m) throw new Error('rangement inconnu'); return Buffer.concat(l.ex.map(([o, n]) => lire(fd, o, n))); };

function plan(fd) { // ce qu'il faut savoir pour assembler la photo principale
  const R = analyser(fd), id = R.prim, pr = (i, t) => (R.assoc[i] || []).map((n) => R.props[n - 1]).filter((x) => x && x.t === t), dim = (i) => { const e = pr(i, 'ispe')[0]; return e ? [e.b.readUInt32BE(4), e.b.readUInt32BE(8)] : null; };
  let carreaux = [id], col = 1, lig = 1, [l, h] = dim(id) || [0, 0];
  if (R.type[id] === 'grid') { const g = donnees(fd, R, id); lig = g[2] + 1; col = g[3] + 1; if (g[1] & 1) { l = g.readUInt32BE(4); h = g.readUInt32BE(8); } else { l = g.readUInt16BE(4); h = g.readUInt16BE(6); } carreaux = (R.refs.dimg || {})[id] || []; }
  if (carreaux.length !== col * lig || !l || !h || carreaux.some((c) => R.type[c] !== 'hvc1')) throw new Error('photo HEIC d\'un autre genre');
  const [cl, ch] = dim(carreaux[0]) || [0, 0], tete = pr(carreaux[0], 'hvcC')[0]; if (!cl || !ch || !tete || carreaux.some((c) => { const d = dim(c); return !d || d[0] !== cl || d[1] !== ch; }) || cl * col < l || ch * lig < h) throw new Error('carreaux inattendus');
  const profil = pr(id, 'colr').concat(pr(carreaux[0], 'colr')).find((c) => /^(prof|rICC)$/.test(c.b.toString('latin1', 0, 4))), rot = pr(id, 'irot')[0], mir = pr(id, 'imir')[0];
  // l'ordre de rotation et miroir compte : on suit celui du fichier
  const gestes = (R.assoc[id] || []).map((n) => R.props[n - 1]).filter((x) => x && (x === rot || x === mir)).flatMap((x) => (x.t === 'irot' ? [[], ['transpose=2'], ['hflip', 'vflip'], ['transpose=1']][x.b[0] & 3] : [x.b[0] & 1 ? 'hflip' : 'vflip']));
  return { R, carreaux, col, lig, l, h, cl, ch, tete: tete.b, icc: profil ? profil.b.subarray(4) : null, gestes, simple: !pr(id, 'clap').length };
}
const DEPART = Buffer.from([0, 0, 0, 1]);
function entete(c) { const out = []; let p = 23; for (let k = c[22]; k > 0; k--) { p++; const n = c.readUInt16BE(p); p += 2; for (let j = 0; j < n; j++) { const t = c.readUInt16BE(p); p += 2; out.push(DEPART, c.subarray(p, p + t)); p += t; } } return { b: Buffer.concat(out), n: (c[21] & 3) + 1 }; }

function dimensions(f) { const fd = fs.openSync(f, 'r'); try { const p = plan(fd); return [p.l, p.h]; } finally { fs.closeSync(fd); } }
// écrit « sortie » (.ppm), au moins « cote » points sur le grand côté si la photo les a ; rend le profil de couleurs, ou null
async function reduire(f, sortie, cote) {
  const fd = fs.openSync(f, 'r');
  try {
    const p = plan(fd); if (!p.simple) throw new Error('cadrage particulier'); let k = 1; while (k < 16 && Math.max(p.l, p.h) / (k * 2) >= cote && p.cl % (k * 2) === 0 && p.ch % (k * 2) === 0) k *= 2;
    const E = entete(p.tete), vf = [`scale=${p.cl / k}:${p.ch / k}:flags=area`, 'format=rgb24', ...(p.carreaux.length > 1 ? [`tile=${p.col}x${p.lig}`] : []), `crop=${Math.floor(p.l / k)}:${Math.floor(p.h / k)}:0:0`, ...p.gestes].join(',');
    const e = spawn('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '1', '-f', 'hevc', '-i', 'pipe:0', '-vsync', '0', '-filter_threads', '1', '-vf', vf, '-frames:v', '1', '-f', 'image2', '-update', '1', sortie], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = ''; e.stderr.on('data', (b) => { if (err.length < 500) err += b; }); e.stdin.on('error', () => {}); const mort = setTimeout(() => e.kill('SIGKILL'), 120000), fin = new Promise((ok, ko) => { e.on('error', ko); e.on('close', (c) => (c ? ko(new Error('ffmpeg : ' + err.slice(0, 200))) : ok())); });
    fin.catch(() => {});
    try { for (const c of p.carreaux) {
      const d = donnees(fd, p.R, c), m = [E.b]; for (let a = 0; a + E.n <= d.length;) { const n = d.readUIntBE(a, E.n); a += E.n; if (!n || a + n > d.length) throw new Error('carreau abîmé'); m.push(DEPART, d.subarray(a, a + n)); a += n; }
      if (e.exitCode !== null || e.stdin.destroyed) break; if (!e.stdin.write(Buffer.concat(m))) await Promise.race([new Promise((r) => e.stdin.once('drain', r)), fin.catch(() => {})]);
    } } catch (x) { e.kill('SIGKILL'); throw x; } finally { e.stdin.end(); await fin.catch(() => {}); clearTimeout(mort); }
    await fin; return { icc: p.icc };
  } finally { fs.closeSync(fd); }
}
module.exports = { reduire, dimensions };
