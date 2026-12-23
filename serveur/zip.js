// Lecture d'une archive ZIP (y compris de plus de 4 Go) sans la décompresser sur le disque.
'use strict';
const fsp = require('fs/promises'), fs = require('fs'), zlib = require('zlib'), { Transform, pipeline } = require('stream');
const TAB = new Int32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; TAB[i] = c; }
function crc(b, c) { c = ~c; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c; }

async function lire(fh, pos, n) { const b = Buffer.alloc(n); let p = 0; while (p < n) { const r = await fh.read(b, p, n - p, pos + p); if (!r.bytesRead) throw new Error('archive incomplète'); p += r.bytesRead; } return b; }

async function sommaire(f) {
  const fh = await fsp.open(f, 'r');
  try {
    const taille = (await fh.stat()).size, n = Math.min(taille, 65557 + 20), q = await lire(fh, taille - n, n);
    let e = q.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')); if (e < 0) throw new Error('archive incomplète');
    let nb = q.readUInt16LE(e + 10), long = q.readUInt32LE(e + 12), deb = q.readUInt32LE(e + 16);
    if (nb === 0xffff || long === 0xffffffff || deb === 0xffffffff) {
      if (e < 20 || q.toString('latin1', e - 20, e - 16) !== 'PK\x06\x07') throw new Error('archive illisible');
      const z = await lire(fh, Number(q.readBigUInt64LE(e - 12)), 56);
      nb = Number(z.readBigUInt64LE(32)); long = Number(z.readBigUInt64LE(40)); deb = Number(z.readBigUInt64LE(48));
    }
    if (deb + long > taille || long > 200e6) throw new Error('archive incomplète');
    const c = await lire(fh, deb, long), out = [];
    for (let p = 0, i = 0; i < nb && p + 46 <= c.length; i++) {
      if (c.readUInt32LE(p) !== 0x02014b50) throw new Error('archive illisible');
      const m = c.readUInt16LE(p + 10), k = c.readUInt32LE(p + 16); let cs = c.readUInt32LE(p + 20), us = c.readUInt32LE(p + 24), o = c.readUInt32LE(p + 42);
      const ln = c.readUInt16LE(p + 28), lx = c.readUInt16LE(p + 30), lc = c.readUInt16LE(p + 32), nom = c.toString('utf8', p + 46, p + 46 + ln);
      for (let x = p + 46 + ln, fin = x + lx; x + 4 <= fin;) {
        const id = c.readUInt16LE(x), l = c.readUInt16LE(x + 2); let y = x + 4;
        if (id === 1) { if (us === 0xffffffff) { us = Number(c.readBigUInt64LE(y)); y += 8; } if (cs === 0xffffffff) { cs = Number(c.readBigUInt64LE(y)); y += 8; } if (o === 0xffffffff) o = Number(c.readBigUInt64LE(y)); }
        x += 4 + l;
      }
      if (!nom.endsWith('/')) out.push({ nom, m, k, cs, us, o });
      p += 46 + ln + lx + lc;
    }
    return out;
  } finally { await fh.close(); }
}
// Flux du contenu d'un fichier de l'archive, taille et somme de contrôle vérifiées.
async function ouvrir(f, e) {
  const fh = await fsp.open(f, 'r'); let h; try { h = await lire(fh, e.o, 30); } finally { await fh.close(); }
  const deb = e.o + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  if (e.m !== 0 && e.m !== 8) throw new Error('compression inconnue');
  let n = 0, k = 0;
  const verif = new Transform({
    transform(b, _, cb) { n += b.length; k = crc(b, k); if (n > e.us) return cb(new Error('fichier abîmé dans l\'archive')); cb(null, b); },
    flush(cb) { cb(n === e.us && (k >>> 0) === e.k ? null : new Error('fichier abîmé dans l\'archive')); },
  });
  if (!e.cs) { verif.end(); return verif; }
  const src = fs.createReadStream(f, { start: deb, end: deb + e.cs - 1, highWaterMark: 262144 });
  const cb = () => {}; // les erreurs sont transmises au dernier flux
  if (e.m === 8) pipeline(src, zlib.createInflateRaw(), verif, cb); else pipeline(src, verif, cb);
  return verif;
}
module.exports = { sommaire, ouvrir };
