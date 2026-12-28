// Vidéos que l'iPhone ne sait pas lire (anciens appareils photo : AVI, Motion JPEG, MPEG…). La Freebox regarde le format de chaque vidéo, puis prépare une copie en H.264.
// L'original ne change jamais. Une seule conversion à la fois, sur un seul processeur et en dernière priorité ; elle se met en pause quand des photos arrivent.
'use strict';
const fs = require('fs'), path = require('path'), { spawn, execFile } = require('child_process');
const SONS = ['aac', 'mp3', 'alac', 'ac3', 'eac3', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le'], MORCEAU = 30, dors = (n) => new Promise((r) => setTimeout(r, n));
const NOMS = { mjpeg: 'Motion JPEG', mpeg4: 'DivX ou MPEG-4 ancien', msmpeg4v3: 'DivX ancien', msmpeg4v2: 'DivX ancien', mpeg1video: 'MPEG-1', mpeg2video: 'MPEG-2', wmv1: 'Windows Media', wmv2: 'Windows Media', wmv3: 'Windows Media', vc1: 'Windows Media', h263: '3GP ancien', dvvideo: 'caméscope DV', vp8: 'WebM', vp9: 'WebM', av1: 'AV1' };

// { e: 'ok' } si l'iPhone sait lire le fichier, sinon { e: 'a', v, s } : ce qu'il faut refaire, l'image (v) et le son (s). null : le fichier n'a pas répondu
const examiner = (f, info = {}) => new Promise((ok) => execFile('nice', ['-n', '19', 'ffprobe', '-v', 'error', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,codec_tag_string,pix_fmt,width,height:stream_disposition=attached_pic', '-of', 'json', f], { timeout: 60000, maxBuffer: 1 << 20 }, (err, out, dit) => {
  info.err = err && err.killed ? 'pas de réponse en une minute' : String(dit || (err && err.message) || '').trim();
  let j; try { j = JSON.parse(out); } catch (e) { return ok(null); } if (err || !j.format) return ok(null);
  const l = j.streams || [], v = l.find((x) => x.codec_type === 'video' && !(x.disposition && x.disposition.attached_pic)), a = l.find((x) => x.codec_type === 'audio'); if (v) Object.assign(info, { d: +j.format.duration || 0, w: v.width, h: v.height, c: v.codec_name, son: !!a }); if (!v) return ok({ e: 'ko' });
  const image = (v.codec_name === 'h264' && /^yuvj?420p$/.test(v.pix_fmt || '')) || (v.codec_name === 'hevc' && /^yuvj?420p(10le)?$/.test(v.pix_fmt || '')), son = !a || SONS.includes(a.codec_name), boite = /mp4/.test(j.format.format_name || '') && !(v.codec_name === 'hevc' && v.codec_tag_string !== 'hvc1');
  ok(image && son && boite ? { e: 'ok' } : { e: 'a', c: v.codec_name, v: image ? 0 : 1, s: son ? 0 : 1, d: +j.format.duration || 0, w: v.width, h: v.height, a: a ? a.codec_name : undefined });
}));

// combien de programmes le système a déjà arrêtés chez nous faute de mémoire
const manques = () => { try { const g = /^0::(.*)$/m.exec(fs.readFileSync('/proc/self/cgroup', 'utf8'))[1]; return +/^oom_kill ([0-9]+)/m.exec(fs.readFileSync(path.join('/sys/fs/cgroup', g, 'memory.events'), 'utf8'))[1]; } catch (e) { return 0; } };
// le dernier message utile de ffmpeg, sans le chemin des fichiers
const resumer = (t) => String(t || '').replace(/\[[^\]]*@ 0x[0-9a-f]+\] ?/g, '').replace(/(^|[\s'"])\/[^\n:]*[/]/g, '$1').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' / ').slice(0, 220);
const VERSION = '2'; // à changer quand la conversion change : les échecs d'avant sont oubliés et les vidéos regardées de nouveau

class Lisibles {
  constructor(mag, { occupe, place, repos = 60e3 }) {
    Object.assign(this, { mag, occupe, place, repos }); this.f = path.join(mag.prive, 'lisibles.json'); this.dos = path.join(mag.prive, 'lisibles'); this.e = {}; this.presse = []; this.actif = false; this.cours = null; this.fin = false;
    try { this.e = JSON.parse(fs.readFileSync(this.f, 'utf8')); } catch (x) { /* jamais lancé */ }
    this.renouveler();
  }
  renouveler() {
    const v = path.join(this.dos, 'version'); try { if (fs.readFileSync(v, 'utf8') === VERSION) return; } catch (x) { /* version d'avant */ }
    try { for (const [id, e] of Object.entries(this.e)) if (e.e === 'ko' || e.e === 'a') { this.oublier(id); delete this.e[id]; } this.ecrire(); fs.mkdirSync(this.dos, { recursive: true }); fs.writeFileSync(v, VERSION); } catch (x) { console.error('Vidéos lisibles :', x.message); }
  }
  ecrire() { const n = this.f + '.neuf'; fs.writeFileSync(n, JSON.stringify(this.e)); fs.renameSync(n, this.f); }
  // une fois l'original remplacé, la copie est devenue le fichier de la vidéo
  copie(id) { const i = this.mag.items.get(id); return i && i.so && i.p ? this.mag.chemin(i) : this.place0(id); }
  place0(id) { return path.join(this.dos, id.slice(0, 2), id + '.mp4'); }
  montrable(i) { return !!i && i.k === 'v' && !i.z && !i.x && !i.vd; }
  async voir(i) { const o = {}, e = await examiner(this.mag.chemin(i), o); return e && e.e !== 'ko' ? e : { e: 'ko', m: { q: fs.existsSync(this.mag.chemin(i)) ? 'format' : 'absent', dit: resumer(o.err) } }; }
  // demandée depuis l'appli : elle passe devant. « forcer » : l'iPhone refuse un fichier qui paraît bon
  async demander(id, forcer) {
    const i = this.mag.items.get(id); if (!this.montrable(i)) return null; let e = this.e[id]; if (!e || (e.e === 'ko' && forcer)) { e = await this.voir(i); this.e[id] = e; }
    if (e.e === 'ok' && forcer) e = this.e[id] = { e: 'a', v: 1, s: 1, d: i.d || 0 }; if (e.e === 'a' && !this.presse.includes(id)) { e.p = 1; if (!(e.q > Date.now())) this.presse.push(id); if (this.cours && !this.cours.presse && this.cours.id !== id) this.lacher(); else if (this.cours && this.cours.id === id) { this.cours.presse = true; this.reprendre(); } this.tic(); }
    this.ecrire(); return this.etat(id);
  }
  etat(id) { const e = this.e[id] || {}, c = this.cours && this.cours.id === id ? this.cours : null; return { etat: e.e === 'a' ? (c ? 'cours' : 'attend') : e.e || 'inconnu', format: NOMS[e.c] || (e.c ? e.c.toUpperCase() : ''), pct: c ? c.pct : e.e === 'a' && e.d ? Math.min(99, Math.floor(this.prets(id).t / e.d * 100)) : 0, reste: c && c.pct - c.de >= 3 ? Math.round((Date.now() - c.t) / (c.pct - c.de) * (100 - c.pct) / 1000) : null, courte: e.courte, muet: e.muet, essai: e.n || 0, m: e.m, video: [e.c, e.w && e.w + 'x' + e.h, e.a && 'son ' + e.a].filter(Boolean).join(', '), ou: (this.mag.items.get(id) || {}).p }; }
  reprendre() { if (this.cours && this.cours.pause) { this.cours.pause = false; try { this.cours.p.kill('SIGCONT'); } catch (e) { /* déjà fini */ } } }
  lacher() { const c = this.cours; if (!c) return; c.lache = true; this.reprendre(); c.p.kill('SIGKILL'); }
  arreter() { this.fin = true; this.lacher(); }
  // Une longue vidéo se fait par morceaux de 30 secondes, gardés sur le disque : après un redémarrage, seul le dernier est à refaire.
  morceaux(id) { return path.join(this.dos, id.slice(0, 2), id + '.suite'); }
  // ce qui est déjà prêt : les fichiers, dans l'ordre, et l'instant où reprendre. Chaque départ a son dossier, dont le nom dit où il commence (en millisecondes).
  // Un morceau commence à la première image après 30, 60, 90 s… : on reprend donc pile là. Celui coupé par l'arrêt est laissé de côté, sauf « tout », une fois arrivé au bout
  prets(id, tout) {
    const d = this.morceaux(id), l = []; let t = 0, n = []; try { n = fs.readdirSync(d); } catch (e) { return { l, t }; }
    for (const x of n.filter((q) => /^[0-9]+$/.test(q)).sort((a, b) => a - b)) {
      if (Math.abs(+x / 1000 - t) > 0.002) continue; let s = ''; try { s = fs.readFileSync(path.join(d, x, 'morceaux.csv'), 'utf8'); } catch (e) { continue; } let a = 0; // une ligne n'est écrite qu'une fois son morceau complet
      for (const m of s.matchAll(/^([0-9]+[.]ts),([0-9.]+),([0-9.]+)\n/gm)) { const f = path.join(d, x, m[1]); if (!fs.existsSync(f)) break; const z = Math.round(+m[3] / MORCEAU) * MORCEAU, net = Math.abs(+m[3] - z) < 0.5 && z > a; if (!net && +m[3] < a + MORCEAU && !tout) break; a = net ? z : +m[3]; l.push(f); } t = +x / 1000 + a;
    } return { l, t };
  }
  oublier(id) { fs.rmSync(this.morceaux(id), { recursive: true, force: true }); }
  // un ffmpeg, surveillé. Rend { code, us, err } : us = la durée écrite, en microsecondes
  async lancer(i, e, presse, args, base = 0, entree = null) {
    const m0 = manques(); let muet = false;
    const p = spawn('sh', ['-c', 'echo 1000 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 19 "$@"', 'sh', 'ffmpeg', '-nostdin', '-v', 'error', '-y', '-threads', '1', '-filter_threads', '1', ...args.slice(0, -1), '-progress', 'pipe:1', args[args.length - 1]], { stdio: ['ignore', 'pipe', 'pipe'] });
    const d = e.d || i.d || 0, c = this.cours = { id: i.id, p, pct: d ? Math.min(99, Math.floor(base / d * 100)) : 0, t: Date.now(), presse, pause: false, vu: Date.now() }; c.de = c.pct; let us = 0, err = '';
    p.stdout.on('data', (b) => { c.vu = Date.now(); for (const m of String(b).matchAll(/out_time_us=([0-9]+)/g)) us = +m[1]; if (d && !entree) c.pct = Math.max(c.pct, Math.min(99, Math.floor((base + us / 1e6) / d * 100))); }); p.stderr.on('data', (b) => { if (err.length < 2000) err += b; });
    const veille = setInterval(() => { // les photos qui arrivent passent avant ; ffmpeg muet depuis 10 minutes : on arrête (45 pour l'assemblage, qui ne dit rien pendant qu'il relit tout)
      const o = !c.presse && this.occupe(); if (o && !c.pause) { c.pause = true; p.kill('SIGSTOP'); } else if (!o && c.pause) { this.reprendre(); c.vu = Date.now(); } if (!c.pause && Date.now() - c.vu > (entree ? 2700e3 : 600e3)) { muet = true; p.kill('SIGKILL'); } }, 2000);
    const [code, signal] = await new Promise((ok) => { p.on('error', () => ok([-1])); p.on('close', (a, b) => ok([a, b])); }); clearInterval(veille); this.cours = null; return { code, us, err, lache: c.lache, q: muet ? 'muet' : manques() > m0 || signal === 'SIGKILL' || code === 137 ? 'memoire' : 'fichier' };
  }
  async convertir(i, e, presse) {
    this.place(Math.min(i.s, 5e8)); const f = this.copie(i.id), t = path.join(this.mag.tmp, 'lisible-' + i.id + '.mp4'), d = e.d || i.d || 0; fs.mkdirSync(path.dirname(f), { recursive: true });
    // grande image : réglages deux fois moins gourmands en mémoire. « doux », après un échec : image réduite, et les passages abîmés du fichier sont sautés
    const petite = !e.doux && e.w * e.h <= 520000, cote = e.doux ? 960 : 1920, tol = e.doux ? ['-fflags', '+genpts+discardcorrupt', '-err_detect', 'ignore_err'] : [], image = e.v ? ['-c:v', 'libx264', ...(petite ? ['-preset', 'veryfast', '-crf', '21', '-x264-params', 'rc-lookahead=10:threads=1'] : ['-preset', 'superfast', '-crf', e.doux ? '23' : '21', '-x264-params', 'rc-lookahead=0:sync-lookahead=0:bframes=0:ref=1:threads=1']), '-vsync', 'vfr', '-max_muxing_queue_size', '2048', '-vf', (e.doux ? '' : 'yadif=deint=interlaced,') + "scale='min(" + cote + ",iw)':'min(" + cote + ",ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p"] : ['-c:v', 'copy', ...(e.c === 'hevc' ? ['-tag:v', 'hvc1'] : [])], son = e.s || e.v ? ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'] : ['-c:a', 'copy'], choix = ['-map', '0:v:0', ...(e.muet ? ['-an'] : ['-map', '0:a:0?']), '-dn', '-sn'], F = this.mag.chemin(i);
    let r, duree = 0, avance = false;
    try {
      if (!e.v || e.brut) { r = await this.lancer(i, e, presse, [...tol, '-i', F, ...choix, ...image, ...son, '-movflags', '+faststart', t]); duree = r.us / 1e6; } // image déjà bonne : quelques secondes suffisent, pas besoin de morceaux
      else {
        const m = this.prets(i.id), ms = Math.round(m.t * 1000), D = path.join(this.morceaux(i.id), String(ms)); if (!m.l.length) this.oublier(i.id); fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D, { recursive: true }); const avant = Math.max(0, m.t - 0.001);
        r = await this.lancer(i, e, presse, [...(ms ? ['-ss', avant.toFixed(3)] : []), ...tol, '-i', F, ...choix, ...image, ...son, '-force_key_frames', 'expr:gte(t+0.001,n_forced*' + MORCEAU + ')', ...(ms ? ['-initial_offset', avant.toFixed(3)] : []), '-f', 'segment', '-segment_time', String(MORCEAU), '-segment_time_delta', '0.01', '-segment_format', 'mpegts', '-segment_list', path.join(D, 'morceaux.csv'), '-segment_list_type', 'csv', path.join(D, '%05d.ts')], m.t);
        const n = this.prets(i.id, r.code === 0); avance = n.l.length > m.l.length; if (r.lache) return false; const fini = (r.code === 0 && (avance || (ms > 0 && d && m.t > d * 0.95))) || (r.code !== 0 && r.q === 'fichier' && !avance && m.l.length > 0); // reprise juste à la fin : il peut ne rien rester à faire. Fichier abîmé, deux arrêts au même endroit : on garde tout ce qui précède
        if (fini) {
          const liste = path.join(this.morceaux(i.id), 'liste'), q = Buffer.alloc(1 << 20), h = fs.openSync(liste, 'w'); try { for (const x of n.l) { const g = fs.openSync(x, 'r'); try { for (let k; (k = fs.readSync(g, q, 0, q.length, null));) fs.writeSync(h, q, 0, k); } finally { fs.closeSync(g); } await dors(20); } } finally { fs.closeSync(h); } // les morceaux se suivent : mis bout à bout, ils font la vidéo entière
          r = await this.lancer(i, e, presse, ['-f', 'mpegts', '-i', liste, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', t], d * 0.99, liste); duree = n.t;
        } else if (r.code === 0) r.code = -2;
      }
      if (r.lache || this.fin) return false; let bon = false; try { bon = r.code === 0 && fs.statSync(t).size > 1000 && r.us > 0; } catch (x) { /* rien d'écrit */ } if (i.z) return true;
      if (!bon) { // un échec peut venir de la mémoire, d'une coupure ou du fichier : tant que ça avance, on continue ; sinon trois autres façons, de plus en plus simples, avant d'abandonner
        const m = { q: r.q, us: Math.round(r.us / 1e6 + (e.v && !e.brut ? this.prets(i.id).t : 0)), dit: resumer(r.err) || (r.code === -2 ? 'rien à convertir' : 'code ' + r.code) }, n = avance ? 0 : (e.n || 0) + 1; console.error('Vidéo impossible à préparer :', i.id, m.q, m.dit);
        if (n) this.oublier(i.id); if (n >= 4) this.e[i.id] = { e: 'ko', c: e.c, w: e.w, h: e.h, a: e.a, m }; else this.e[i.id] = { ...e, n, m, q: Date.now() + this.repos, ...(n ? { v: 1, s: 1, doux: 1, brut: n >= 2 ? 1 : undefined, muet: n >= 3 ? 1 : undefined } : {}) };
      } else { fs.renameSync(t, f); this.oublier(i.id); this.e[i.id] = { e: 'fait', c: e.c, courte: d > 2 && duree < d * 0.95 ? 1 : undefined, muet: e.muet }; i.vl = 1; this.mag.ecrire([i], true); } // « courte » : le fichier d'origine s'arrête avant la durée qu'il annonce
      this.ecrire(); return true;
    } finally { fs.rmSync(t, { force: true }); }
  }
  // celle que son propriétaire a voulu voir passe avant, même après un redémarrage ; puis celle déjà commencée
  suivante() { const l = Object.keys(this.e).filter((x) => this.e[x].e === 'a' && !(this.e[x].q > Date.now()) && this.montrable(this.mag.items.get(x))); return l.find((x) => this.e[x].p) || l.find((x) => this.prets(x).l.length) || l[0]; }
  async tic() {
    if (this.actif || this.fin) return; this.actif = true;
    try {
      let neuf = 0; for (const i of [...this.mag.items.values()]) { // d'abord, le format de chaque vidéo : quelques dixièmes de seconde chacune
        if (this.fin || this.presse.length || this.occupe()) break; if (!this.montrable(i) || this.e[i.id]) continue; const e = await this.voir(i); if (e.e === 'ko' && !fs.existsSync(path.join(this.mag.prive, 'disque'))) break; this.e[i.id] = e; if (++neuf % 100 === 0) this.ecrire(); await dors(50);
      } if (neuf) this.ecrire();
      for (const id of Object.keys(this.e)) { const i = this.mag.items.get(id); if (i && !i.z) continue; if (this.e[id].e === 'fait') fs.rmSync(this.place0(id), { force: true }); else if (this.e[id].e === 'a') this.oublier(id); delete this.e[id]; } // vidéo effacée par son propriétaire : la copie part aussi
      while (!this.fin) {
        const presse = this.presse.length > 0, id = presse ? this.presse.shift() : this.occupe() ? null : this.suivante(); if (!id) break; const i = this.mag.items.get(id), e = this.e[id]; if (!this.montrable(i) || !e || e.e !== 'a') continue; await this.convertir(i, e, presse); }
    } catch (e) { console.error('Vidéos lisibles :', e.message); } finally { this.actif = false; } if (this.presse.length && !this.fin) setTimeout(() => this.tic(), 5000).unref();
  }
  // avant de ne garder que la copie : ce que vaut l'une et l'autre, et ce qui manque à la copie
  async bilan(i) {
    const e = this.e[i.id], f = this.place0(i.id); if (!e || e.e !== 'fait' || i.so || i.x) return null; let sc = 0; try { sc = fs.statSync(f).size; } catch (x) { return null; } const a = {}, b = {}, r = await examiner(f, b); await examiner(this.mag.chemin(i), a);
    const d = a.d || i.d || 0; return { s: i.s, sc, a, b, bonne: !!r && r.e === 'ok' && sc > 1000, courte: !!e.courte || (d > 2 && b.d < d * 0.98), muette: !!e.muet || (!!a.son && !b.son) };
  }
  // la copie prend la place de l'original, sous la même fiche : date, albums, personnes et légende ne bougent pas. L'original va à la corbeille pour 60 jours
  async remplacer(i, accord) {
    const b = await this.bilan(i); if (!b || !b.bonne) throw new Error('La copie n\'est pas prête.'); if ((b.courte || b.muette) && !accord) throw new Error('La copie n\'est pas complète.'); if (i.so || i.x || i.z) return;
    const R = this.mag.racine, og = path.join('Corbeille', i.id + '-original-' + path.basename(i.p)), dos = path.dirname(i.p), base = path.basename(i.p, path.extname(i.p)), src = this.place0(i.id); let p, k = 1; do { p = path.join(dos, base + (k > 1 ? ' (' + k + ')' : '') + '.mp4'); k++; } while (fs.existsSync(path.join(R, p)));
    fs.renameSync(src, path.join(R, p)); try { fs.renameSync(this.mag.chemin(i), path.join(R, og)); } catch (x) { fs.renameSync(path.join(R, p), src); throw x; }
    i.og = { p: og, o: i.p, s: i.s, x: Date.now() }; i.so = i.s; i.s = b.sc; i.p = p; i.vl = 1; delete i.h; this.mag.ecrire([i]); this.change(i);
  }
  // l'original reprend sa place, la copie reste prête pour l'iPhone
  rendre(i) {
    const R = this.mag.racine, g = i.og; if (!g || i.x || i.z) throw new Error('L\'original n\'est plus là.'); const f = path.join(R, g.p); if (!fs.existsSync(f)) throw new Error('L\'original n\'est plus là.');
    let p = g.o; const e = path.extname(p), b = p.slice(0, p.length - e.length); for (let k = 2; fs.existsSync(path.join(R, p)); k++) p = b + ' (' + k + ')' + e; const t = this.place0(i.id); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.mkdirSync(path.dirname(path.join(R, p)), { recursive: true });
    fs.renameSync(this.mag.chemin(i), t); try { fs.renameSync(f, path.join(R, p)); } catch (x) { fs.renameSync(t, this.mag.chemin(i)); throw x; } i.p = p; i.s = g.s; delete i.og; delete i.so; delete i.h; if (!this.e[i.id] || this.e[i.id].e !== 'fait') { this.e[i.id] = { e: 'fait' }; this.ecrire(); } this.mag.ecrire([i]); this.change(i);
  }
  // l'original part pour de bon ; la copie reste
  oter(i) { if (!i.og || i.z) return; fs.rmSync(path.join(this.mag.racine, i.og.p), { force: true }); delete i.og; this.mag.ecrire([i]); }
  purger() { for (const i of [...this.mag.items.values()]) if (i.og && !i.z && Date.now() - i.og.x > 60 * 864e5) { try { this.oter(i); } catch (e) { console.error(e.message); } } }
  change() { /* remplacé par le serveur : le contrôle relira le nouveau fichier */ }
  resume() { let total = 0, vues = 0, anciennes = 0, pretes = 0, ko = 0, courtes = 0, muettes = 0; for (const i of this.mag.items.values()) { if (!this.montrable(i)) continue; total++; const e = this.e[i.id]; if (!e) continue; vues++; if (e.e === 'ok') continue; if (e.e === 'ko') { ko++; continue; } anciennes++; if (e.e === 'fait') { pretes++; if (e.courte) courtes++; if (e.muet) muettes++; } } return { total, vues, anciennes, pretes, ko, courtes, muettes }; }
}
module.exports = { Lisibles, examiner };
