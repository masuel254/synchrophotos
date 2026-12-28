// Lecture de la date et de la position d'une photo (EXIF de JPEG, HEIC, DNG…) ou d'une vidéo (ffprobe).
// Les dates sont gardées en « heure de l'endroit où la photo a été prise », codée comme si c'était de l'UTC.
'use strict';
const fs = require('fs'), { execFile } = require('child_process'), heic = require('./heic');

const IMG = /\.(jpe?g|heic|heif|png|gif|webp|avif|dng|tiff?|bmp)$/i;
const VID = /\.(mov|mp4|m4v|3gp|avi|mkv|webm|mts|m2ts|mpe?g|wmv)$/i;

// heure locale du serveur (Paris) d'un instant donné, codée comme de l'UTC
// Photo sans aucune date : jamais la date du jour. Cette date impossible la range après toutes les autres, sous « Sans date » (même valeur dans docs/app.js).
const SANS_DATE = Date.UTC(1800, 0, 1);
function murale(ms) { const d = new Date(ms); return ms - d.getTimezoneOffset() * 60000; }

function dateExif(s) {
  const m = /^(\d{4})[:\-](\d\d)[:\-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s || '');
  if (!m || +m[1] < 1900 || !+m[2]) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isFinite(t) ? t : null;
}

function tiff(b, o) {
  const le = b.toString('latin1', o, o + 2) === 'II';
  const u16 = (p) => (le ? b.readUInt16LE(p) : b.readUInt16BE(p)), u32 = (p) => (le ? b.readUInt32LE(p) : b.readUInt32BE(p));
  const T = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  function ifd(p) {
    const out = {}; if (p < 8 || o + p + 2 > b.length) return out;
    const n = u16(o + p); if (n > 500) return out;
    for (let i = 0; i < n; i++) {
      const e = o + p + 2 + i * 12; if (e + 12 > b.length) break;
      const tag = u16(e), ty = u16(e + 2), c = u32(e + 4), len = (T[ty] || 1) * c, at = len <= 4 ? e + 8 : o + u32(e + 8);
      if (at + len > b.length || len > 100000) continue;
      if (ty === 2) out[tag] = b.toString('latin1', at, at + c).replace(/\0.*$/s, '').trim();
      else if (ty === 3) out[tag] = u16(at);
      else if (ty === 4) out[tag] = u32(at);
      else if (ty === 5) { const v = []; for (let k = 0; k < c; k++) { const d = u32(at + k * 8 + 4); v.push(d ? u32(at + k * 8) / d : 0); } out[tag] = v; }
    }
    return out;
  }
  const a = ifd(u32(o + 4)), e = a[0x8769] ? ifd(a[0x8769]) : {}, g = a[0x8825] ? ifd(a[0x8825]) : {}, r = {};
  r.t = dateExif(e[0x9003]) || dateExif(e[0x9004]) || dateExif(a[0x0132]) || dateExif(g[0x1d] ? g[0x1d] + ' 12:00:00' : '');
  if (r.t && !dateExif(e[0x9003]) && !dateExif(e[0x9004])) r.fa = 1; // date faible : celle du fichier, pas de la prise de vue (un document fait à partir d'un ancien modèle garde la date du modèle)
  const deg = (v) => (Array.isArray(v) && v.length ? v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600 : null);
  let la = deg(g[2]), lo = deg(g[4]);
  if (la !== null && lo !== null && (la || lo) && la <= 90 && lo <= 180) {
    r.la = +(/^S/i.test(g[1] || '') ? -la : la).toFixed(6); r.lo = +(/^W/i.test(g[3] || '') ? -lo : lo).toFixed(6);
  }
  if (a[0x0110]) r.ap = String(a[0x0110]).slice(0, 40);
  return r;
}

