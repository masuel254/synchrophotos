# SynchroPhotos

Photos et vidéos gardées sur le disque de la Freebox, avec une appli (PWA) pour l'iPhone.

- `docs/` : l'appli, ouverte par GitHub Pages et servie aussi par la Freebox. Changer `docs/version.json` à chaque publication : ce numéro déclenche la mise à jour sur la Freebox.
- `serveur/` : programme Node sans dépendance, sur 127.0.0.1:8091, chemin `/photos/`. Les photos restent de simples fichiers dans `SynchroPhotos/Photos/année/mois`.
- `serveur/visages.js` : essai de reconnaissance des personnes, programme à part lancé quand la Freebox est tranquille, sans réseau et avec sa propre limite de mémoire. Modèles YuNet (MIT) et SFace (Apache 2.0), moteur onnxruntime (MIT), téléchargés par `installer.sh` et vérifiés.
- `installer.sh` : installation et mise à jour dans la machine virtuelle de la Freebox, lancé par la mise à jour du relais caméras (dépôt eedomus). Le bouton « Mettre à jour maintenant » de l'appli lance le même programme, sans toucher à la minuterie du relais. Mémoire plafonnée pour ne jamais gêner les caméras.
- `tests/` : `node --test tests/test.js` (demande ffmpeg, exiftool, heif-enc, vipsthumbnail et zip).

**Ce dépôt est public** : aucune photo, adresse, clé ou donnée personnelle ici. L'adresse de la Freebox est gardée sur l'iPhone ; le mot de passe et les clés sont créés sur la Freebox.

Données : lieux de GeoNames (CC BY 4.0), contours des îles de GSHHG (Wessel et Smith, LGPL), recherche de lieux OpenStreetMap (ODbL) par Photon, fonds de carte OpenStreetMap, Leaflet (BSD-2), police Figtree (OFL).
