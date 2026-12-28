// Être prévenu quand les nouvelles photos de l'iPhone n'arrivent plus : réglage et abonnement de ce téléphone.
/* global $, $$, api, ligne, feuille, fermerF, dire, esc, pl, reglages */
'use strict';
const AL = {
  ligne: (r) => (r ? ligne('alerte', 'M\'alerter si les photos n\'arrivent plus', r.actif ? 'Au bout de ' + pl(r.jours, 'jour') : 'Désactivé', '', 'id="ale"') : ''),
  octets: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
  possible: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  ouvrir() {
    feuille('<h1>Alerte photos</h1><div id="al"><p>Un instant…</p></div>', async (f) => {
      const h = $('#al', f); let r, sw = null, moi = null; const err = (m) => { const z = $('#ale-k', f); if (z) { z.textContent = m; z.hidden = false; } };
      try { r = await api('GET', 'alertes'); if (AL.possible()) { sw = await Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(ok, 4000))]); moi = sw && await sw.pushManager.getSubscription(); } } catch (e) { h.innerHTML = '<p>' + esc(e.statut === 404 ? 'Disponible dès que la Freebox aura installé la dernière version.' : e.message) + '</p>'; return; }
      const dessin = () => {
        if (!h.isConnected) return; const ici = !!moi && r.adresses.includes(moi.endpoint);
        h.innerHTML = `<p>Une notification te prévient si l'iPhone n'a rien vérifié, ou si des photos annoncées ne sont pas arrivées, au bout de :</p><div class="puces" role="group" aria-label="Nombre de jours" style="padding:0 0 16px">${r.choix.map((n) => `<button data-j="${n}" aria-pressed="${n === r.jours}">${pl(n, 'jour')}</button>`).join('')}</div><p class="erreur" role="alert" id="ale-k" hidden></p>${!sw ? '<p>Pour l\'activer, ouvre l\'appli depuis son icône sur l\'écran d\'accueil de l\'iPhone.</p>' : ici ? '<p>Activée sur cet iPhone. Jamais la nuit, et un rappel par semaine au plus.</p><button class="bouton clair" id="ax">Envoyer un essai</button><button class="bouton clair" id="ad" style="margin-top:10px">Désactiver</button>' : '<button class="bouton" id="aa">Activer</button>'}`;
        $$('[data-j]', h).forEach((b) => { b.onclick = () => faire(b, { jours: +b.dataset.j }); }); if ($('#ax', h)) $('#ax', h).onclick = (e) => faire(e.currentTarget, { essai: moi.endpoint }, 'Essai envoyé');
        if ($('#ad', h)) $('#ad', h).onclick = async (e) => { const u = moi.endpoint; if (await faire(e.currentTarget, { desabonner: u }, 'Alerte désactivée')) { await moi.unsubscribe().catch(() => {}); moi = null; dessin(); } };
        if ($('#aa', h)) $('#aa', h).onclick = async (e) => { // l'iPhone n'accepte la question que pendant l'appui
          const b = e.currentTarget; b.disabled = true; try {
            const p = await Notification.requestPermission(); if (p !== 'granted') throw new Error('Les notifications sont refusées. Pour les autoriser : Réglages de l\'iPhone, Notifications, SynchroPhotos.');
            if (moi) await moi.unsubscribe().catch(() => {}); moi = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: AL.octets(r.cle) }); if (await faire(b, { abonner: moi.toJSON() }, 'Alerte activée')) return;
          } catch (x) { err(x.message); } b.disabled = false;
        };
      };
      const faire = async (b, o, dit) => { b.disabled = true; try { r = await api('POST', 'alertes', o); dessin(); reglages(); if (dit) dire(dit); return true; } catch (x) { b.disabled = false; err(x.message); return false; } };
      dessin();
    });
  },
};
