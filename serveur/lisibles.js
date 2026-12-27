// Vidéos que l'iPhone ne sait pas lire (anciens appareils photo : AVI, Motion JPEG, MPEG…). La Freebox regarde le format de chaque vidéo, puis prépare une copie en H.264.
// L'original ne change jamais. Une seule conversion à la fois, sur un seul processeur et en dernière priorité ; elle se met en pause quand des photos arrivent.
'use strict';
const fs = require('fs'), path = require('path'), { spawn, execFile } = require('child_process');
const SONS = ['aac', 'mp3', 'alac', 'ac3', 'eac3', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le'], dors = (n) => new Promise((r) => setTimeout(r, n));
const NOMS = { mjpeg: 'Motion JPEG', mpeg4: 'DivX ou MPEG-4 ancien', msmpeg4v3: 'DivX ancien', msmpeg4v2: 'DivX ancien', mpeg1video: 'MPEG-1', mpeg2video: 'MPEG-2', wmv1: 'Windows Media', wmv2: 'Windows Media', wmv3: 'Windows Media', vc1: 'Windows Media', h263: '3GP ancien', dvvideo: 'caméscope DV', vp8: 'WebM', vp9: 'WebM', av1: 'AV1' };

// { e: 'ok' } si l'iPhone sait lire le fichier, sinon { e: 'a', v, s } : ce qu'il faut refaire, l'image (v) et le son (s). null : le fichier n'a pas répondu
const examiner = (f) => new Promise((ok) => execFile('nice', ['-n', '19', 'ffprobe', '-v', 'error', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,codec_tag_string,pix_fmt:stream_disposition=attached_pic', '-of', 'json', f], { timeout: 60000, maxBuffer: 1 << 20 }, (err, out) => {
  let j; try { j = JSON.parse(out); } catch (e) { return ok(null); } if (err || !j.format) return ok(null);
  const l = j.streams || [], v = l.find((x) => x.codec_type === 'video' && !(x.disposition && x.disposition.attached_pic)), a = l.find((x) => x.codec_type === 'audio'); if (!v) return ok({ e: 'ko' });
  const image = (v.codec_name === 'h264' && /^yuvj?420p$/.test(v.pix_fmt || '')) || (v.codec_name === 'hevc' && /^yuvj?420p(10le)?$/.test(v.pix_fmt || '')), son = !a || SONS.includes(a.codec_name), boite = /mp4/.test(j.format.format_name || '') && !(v.codec_name === 'hevc' && v.codec_tag_string !== 'hvc1');
  ok(image && son && boite ? { e: 'ok' } : { e: 'a', c: v.codec_name, v: image ? 0 : 1, s: son ? 0 : 1, d: +j.format.duration || 0 });
}));

class Lisibles {
  constructor(mag, { occupe, place }) {
    Object.assign(this, { mag, occupe, place }); this.f = path.join(mag.prive, 'lisibles.json'); this.dos = path.join(mag.prive, 'lisibles'); this.e = {}; this.presse = []; this.actif = false; this.cours = null; this.fin = false;
    try { this.e = JSON.parse(fs.readFileSync(this.f, 'utf8')); } catch (x) { /* jamais lancé */ }
  }
  ecrire() { const n = this.f + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.e)); fs.renameSync(n, this.f); }
  copie(id) { return path.join(this.dos, id.slice(0, 2), id + '.mp4'); }
  montrable(i) { return !!i && i.k === 'v' && !i.z && !i.x && !i.vd; }
  // demandée depuis l'appli : elle passe devant. « forcer » : l'iPhone refuse un fichier qui paraît bon
  async demander(id, forcer) {
    const i = this.mag.items.get(id); if (!this.montrable(i)) return null; let e = this.e[id]; if (!e || (e.e === 'ko' && forcer)) { e = await examiner(this.mag.chemin(i)) || { e: 'ko' }; this.e[id] = e; }
    if (e.e === 'ok' && forcer) e = this.e[id] = { e: 'a', v: 1, s: 1, d: i.d || 0 }; if (e.e === 'a' && !this.presse.includes(id)) { this.presse.push(id); if (this.cours && !this.cours.presse && this.cours.id !== id) this.lacher(); else if (this.cours && this.cours.id === id) { this.cours.presse = true; this.reprendre(); } this.tic(); }
    this.ecrire(); return this.etat(id);
  }
  etat(id) { const e = this.e[id] || {}, c = this.cours && this.cours.id === id ? this.cours : null; return { etat: e.e === 'a' ? (c ? 'cours' : 'attend') : e.e || 'inconnu', format: NOMS[e.c] || (e.c ? e.c.toUpperCase() : ''), pct: c ? c.pct : 0, reste: c && c.pct >= 3 ? Math.round((Date.now() - c.t) / c.pct * (100 - c.pct) / 1000) : null, courte: e.courte }; }
  reprendre() { if (this.cours && this.cours.pause) { this.cours.pause = false; try { this.cours.p.kill('SIGCONT'); } catch (e) { /* déjà fini */ } } }
  lacher() { const c = this.cours; if (!c) return; c.lache = true; this.reprendre(); c.p.kill('SIGKILL'); }
  arreter() { this.fin = true; this.lacher(); }
  async convertir(i, e, presse) {
    this.place(Math.min(i.s, 5e8)); const f = this.copie(i.id), t = path.join(this.mag.tmp, 'lisible-' + i.id + '.mp4'); fs.mkdirSync(path.dirname(f), { recursive: true });
    const image = e.v ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-x264-params', 'rc-lookahead=10:threads=1', '-vf', "yadif=deint=interlaced,scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p"] : ['-c:v', 'copy', ...(e.c === 'hevc' ? ['-tag:v', 'hvc1'] : [])], son = e.s || e.v ? ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'] : ['-c:a', 'copy'];
    const p = spawn('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', this.mag.chemin(i), '-map', '0:v:0', '-map', '0:a:0?', '-dn', '-sn', ...image, ...son, '-movflags', '+faststart', '-progress', 'pipe:1', t], { stdio: ['ignore', 'pipe', 'pipe'] });
    const c = this.cours = { id: i.id, p, pct: 0, t: Date.now(), presse, pause: false, vu: Date.now() }, d = e.d || i.d || 0; let us = 0, err = '';
    p.stdout.on('data', (b) => { c.vu = Date.now(); for (const m of String(b).matchAll(/out_time_us=([0-9]+)/g)) us = +m[1]; if (d) c.pct = Math.min(99, Math.floor(us / 1e4 / d)); }); p.stderr.on('data', (b) => { if (err.length < 2000) err += b; });
    const veille = setInterval(() => { // les photos qui arrivent passent avant ; ffmpeg muet depuis 10 minutes : on arrête
      const o = !c.presse && this.occupe(); if (o && !c.pause) { c.pause = true; p.kill('SIGSTOP'); } else if (!o && c.pause) { this.reprendre(); c.vu = Date.now(); } if (!c.pause && Date.now() - c.vu > 600e3) p.kill('SIGKILL'); }, 2000);
    const code = await new Promise((ok) => { p.on('error', () => ok(-1)); p.on('close', ok); }); clearInterval(veille); this.cours = null;
    try {
      if (c.lache) return false; let bon = false; try { bon = code === 0 && fs.statSync(t).size > 1000 && us > 0; } catch (x) { /* rien d'écrit */ } if (i.z) return true;
      if (!bon) { console.error('Vidéo impossible à préparer :', i.id, code, err.slice(0, 300)); this.e[i.id] = { e: 'ko', c: e.c }; }
      else { fs.renameSync(t, f); this.e[i.id] = { e: 'fait', c: e.c, courte: d > 2 && us / 1e6 < d * 0.95 ? 1 : undefined }; i.vl = 1; this.mag.ecrire([i], true); } // « courte » : le fichier d'origine s'arrête avant la durée qu'il annonce
      this.ecrire(); return true;
    } finally { fs.rmSync(t, { force: true }); }
  }
  async tic() {
    if (this.actif || this.fin) return; this.actif = true;
    try {
      let neuf = 0; for (const i of [...this.mag.items.values()]) { // d'abord, le format de chaque vidéo : quelques dixièmes de seconde chacune
        if (this.fin || this.presse.length || this.occupe()) break; if (!this.montrable(i) || this.e[i.id]) continue; const e = await examiner(this.mag.chemin(i)); if (!e && !fs.existsSync(path.join(this.mag.prive, 'disque'))) break; this.e[i.id] = e || { e: 'ko' }; if (++neuf % 100 === 0) this.ecrire(); await dors(50);
      } if (neuf) this.ecrire();
      for (const id of Object.keys(this.e)) { const i = this.mag.items.get(id); if (i && !i.z) continue; if (this.e[id].e === 'fait') fs.rmSync(this.copie(id), { force: true }); delete this.e[id]; } // vidéo effacée par son propriétaire : la copie part aussi
      while (!this.fin) {
        const presse = this.presse.length > 0, id = presse ? this.presse.shift() : this.occupe() ? null : Object.keys(this.e).find((x) => this.e[x].e === 'a' && this.montrable(this.mag.items.get(x))); if (!id) break; const i = this.mag.items.get(id), e = this.e[id]; if (!this.montrable(i) || !e || e.e !== 'a') continue; await this.convertir(i, e, presse); }
    } catch (e) { console.error('Vidéos lisibles :', e.message); } finally { this.actif = false; } if (this.presse.length && !this.fin) setTimeout(() => this.tic(), 5000).unref();
  }
  resume() { let total = 0, vues = 0, anciennes = 0, pretes = 0, ko = 0, courtes = 0; for (const i of this.mag.items.values()) { if (!this.montrable(i)) continue; total++; const e = this.e[i.id]; if (!e) continue; vues++; if (e.e === 'ok') continue; if (e.e === 'ko') { ko++; continue; } anciennes++; if (e.e === 'fait') { pretes++; if (e.courte) courtes++; } } return { total, vues, anciennes, pretes, ko, courtes }; }
}
module.exports = { Lisibles, examiner };
