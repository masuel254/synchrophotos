// Refaire les albums de Google Photos à partir des photos déjà là : pour chaque nom (« 2018/05 - Lisbonne », 120 éléments), on cherche la suite de photos
// qui colle le mieux à la date, au lieu et au nombre. Rien n'est créé ici : l'appli propose, son propriétaire valide.
(function (dehors) {
  'use strict';
  const H = 3600e3, J = 24 * H, TROU = 4 * H, MARGE = 31 * J, SEUIL = 3.2; // un moment : des photos prises sans pause de plus de 4 heures
  const norme = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const cle = (s) => norme(forme(s)).replace(/ /g, ''); // « 12/2031 Bal » et « 2031/12 - Bal » : même album
  // dates toujours avec des barres, même règle que sur la Freebox (magasin.js)
  const barres = (n) => String(n).replace(/(^|[^\d\/_.–-])((?:19|20)\d\d)[-–_.\/]([01]?\d)(?:[-–_.\/]([0-3]?\d))?(?!\d)(?![-–_.\/]\d)/g, (t, x, a, m, j) => (+m < 1 || +m > 12 || (j !== undefined && !+j) || +j > 31 ? t : x + a + '/' + m + (j ? '/' + j : ''))).replace(/(^|[^\d\/_.–-])(?:([0-3]?\d)[-–_.\/])?([01]?\d)[-–_.\/]((?:19|20)\d\d)(?!\d)(?![-–_.\/]\d)/g, (t, x, j, m, a) => (+m < 1 || +m > 12 || (j !== undefined && !+j) || +j > 31 ? t : x + (j ? j + '/' : '') + m + '/' + a));
  // (même règle que sur la Freebox, magasin.js) Les noms d'albums toujours sous la forme « Année/Mois - Titre » : « 12/2031 - Bal », « 2031-12 Bal » et « Bal 12/2031 » deviennent « 2031/12 - Bal ». Sans mois dans le nom, l'année seule reste.
  const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  const forme = (nom) => {
    const n = barres(String(nom).normalize('NFC')).replace(/\s+/g, ' ').trim(), s = [...n].map((c) => c.normalize('NFD')[0]).join('').toLowerCase(); let r;
    const ecrit = (a, m, t) => { t = t.replace(/^[\s\-–—_:,]+/, '').replace(/[\s\-–—_:,]+$/, ''); return a + (m ? '/' + String(+m).padStart(2, '0') : '') + (t ? ' - ' + t : ''); }, bon = (m) => +m >= 1 && +m <= 12;
    if ((n.match(/(19|20)\d\d\/\d|\d\/(19|20)\d\d/g) || []).length > 1) return n; // « du … au … » : laissé tel quel
    if ((r = /^((?:19|20)\d\d)\/(\d\d?)(?:\/\d\d?)?(?![\d\/])(.*)$/.exec(n))) return bon(r[2]) ? ecrit(r[1], r[2], r[3]) : n;
    if ((r = /^(?:\d\d?\/)?(\d\d?)\/((?:19|20)\d\d)(?![\d\/])(.*)$/.exec(n))) return bon(r[1]) ? ecrit(r[2], r[1], r[3]) : n;
    if ((r = new RegExp('^(?:\\d\\d? )?(' + MOIS.join('|') + ') ((?:19|20)\\d\\d)(?!\\d)').exec(s))) return ecrit(r[2], MOIS.indexOf(r[1]) + 1, n.slice(r[0].length));
    if ((r = /^(.*?)[\s(–-]+(?:\d\d?\/)?(\d\d?)\/((?:19|20)\d\d)\)?$/.exec(n)) && bon(r[2])) return ecrit(r[3], r[2], r[1]);
    if ((r = /^(.*?)[\s(–-]+((?:19|20)\d\d)\/(\d\d?)(?:\/\d\d?)?\)?$/.exec(n)) && bon(r[3])) return ecrit(r[2], r[3], r[1]);
    if ((r = /^((?:19|20)\d\d)(?![-–_.\/]?\d)(.*)$/.exec(n))) return ecrit(r[1], 0, r[2]);
    return n;
  };
  // la liste de Google, réécrite avec les noms harmonisés
  const liste = (texte) => lire(texte).map((x) => x.nom + ' | ' + (x.n || '') + (x.partage ? ' | partagé' : '')).join('\n');
  // mots qui ne disent rien du lieu
  const VIDES = new Set(('anniversaire anniv noel saint sainte sylvestre reveillon fete ecole communion bapteme mariage civil pacs naissance repas restaurant soiree vacances ete hiver printemps automne seminaire voyage week end weekend sejour plage zoo parc visite journee vue cote sur sous les des aux avec pour chez dans mer ans famille amis divers mamie papi papa maman team show concert halloween paques spa theatre foot velo sport piscine sortie balade'
    + ' janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre').split(' '));
  const VAGUE = /\b(divers|famille|vrac|administratif|documents?|papiers|a trier)\b/;

  // « 2018/05 - Lisbonne | 120 | partagé », « 02/2023 Oslo (1 150, partagé) » ou seulement le nom
  function lire(texte) {
    const vus = new Set(), l = [];
    for (let s of String(texte).split('\n')) {
      s = s.replace(/[\u00a0\u202f]/g, ' ').replace(/^[\s•*-]+/, '').trim(); if (!s) continue;
      const m = /^(.*?)\s*(?:\|\s*([\d ]*)\s*(?:\|\s*(.*))?|\(\s*(\d[\d ]*)\s*(?:éléments?)?\s*(?:,\s*(.*))?\))$/.exec(s), nom = forme(m ? m[1] : s).slice(0, 100); if (!nom || vus.has(cle(nom))) continue; vus.add(cle(nom));
      const n = m ? +String(m[2] || m[4] || '').replace(/ /g, '') || 0 : 0, d = dateDe(nom); l.push({ nom, n, partage: !!m && /partag/i.test(m[3] || m[5] || ''), ...d });
    }
    return l;
  }
  function dateDe(nom) {
    let r; const bon = (a, m) => (m >= 1 && m <= 12 ? { a, m } : { a });
    if ((r = /^((?:19|20)\d\d)[/_.-](\d\d?)(?!\d)/.exec(nom))) return bon(+r[1], +r[2]); if ((r = /^(\d\d?)[/_.-]((?:19|20)\d\d)(?!\d)/.exec(nom))) return bon(+r[2], +r[1]);
    return (r = /^((?:19|20)\d\d)(?!\d)/.exec(nom)) ? { a: +r[1] } : {};
  }
  // date d'un album pour le classer : celle du nom (« 2021/10 », « 12/2026 », « 1986 », « Noël 2015 »), précisée par ses photos ; sans date dans le nom, celle des photos
  // dernier : date de la photo la plus récente de l'album, ou undefined
  function moment(nom, dernier) {
    let { a, m } = dateDe(nom), r; if (!a && (r = /(?:^|\D)((?:19|20)\d\d)(?!\d)/.exec(nom))) a = +r[1]; if (!a) return dernier;
    const d = Date.UTC(a, m ? m - 1 : 0, 1), f = Date.UTC(m ? a : a + 1, m || 0, 1) - 1; return dernier === undefined ? d : Math.max(d, Math.min(f, dernier));
  }
  const mots = (nom) => norme(nom).split(' ').filter((x) => x.length > 2 && !/^\d+$/.test(x) && !VIDES.has(x));
  // jours de fête : l'album doit contenir ce jour-là
  function fete(x) {
    const s = norme(x.nom), u = (m, j, h, d) => [Date.UTC(x.a, m - 1, j, h), Date.UTC(x.a, m - 1, j, h) + d * H];
    if (/sylvestre|nouvel an/.test(s)) return u(12, 31, 12, 24); if (/noel/.test(s)) return u(12, 24, 12, 36); if (/halloween/.test(s)) return u(10, 29, 0, 96); return null;
  }

  // photos : triées de la plus ancienne à la plus récente { id, t, v, c (nom du pays), la, lo } ; faits : noms des albums déjà là
  // ranges (facultatif) : photos déjà mises dans un album, elles ne sont pas proposées ailleurs
  function proposer(photos, liste, faits, ranges) {
    const chez = maison(photos), deja = new Set([...faits].map(cle)), out = liste.map((x) => ({ x, etat: '' })), prises = new Set(); if (ranges) photos.forEach((i, k) => { if (ranges.has(i.id)) prises.add(k); });
    const debutDe = (t) => { let a = 0, b = photos.length; while (a < b) { const m = (a + b) >> 1; if (photos[m].t < t) a = m + 1; else b = m; } return a; };
    for (const o of out) {
      const x = o.x; if (deja.has(cle(x.nom))) { o.etat = 'la'; continue; } if (!x.m || VAGUE.test(norme(x.nom))) { o.etat = 'main'; continue; }
      const a = debutDe(Date.UTC(x.a, x.m - 1, 1) - MARGE), b = debutDe(Date.UTC(x.a, x.m, 1) + MARGE), M = o.M = []; let d = a;
      for (let k = a; k < b; k++) if (k + 1 === b || photos[k + 1].t - photos[k].t > TROU) { M.push([d, k + 1]); d = k + 1; }
      const dans = debutDe(Date.UTC(x.a, x.m, 1) + 6 * J) - debutDe(Date.UTC(x.a, x.m - 1, 1) - 6 * J); if (!(b - a) || (x.n && b - a < x.n * 0.6 && !x.partage)) { o.etat = 'attente'; o.trouve = dans; continue; }
      peser(o, photos, chez);
    }
    // d'abord les plus sûrs ; les suivants évitent les photos déjà prises par un autre album
    const reste = out.filter((o) => !o.etat); while (reste.length) { // le mois du nom peut être faux d'un mois, et deux albums ne reçoivent jamais les mêmes photos
      for (const o of reste) if (!o.p || o.perime) { o.p = meilleur(o, photos, prises); o.perime = false; }
      reste.sort((a, b) => b.p.sur - a.p.sur || a.p.cout - b.p.cout); const o = reste.shift(); if (o.p.cout >= SEUIL) { o.etat = 'attente'; continue; } o.etat = o.p.sur ? 'sur' : 'verifier'; Object.assign(o, { i: o.p.i, j: o.p.j, cause: o.p.cause, autre: o.p.autre });
      const [d, f] = bornes(o); for (let k = d; k < f; k++) prises.add(k); for (const q of reste) if (q.p && q.M.length && q.M[0][0] < f && q.M[q.M.length - 1][1] > d) q.perime = true;
    }
    return out.map((o) => { delete o.poids; delete o.perime; delete o.p; return o; });
  }
  // les photos de a (comprise) à b (non comprise), choisies à la main, et les moments autour pour ajuster ensuite
  function tailler(photos, a, b) {
    const M = []; let d = a, f = b; while (d > 0 && photos[a].t - photos[d - 1].t < 31 * J) d--; while (f < photos.length && photos[f].t - photos[b - 1].t < 31 * J) f++;
    for (let k = d, s = d; k < f; k++) if (k + 1 === f || k + 1 === a || k + 1 === b || photos[k + 1].t - photos[k].t > TROU) { M.push([s, k + 1]); s = k + 1; }
    return { M, i: M.findIndex((m) => m[0] === a), j: M.findIndex((m) => m[1] === b) };
  }
  const bornes = (o) => [o.M[o.i][0], o.M[o.j][1]];
  function maison(photos) { // là où il y a le plus de photos
    const n = new Map(); for (const i of photos) if (i.v && i.la !== undefined) { const e = n.get(i.v) || { n: 0, la: i.la, lo: i.lo }; e.n++; n.set(i.v, e); } let m = null; for (const e of n.values()) if (!m || e.n > m.n) m = e; return m;
  }
  function peser(o, photos, chez) { // sommes cumulées par moment : nombre, situées, au bon endroit, loin de la maison, dans le mois
    const x = o.x, T = mots(x.nom), d0 = Date.UTC(x.a, x.m - 1, 1), d1 = Date.UTC(x.a, x.m, 1), W = [[0, 0, 0, 0, 0]]; o.fete = fete(x); o.court = /\b(anniversaire|anniv|evg|evjf|mariage|bapteme|communion|repas|restaurant|concert|pacs)\b/.test(norme(x.nom)); o.fin = /\b(evg|evjf|mariage|communion|bapteme)\b/.test(norme(x.nom));
    const bon = (i) => { const l = ' ' + norme(i.v) + ' ' + norme(i.c) + ' '; return T.some((w) => l.includes(' ' + w + (w.length < 5 ? ' ' : ''))); }, loin = (i) => !!chez && Math.hypot(i.la - chez.la, (i.lo - chez.lo) * Math.cos(chez.la * Math.PI / 180)) * 111 > 40;
    for (const [d, f] of o.M) { const w = W[W.length - 1].slice(); for (let k = d; k < f; k++) { const i = photos[k]; w[0]++; if (i.la !== undefined) { w[1]++; if (bon(i)) w[2]++; if (loin(i)) w[3]++; } if (i.t >= d0 && i.t < d1) w[4]++; } W.push(w); }
    o.poids = W; o.lieu = W[W.length - 1][2] >= 3;
  }
  function meilleur(o, photos, prises) {
    const { x, M, poids: W, fete: F } = o, L = [], tot = W[W.length - 1], P = [0]; for (const [d, f] of M) { let n = 0; for (let k = d; k < f; k++) if (prises.has(k)) n++; P.push(P[P.length - 1] + n); }
    const debut = (i) => photos[M[i][0]].t, fin = (j) => photos[M[j][1] - 1].t;
    for (let i = 0; i < M.length; i++) for (let j = i; j < M.length; j++) {
      if (fin(j) - debut(i) > 31 * J) break; const s = (q) => W[j + 1][q] - W[i][q], n = s(0), sit = s(1); if (P[j + 1] - P[i] > n * 0.1) continue; const mois = s(4) / n; if (mois < 0.5 && !o.lieu && x.n && Math.abs(n - x.n) > Math.max(3, x.n * 0.15)) continue;
      const avant = i ? debut(i) - fin(i - 1) : 30 * J, apres = j + 1 < M.length ? debut(j + 1) - fin(j) : 30 * J, bord = Math.min(avant, apres); let c = 0;
      const ecart = x.n ? Math.abs(Math.log((n + 1) / (x.n + 1))) * (x.partage && n < x.n ? 0.5 : 1) : 0.3; c += 4 * ecart + 1.5 * (1 - mois) + (mois ? 0 : 0.8) + 3 * (P[j + 1] - P[i]) / n; c += bord < 12 * H ? 0.5 : bord < 36 * H ? 0.2 : 0;
      const vrai = sit ? s(2) / sit : 0, tout = tot[2] ? s(2) / tot[2] : 0; let preuve = false;
      if (o.lieu) { c += 3 * (1 - vrai) + 1.5 * (1 - tout); preuve = vrai >= 0.8 && tout >= 0.9 && sit >= n * 0.3; } else if (sit) c += 2 * Math.min(s(3), sit - s(3)) / sit;
      if (F) { let ok = false; for (let k = M[i][0]; k < M[j][1] && !ok; k++) ok = photos[k].t >= F[0] && photos[k].t < F[1]; if (!ok) c += 3; preuve = preuve || (ok && bord >= 8 * H && fin(j) - debut(i) < 4 * J); }
      { let v = 0; for (let k = i; k < j; k++) v = Math.max(v, debut(k + 1) - fin(k)); if (v > 2 * J) c += 0.3 * Math.min(2, v / (2 * J)); } // jours sans photo au milieu : on n'étire pas l'album pour arriver au bon nombre
      if (o.court && fin(j) - debut(i) > 3 * J) c += 1.5; // un événement ne dure pas des semaines
      if (o.fin) { let we = 0; for (let k = M[i][0]; k < M[j][1]; k++) if ([0, 5, 6].includes(new Date(photos[k].t).getUTCDay())) we++; c += 0.8 * (1 - we / n); }
      if (!o.lieu && !F) preuve = bord >= 12 * H && x.n >= 20 && mois >= 0.8;
      L.push({ i, j, n, cout: c, mois, bord, preuve: o.lieu ? vrai >= 0.8 && tout >= 0.8 && sit >= n * 0.3 : preuve, libre: P[j + 1] === P[i] });
    }
    L.sort((a, b) => a.cout - b.cout); const p = L[0]; if (!p) return { i: 0, j: M.length - 1, cout: 99, sur: 0 };
    const autre = L.find((q) => { const c = Math.max(0, W[Math.min(p.j, q.j) + 1][0] - W[Math.max(p.i, q.i)][0]); return q !== p && c / (p.n + q.n - c) < 0.5; });
    // Contrôle à la place du propriétaire. Seuils réglés sur des photothèques inventées : environ 19 albums retenus sur 20 y montraient le bon moment.
    // Il doit y avoir assez de photos (10 % de moins au plus), pas trop, un seul moment possible, et un lieu, une fête ou un moment bien à part.
    const seul = !autre || autre.cout - p.cout > (F && !o.lieu ? 0.8 : 1.2), trop = o.lieu || F ? 0.2 : 0.15;
    const cause = p.mois < 0.5 ? 'mois' : !x.n ? 'nombre' : p.n < x.n - Math.max(2, x.n * 0.1) ? 'moins' : p.n > x.n + Math.max(2, x.n * trop) ? 'plus' : !seul ? 'autre' : !p.libre ? 'pris' : !p.preuve ? (o.lieu ? 'lieu' : 'bord') : '';
    return { ...p, cause, sur: cause ? 0 : 1, autre: seul || !autre ? null : [autre.i, autre.j] };
  }
  dehors.refaire = { moment, forme, liste, barres, lire, proposer, tailler, bornes, cle };
})(typeof module === 'object' && module.exports ? module.exports : window);
