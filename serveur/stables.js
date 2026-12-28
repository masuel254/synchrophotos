// Vidéos qui tremblent : la Freebox en prépare une version plus stable, à part. L'original et la copie lisible ne changent pas.
// Deux passages par morceau de 30 secondes : d'abord mesurer comment l'appareil a bougé, puis redresser chaque image. Chaque morceau déborde de 3 secondes de chaque côté,
// pour que la correction soit la même d'un morceau à l'autre. Un morceau fini reste sur le disque : après un redémarrage, seul celui en cours est à refaire.
'use strict';
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const L = 30, BORD = 3, dors = (n) => new Promise((r) => setTimeout(r, n));
const REDRESSE = 'smoothing=45:optzoom=0:zoom=8:crop=keep:interpol=bilinear', MESURE = 'shakiness=8:accuracy=4:stepsize=12';

class Stables {
  // occupe() : '' ou la raison d'attendre, montrée à l'écran. fichier(i) : l'original ; son(i) : le fichier dont on reprend le son 
  constructor(mag, { fichier, son, occupe, place, repos = 60e3 }) {
    Object.assign(this, { mag, fichier, son, occupe, place, repos }); this.dos = path.join(mag.prive, 'stables'); this.f = path.join(mag.prive, 'stables.json'); this.e = {}; this.actif = false; this.fin = false; this.p = null; this.cours = null;
    try { this.e = JSON.parse(fs.readFileSync(this.f, 'utf8')); } catch (e) { /* jamais demandé */ }
  }
  // quelqu'un attend une stabilisation : le travail de fond lui laisse la place
  attend() { return !!this.cours || Object.values(this.e).some((e) => e.e === 'a' && !(e.q > Date.now())); }
  ecrire() { const n = this.f + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.e)); fs.renameSync(n, this.f); }
  video(id) { return path.join(this.dos, id.slice(0, 2), id + '.mp4'); }
  morceaux(id) { return path.join(this.dos, id.slice(0, 2), id + '.suite'); }
  demander(i) { const e = this.e[i.id]; if (!e || e.e === 'ko') { this.e[i.id] = { e: 'a', d: i.d || 0, t: Date.now() }; this.ecrire(); } this.tic(); return this.etat(i.id); }
  etat(id) {
    const e = this.e[id]; if (!e) return { etat: 'non' }; const n = this.total(e), r = { etat: e.e === 'a' && this.cours && this.cours.id === id ? 'cours' : e.e === 'a' ? 'attend' : e.e, dit: e.dit }; if (e.e !== 'a') return r;
    let k = 0; while (k < n && fs.existsSync(this.morceau(id, k))) k++; r.pct = Math.min(99, Math.floor(k / n * 100)); r.faits = k; r.total = n; r.raison = (e.q > Date.now() ? 'une partie n\'a pas marché, nouvel essai dans une minute' : this.occupe()) || (r.etat === 'attend' && this.souci) || ''; const c = r.etat === 'cours' && this.cours; r.reste = c && c.n ? Math.round((Date.now() - c.t) / c.n * (n - k) / 1000) : null; return r;
  }
  total(e) { return Math.max(1, Math.ceil(e.d / L - 0.02)); }
  morceau(id, k) { return path.join(this.morceaux(id), String(k).padStart(4, '0') + '.ts'); }
  oter(id) { if (this.cours && this.cours.id === id) this.tuer(); delete this.e[id]; this.ecrire(); fs.rmSync(this.morceaux(id), { recursive: true, force: true }); fs.rmSync(this.video(id), { force: true }); }
  tuer() { if (this.cours) this.cours.lache = true; if (this.p) { try { this.p.kill('SIGCONT'); } catch (e) { /* fini */ } this.p.kill('SIGKILL'); } }
  arreter() { this.fin = true; this.tuer(); }
  lancer(args, limite = 1800e3) {
    return new Promise((ok) => {
      const p = this.p = spawn('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '1', '-filter_threads', '1', ...args], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = '', pause = false, reste = limite / 2000;
      p.stderr.on('data', (b) => { if (err.length < 2000) err += b; }); const v = setInterval(() => { const o = !!this.occupe(); if (o !== pause) { pause = o; p.kill(o ? 'SIGSTOP' : 'SIGCONT'); } if (!pause && --reste < 0) p.kill('SIGKILL'); }, 2000); // une photo arrive, ou une vidéo se convertit : elle passe avant
      const fini = (code) => { clearInterval(v); this.p = null; ok({ code, err }); }; p.on('error', () => fini(-1)); p.on('close', fini);
    });
  }
  async un(i, e, k) {
    const f = this.morceau(i.id, k), t = f + '.neuf', trf = path.join(this.mag.tmp, 'stable-' + i.id + '.trf'), T = k * L, a = Math.max(0, T - BORD), de = T - a, src = [...(a ? ['-ss', a.toFixed(3)] : []), '-t', (de + L + BORD).toFixed(3), '-i', this.fichier(i)], dernier = k === this.total(e) - 1;
    const forme = "yadif=deint=interlaced,scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p"; fs.mkdirSync(path.dirname(f), { recursive: true });
    try {
      let r = await this.lancer([...src, '-map', '0:v:0', '-an', '-vsync', 'vfr', '-vf', forme + `,vidstabdetect=${MESURE}:result=${trf}`, '-f', 'null', '-']); if (r.code !== 0) return r; let vide = false; try { vide = fs.statSync(trf).size < 40; } catch (x) { vide = true; }
      const coupe = `trim=start=${Math.max(0, de - 0.001).toFixed(3)}` + (dernier ? '' : `:end=${(de + L - 0.001).toFixed(3)}`);
      r = await this.lancer([...src, '-map', '0:v:0', '-an', '-vsync', 'vfr', '-vf', forme + (vide ? '' : `,vidstabtransform=input=${trf}:${REDRESSE}`) + ',' + coupe, '-c:v', 'libx264', '-preset', 'superfast', '-crf', '20', '-x264-params', 'rc-lookahead=0:sync-lookahead=0:bframes=0:ref=1:threads=1', '-force_key_frames', 'expr:gte(t+0.001,n_forced*2)', '-output_ts_offset', a.toFixed(3), '-muxdelay', '0', '-muxpreload', '0', '-f', 'mpegts', t]);
      if (r.code === 0) { if (!fs.existsSync(t)) fs.writeFileSync(t, ''); fs.renameSync(t, f); } return r;
    } finally { fs.rmSync(trf, { force: true }); fs.rmSync(t, { force: true }); }
  }
  async assembler(i, e) {
    const f = this.video(i.id), t = path.join(this.mag.tmp, 'stable-' + i.id + '.mp4'), liste = path.join(this.morceaux(i.id), 'liste'), q = Buffer.alloc(1 << 20), h = fs.openSync(liste, 'w');
    try { for (let k = 0; k < this.total(e); k++) { const g = fs.openSync(this.morceau(i.id, k), 'r'); try { for (let n; (n = fs.readSync(g, q, 0, q.length, null));) fs.writeSync(h, q, 0, n); } finally { fs.closeSync(g); } await dors(20); } } finally { fs.closeSync(h); }
    try {
      const son = this.son(i), copie = /\.mp4$/i.test(son), r = await this.lancer(['-f', 'mpegts', '-i', liste, '-i', son, '-map', '0:v:0', '-map', '1:a:0?', '-c:v', 'copy', ...(copie ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k', '-ac', '2']), '-movflags', '+faststart', t], 3600e3); let s = 0; try { s = fs.statSync(t).size; } catch (x) { /* rien */ }
      if (r.code === 0 && s > 1000) { fs.renameSync(t, f); fs.rmSync(this.morceaux(i.id), { recursive: true, force: true }); return r; } return { code: r.code || -2, err: r.err };
    } finally { fs.rmSync(t, { force: true }); }
  }
  async tic() {
    if (this.actif || this.fin) return; this.actif = true; this.souci = '';
    try {
      for (const id of Object.keys(this.e)) { const i = this.mag.items.get(id); if (!i || i.z) this.oter(id); }
      while (!this.fin) {
        const id = Object.keys(this.e).filter((x) => this.e[x].e === 'a' && !(this.e[x].q > Date.now()) && !this.mag.items.get(x).x).sort((x, y) => this.e[x].t - this.e[y].t)[0]; if (!id || this.occupe()) break; const i = this.mag.items.get(id), e = this.e[id]; this.place(Math.min(i.s, 1e9)); this.cours = { id, t: Date.now(), n: 0 }; const c = this.cours; let r = { code: 0 };
        for (let k = 0; k < this.total(e) && r.code === 0 && !c.lache; k++) { if (fs.existsSync(this.morceau(id, k))) continue; r = await this.un(i, e, k); if (r.code === 0) { c.n++; e.n = 0; } } if (r.code === 0 && !c.lache) r = await this.assembler(i, e); this.cours = null; if (c.lache || this.fin || this.e[id] !== e) continue;
        if (r.code === 0) { this.e[id] = { e: 'fait' }; i.sb = 1; this.mag.ecrire([i], true); } else { console.error('Stabilisation :', id, r.code, String(r.err).slice(0, 300)); e.n = (e.n || 0) + 1; e.q = Date.now() + this.repos; if (e.n >= 3) { this.e[id] = { e: 'ko', dit: String(r.err || '').replace(/(^|[\s'"])\/[^\n:]*[/]/g, '$1').split('\n').filter(Boolean).slice(0, 1).join('').slice(0, 200) || 'code ' + r.code }; fs.rmSync(this.morceaux(id), { recursive: true, force: true }); } } this.ecrire();
      }
    } catch (e) { this.souci = String(e.message); console.error('Stabilisation :', e.message); } finally { this.actif = false; this.cours = null; if (!this.fin && this.attend()) setTimeout(() => this.tic(), 10e3).unref(); } // occupée : on repasse vite
  }
}
module.exports = { Stables };
