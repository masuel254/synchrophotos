// Outils d'image, toujours en priorité basse. Si la mémoire manque, c'est l'outil qui s'arrête, jamais le serveur.
'use strict';
const fs = require('fs'), { execFile } = require('child_process'), heic = require('./heic'), meta = require('./meta');
const lancer = (c, a, o) => new Promise((ok) => execFile('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', c, ...a], Object.assign({ timeout: 60000, maxBuffer: 1 << 20 }, o), (e, out) => ok(e ? null : out)));
const plein = (f) => { try { return fs.statSync(f).size > 200; } catch (e) { return false; } };
const oter = (f) => { try { fs.unlinkSync(f); } catch (e) { /* déjà absent */ } };

// photo réduite, droite, en couleurs ordinaires. « taille » et « options » sont celles de vipsthumbnail ; « cote » : grand côté voulu.
async function reduire(f, sortie, cote, taille, options) {
  const vips = async (src, extra) => { oter(sortie); return (await lancer('vipsthumbnail', [src, '--vips-concurrency=1', '-s', taille, ...extra, '-o', sortie + (options || '')])) !== null && plein(sortie); };
  if (/\.(heic|heif)$/i.test(f)) {
    const t = sortie + '.carreaux.ppm', p = sortie + '.icc';
    try {
      const r = await heic.reduire(f, t, cote);
      if (r.icc) { fs.writeFileSync(p, r.icc); if (await vips(t, ['-i', p, '-e', 'srgb'])) return true; }
      if (await vips(t, [])) return true;
    } catch (e) { /* autre genre de HEIC : méthode ordinaire, si la photo n'est pas trop grande */ } finally { oter(t); oter(p); }
    const d = await meta.dimensions(f); if (!d || d[0] * d[1] > 16e6) return false;
  }
  return (await vips(f, ['-e', 'srgb'])) || vips(f, []);
}
module.exports = { lancer, reduire, plein };
