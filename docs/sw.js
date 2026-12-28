// Garde l'appli (pas les photos) pour qu'elle s'ouvre même sans réseau. Toujours la version du serveur quand il répond.
const C = 'synchrophotos-1', F = ['./', 'app.css', 'app.js', 'montage.js', 'albums.js', 'personnes.js', 'fichiers.js', 'diapo.js', 'objets.js', 'reunir.js', 'qui.js', 'infos.js', 'menage.js', 'anciennes.js', 'lien.js', 'retouche.js', 'lisible.js', 'alertes.js', 'leaflet.js', 'leaflet.css', 'figtree.woff2', 'icone-192.png', 'icone-180.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(F))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k !== C && k.startsWith('synchrophotos-')).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), b = new URL(self.registration.scope).pathname;
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(b)) return;
  const p = u.pathname.slice(b.length); if (p.includes('/')) return; // api, miniatures, originaux : jamais ici
  e.respondWith(fetch(u.href, { cache: 'no-cache' }).then((r) => { if (r.ok) { const k = r.clone(); caches.open(C).then((c) => c.put(p === '' ? './' : p, k)); } return r; }).catch(() => caches.match(p === '' ? './' : p).then((r) => r || caches.match('./'))));
});
// une alerte de la Freebox ; le toucher ouvre la page Sauvegarde
self.addEventListener('push', (e) => { let t = ''; try { t = e.data.json().texte; } catch (x) { /* texte par défaut */ } e.waitUntil(self.registration.showNotification('SynchroPhotos', { body: t || 'Regarde la page Sauvegarde.', icon: 'icone-192.png', tag: 'envoi' })); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => x.url.startsWith(self.registration.scope)); if (c) { c.postMessage({ va: 'sauvegarde' }); return c.focus(); } return self.clients.openWindow('./#sauvegarde'); })); });
