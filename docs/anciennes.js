// Vieilles photos : retrouver les photos papier scannées ou rephotographiées, et les noir et blanc. La Freebox propose, son propriétaire confirme. Rien n'est effacé ni modifié ici.
// Utilise les outils d'app.js, chargé juste après.
'use strict';
const AN = {
  r: null, ko: '', non: new Set(), page: [], PAR: 60,
  lire() { if (!AN.r) { try { AN.r = JSON.parse(localStorage.getItem('anciennes')); } catch (e) { AN.r = null; } } return AN.r; },
  // datée d'avant 2000, sauf l'horloge d'un appareil jamais réglée ; ou confirmée. Même règle que sur la Freebox
  avant: (i) => i.t < Date.UTC(2000, 0, 1) && i.t !== SD && !(i.t >= 0 && i.t < DJ) && !(i.t >= Date.UTC(1980, 0, 1) && i.t < Date.UTC(1980, 0, 2)),
  est: (i) => i.k === 'p' && (i.va === 1 || (i.va !== 0 && AN.avant(i))),
  toutes: () => E.tri.filter(AN.est), aDater: () => E.tri.filter((i) => i.k === 'p' && i.va === 1 && !AN.avant(i)),
  gris() { const s = new Set(AN.lire()?.nb || []); return E.tri.filter((i) => s.has(i.id)); },
  aTrier: () => (AN.lire()?.ids || []).map((x) => E.items.get(x)).filter((i) => i && !i.x && !i.z && i.va === undefined && !AN.avant(i)),
  tris: { anciennes: ['Vieilles photos', () => AN.toutes()], adater: ['Vieilles photos à dater', () => AN.aDater()], noirblanc: ['Noir et blanc', () => AN.gris()] },
  async charger() { AN.r = await api('GET', 'anciennes'); AN.ko = ''; try { localStorage.setItem('anciennes', JSON.stringify(AN.r)); } catch (e) { /* mémoire de l'iPhone pleine */ } },
  // la Freebox calcule en quelques secondes, puis vérifie les noir et blanc : on redemande tant que la page est ouverte
  async suivre(dessin) {
    const n = (AN.tour = (AN.tour || 0) + 1);
    for (let k = 0; k < 200; k++) { try { await AN.charger(); } catch (e) { AN.ko = e.statut === 404 ? 'Disponible dès que la Freebox aura installé la dernière version' : e.message; } if (n !== AN.tour || R.nom !== 'anciennes') return; dessin(); if (AN.ko || !AN.r.calcul) return; await new Promise((r) => setTimeout(r, 3000)); }
  },
  etat() {
    const r = AN.r; if (AN.ko) return AN.ko; if (!r) return 'Un instant…'; if (r.erreur) return 'La recherche s\'est arrêtée : ' + r.erreur; if (r.calcul) return 'La Freebox cherche…';
    return r.faits < r.total * 0.98 ? 'La Freebox a regardé ' + nb(r.faits) + ' photos sur ' + nb(r.total) + ', d\'autres viendront' : '';
  },
  vues: {
    anciennes(arg) {
      if (arg === 'trier') return AN.trier();
      const dessin = () => {
        if (R.nom !== 'anciennes' || R.arg || S.ids.size) return; const t = AN.toutes(), q = AN.aTrier(), d = AN.aDater(), g = AN.gris(), y = V.scrollTop;
        V.innerHTML = haut('Vieilles photos') + `<div class="lignes">${ligne('eclat', q.length ? pl(q.length, 'photo à vérifier', 'photos à vérifier') : 'Rien à vérifier', [q.length ? 'Elles ressemblent à de vieilles photos papier' : '', AN.etat()].filter(Boolean).join('. '), '', q.length ? 'data-va="anciennes-trier"' : '')}${ligne(t[0] || 'image', t.length ? pl(t.length, 'vieille photo', 'vieilles photos') : 'Aucune vieille photo', 'Datées d\'avant 2000, ou confirmées par toi', '', t.length ? 'data-va="tri-anciennes"' : '')}${d.length ? ligne('date', pl(d.length, 'vieille photo à dater', 'vieilles photos à dater'), 'Encore rangées à une date récente', '', 'data-va="tri-adater"') : ''}${ligne(g[0] || 'image', g.length ? pl(g.length, 'photo') + ' en noir et blanc' : 'Aucun noir et blanc', g.length ? 'Même jaunies, et aussi les récentes' : AN.r && !AN.r.calcul ? 'Pour le moment' : '', '', g.length ? 'data-va="tri-noirblanc"' : '')}</div><div class="texte"><p>Pour changer la date ou le lieu de plusieurs photos, ouvre une liste, appuie longtemps sur une photo, puis glisse pour choisir les autres.</p></div>`; V.scrollTop = y;
      };
      AN.lire(); dessin(); AN.suivre(dessin);
    },
  },
  trier() {
    const l = AN.aTrier(); AN.page = l.slice(0, AN.PAR).map((i) => i.id); AN.non.clear(); const n = AN.page.length;
    V.innerHTML = haut('À vérifier') + (n ? `<div class="texte"><p>Enlève la coche des photos qui ne sont pas de vieilles photos. Touche une photo pour la voir en grand.</p></div><div class="toutoter"><button class="bouton" id="av"></button></div><div class="verif" id="vf">${AN.page.map((x) => { const i = E.items.get(x); return `<div data-i="${x}"><button class="im" data-o aria-label="Voir en grand">${imgde(i)}</button><button class="coche" data-rond aria-pressed="true" aria-label="Vieille photo">${ic('ok')}</button></div>`; }).join('')}</div><div class="bloc"><button class="bouton clair" id="ar">Tout décocher</button></div>` : vide('ok', 'Tout est vérifié', 'La Freebox en proposera d\'autres si elle en trouve.'));
    if (!n) return; const b = $('#av'), maj = () => { const o = AN.page.length - AN.non.size; b.textContent = o === n ? (n > 1 ? 'Ce sont ' + nb(n) + ' vieilles photos' : 'C\'est une vieille photo') : o ? pl(o, 'vieille photo', 'vieilles photos') + ', ' + nb(n - o) + ' non' : 'Aucune n\'est vieille'; $('#ar').textContent = o ? 'Tout décocher' : 'Tout cocher'; $$('#vf>div').forEach((d) => { const non = AN.non.has(d.dataset.i); d.classList.toggle('non', non); $('.coche', d).setAttribute('aria-pressed', !non); }); }; maj();
    $('#vf').onclick = (e) => { const d = e.target.closest('[data-i]'); if (!d) return; const id = d.dataset.i; if (e.target.closest('[data-o]')) return lecteur(AN.page.map((x) => E.items.get(x)).filter(Boolean), id); if (AN.non.has(id)) AN.non.delete(id); else AN.non.add(id); maj(); };
    $('#ar').onclick = () => { if (AN.non.size < n) AN.page.forEach((x) => AN.non.add(x)); else AN.non.clear(); maj(); };
    b.onclick = async () => {
      const oui = AN.page.filter((x) => !AN.non.has(x)), non = AN.page.filter((x) => AN.non.has(x)), tout = AN.page; b.disabled = true;
      try { if (oui.length) await action(oui, 'ancienne', { va: 1 }); if (non.length) await action(non, 'ancienne', { va: 0 }); } catch (e) { b.disabled = false; return dire(e.message); }
      if (R.nom === 'anciennes' && R.arg === 'trier') { AN.trier(); entete(); V.scrollTop = 0; }
      dire(oui.length ? pl(oui.length, 'vieille photo retrouvée', 'vieilles photos retrouvées') : 'C\'est noté', 'Annuler', async () => { await action(tout, 'ancienne', {}); if (R.nom === 'anciennes') { if (R.arg === 'trier') { AN.trier(); entete(); } else rafraichir(); } }, 10000);
    };
  },
};