function lireDebut(f, n) {
  const fd = fs.openSync(f, 'r');
  try { const b = Buffer.alloc(Math.min(n, fs.fstatSync(fd).size)); let p = 0, k; while (p < b.length && (k = fs.readSync(fd, b, p, b.length - p, p)) > 0) p += k; return b.subarray(0, p); } finally { fs.closeSync(fd); }
}
// Le bloc EXIF (« II*\0 » ou « MM\0* ») est au début du fichier, en JPEG comme en HEIC.
function image(f) {
  const b = lireDebut(f, 4 << 20), t0 = b.toString('latin1', 0, 4);
  if (t0 === 'II*\0' || t0 === 'MM\0*') { try { return tiff(b, 0); } catch (e) { return {}; } }
  let p = -1;
  for (let i = 0; i < 20; i++) {
    p = b.indexOf('Exif\0\0', p + 1, 'latin1'); if (p < 0) break;
    const h = b.toString('latin1', p + 6, p + 10);
    if (h === 'II*\0' || h === 'MM\0*') { try { const r = tiff(b, p + 6); if (r.t || r.la !== undefined) return r; } catch (e) { /* bloc abîmé */ } }
  }
  // HEIC écrits par d'autres appareils : bloc sans l'étiquette « Exif », parfois à la fin du fichier
  if (t0.length === 4 && b.toString('latin1', 4, 8) === 'ftyp') {
    const n = fs.statSync(f).size, fin = n > b.length ? lireFin(f, 1 << 20) : null;
    for (const c of fin ? [b, fin] : [b]) for (const s of ['MM\0*\0\0\0\x08', 'II*\0\x08\0\0\0']) {
      const q = c.indexOf(s, 0, 'latin1'); if (q >= 0) { try { const r = tiff(c, q); if (r.t || r.la !== undefined) return r; } catch (e) { /* bloc abîmé */ } }
    }
  }
  return cachee(b);
}
// Sans bloc EXIF daté, la date est parfois écrite ailleurs : XMP (captures d'écran de l'iPhone, photos retouchées), bloc EXIF des PNG, IPTC.
function cachee(b) {
  const s = b.toString('latin1'), x = ['exif:DateTimeOriginal', 'photoshop:DateCreated', 'xmp:CreateDate'];
  for (const n of x) { const m = new RegExp(n + '(?:\\s*=\\s*["\']|>)\\s*(\\d{4}-\\d\\d-\\d\\d)(?:T(\\d\\d:\\d\\d)(:\\d\\d)?)?').exec(s), t = m && dateExif(m[1] + ' ' + (m[2] || '12:00') + (m[3] || ':00')); if (t) return n === x[0] ? { t } : { t, fa: 1 }; }
  const p = b.toString('latin1', 1, 4) === 'PNG' ? s.indexOf('eXIf') : -1; if (p > 0) { try { const r = tiff(b, p + 4); if (r.t || r.la !== undefined) return r; } catch (e) { /* bloc abîmé */ } }
  const i = /\x1c\x02\x37\x00\x08(\d{4})(\d\d)(\d\d)/.exec(s), t = i && dateExif(i[1] + '-' + i[2] + '-' + i[3] + ' 12:00:00'); return t ? { t, fa: 1 } : {};
}
function lireFin(f, n) { const fd = fs.openSync(f, 'r'); try { const t = fs.fstatSync(fd).size, b = Buffer.alloc(Math.min(n, t)); return b.subarray(0, fs.readSync(fd, b, 0, b.length, t - b.length)); } finally { fs.closeSync(fd); } }

function video(f) {
  return new Promise((ok) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags', '-of', 'json', '--', f].filter((x) => x !== '--'), { timeout: 60000, maxBuffer: 1 << 20 }, (err, out) => {
      if (err) return ok({});
      let F = {}; try { F = JSON.parse(out).format || {}; } catch (e) {}
      const g = {}; Object.entries(F.tags || {}).forEach(([k, v]) => { g[k.toLowerCase()] = String(v); });
      const r = {}; if (+F.duration) r.d = Math.round(+F.duration * 10) / 10;
      const q = g['com.apple.quicktime.creationdate']; // porte l'heure locale et son décalage
      if (q) r.t = dateExif(q);
      if (!r.t && g.creation_time) { const t = Date.parse(g.creation_time); if (t > 0) r.t = murale(t); }
      const l = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(g['com.apple.quicktime.location.iso6709'] || g.location || '');
      if (l && (+l[1] || +l[2]) && Math.abs(l[1]) <= 90) { r.la = +l[1]; r.lo = +l[2]; }
      if (g['com.apple.quicktime.model']) r.ap = g['com.apple.quicktime.model'].slice(0, 40);
      ok(r);
    });
  });
}
// date écrite dans le nom : IMG_20190714_183000.jpg, IMG-20190714-WA0001.jpg, Screenshot 2020-01-02…
function dateNom(n) {
  const m = /(?:^|[^0-9])((?:19|20)\d\d)[-_.]?([01]\d)[-_.]?([0-3]\d)(?:[-_ T.]*([0-2]\d)[-_.:h]?([0-5]\d)[-_.:m]?([0-5]\d))?(?![0-9]{3})/.exec(n);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0));
}
const type = (n) => (IMG.test(n) ? 'p' : VID.test(n) ? 'v' : null);
async function lire(f, nom) { try { return type(nom) === 'v' ? await video(f) : image(f); } catch (e) { return {}; } }
// largeur et hauteur, lues dans l'en-tête (null si inconnu)
function dimJpeg(f) {
  const fd = fs.openSync(f, 'r'), b = Buffer.alloc(10); try {
    if (fs.readSync(fd, b, 0, 2, 0) !== 2 || b.readUInt16BE(0) !== 0xffd8) return null;
    for (let p = 2, k = 0; k < 200; k++) {
      if (fs.readSync(fd, b, 0, 9, p) !== 9 || b[0] !== 0xff) return null; const m = b[1]; if (m === 0xff) { p++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const h = b.readUInt16BE(5), w = b.readUInt16BE(7); return w && h ? [w, h] : null; }
      if (m === 0xda || m === 0xd9) return null; p += 2 + b.readUInt16BE(2);
    }
  } finally { fs.closeSync(fd); } return null;
}
function dimensions(f) { if (/\.(heic|heif)$/i.test(f)) { try { return Promise.resolve(heic.dimensions(f)); } catch (e) { /* autre genre : outil ordinaire */ } } try { const d = dimJpeg(f); if (d) return Promise.resolve(d); } catch (e) { return Promise.resolve(null); } return new Promise((ok) => execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { timeout: 30000 }, (e, out) => { const m = /^(\d+),(\d+)/.exec(out || ''); if (m && !/\.(heic|heif|avif)$/i.test(f)) return ok([+m[1], +m[2]]); execFile('vipsheader', ['-a', f], { timeout: 30000 }, (x, t) => { const w = /^width: (\d+)/m.exec(t || ''), h = /^height: (\d+)/m.exec(t || ''); ok(w && h ? [+w[1], +h[1]] : null); }); })); }
module.exports = { SANS_DATE, lire, type, murale, dateNom, tiff, dimensions };
