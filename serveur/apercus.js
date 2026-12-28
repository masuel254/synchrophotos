// Aperçus d'une vidéo pour la barre de lecture : une seule image, faite de petites vues prises tout au long de la vidéo, dix par ligne.
// Préparée quand la vidéo est ouverte, une à la fois et en dernière priorité, puis gardée. La vidéo n'est jamais modifiée.
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const MIN = 15, COL = 10, MAX = 200, GROS = 3e9;

class Apercus {
  constructor(mag, { fichier, occupe }) { Object.assign(this, { mag, fichier, occupe }); this.dos = path.join(mag.prive, 'apercus'); this.file = []; this.actif = false; this.rates = new Set(); this.p = null; }
  image(id) { return path.join(this.dos, id.slice(0, 2), id + '.jpg'); }
  // combien de vues, et combien de secondes entre deux : ne dépend que de la durée
  plan(i) { const pas = Math.max(1, Math.ceil(i.d / MAX * 10) / 10), n = Math.ceil(i.d / pas); return { n, pas, col: COL, lignes: Math.ceil(n / COL) }; }
  demander(i) {
    if (i.k !== 'v' || i.z || !(i.d >= MIN) || i.s > GROS || this.rates.has(i.id)) return { etat: 'sans' }; const pret = fs.existsSync(this.image(i.id)); if (!pret) { this.file = [i.id, ...this.file.filter((x) => x !== i.id)].slice(0, 5); this.tic(); } return { etat: pret ? 'pret' : 'attend', ...this.plan(i) };
  }
  async tic() {
    if (this.actif) return; this.actif = true;
    try { while (this.file.length) { if (this.occupe()) break; const i = this.mag.items.get(this.file.shift()); if (i && !i.z && !fs.existsSync(this.image(i.id)) && !await this.faire(i)) this.rates.add(i.id); } } catch (e) { console.error('Aperçus :', e.message); } finally { this.actif = false; }
  }
  // seules les images complètes de la vidéo sont décodées : quelques secondes suffisent
  faire(i) {
    const { pas, lignes } = this.plan(i), f = this.image(i.id), t = path.join(this.mag.tmp, 'apercu-' + i.id + '.jpg'); fs.mkdirSync(path.dirname(f), { recursive: true });
    return new Promise((ok) => {
      const p = this.p = spawn('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '1', '-filter_threads', '1', '-skip_frame', 'nokey', '-i', this.fichier(i), '-map', '0:v:0', '-vf', `fps=1/${pas},scale=160:160:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,tile=${COL}x${lignes}`, '-frames:v', '1', '-q:v', '6', t], { stdio: 'ignore' }), m = setTimeout(() => p.kill('SIGKILL'), 600e3);
      const fini = (c) => { clearTimeout(m); this.p = null; let bon = false; try { bon = c === 0 && fs.statSync(t).size > 500; if (bon) fs.renameSync(t, f); else fs.rmSync(t, { force: true }); } catch (e) { bon = false; } ok(bon); }; p.on('error', () => fini(-1)); p.on('close', fini);
    });
  }
  arreter() { this.file = []; if (this.p) this.p.kill('SIGKILL'); }
  oublier(id) { fs.rmSync(this.image(id), { force: true }); }
}
module.exports = { Apercus };
