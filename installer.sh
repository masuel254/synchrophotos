#!/bin/bash
# SynchroPhotos : installation et mise à jour dans la machine virtuelle de la Freebox.
# Lancé en tâche de fond par la mise à jour du relais, ou par le bouton « Mettre à jour maintenant » de l'appli (argument « bouton »). Rien à taper. On peut le relancer sans risque.
# Règle : ne jamais gêner les caméras. Au moindre doute, on remet tout comme avant et on s'arrête.
set -u
Z="${SP_ESSAI:-}"                       # racine de remplacement, seulement pour les essais
SRC="${SP_SOURCE:-https://codeload.github.com/masuel254/synchrophotos/tar.gz/refs/heads/main}"
VER="${SP_VERSION:-https://raw.githubusercontent.com/masuel254/synchrophotos/main/docs/version.json}"
OPT=$Z/opt/synchrophotos; ENVR=$Z/etc/relais/relais.env; CADDY=$Z/etc/caddy/Caddyfile; UNIT=$Z/etc/systemd/system/synchrophotos.service
PORT=8091; RELAIS=8080
INST="${SP_INSTALLER:-https://raw.githubusercontent.com/masuel254/synchrophotos/main/installer.sh}"
UNITS=$Z/etc/systemd/system; COURS=$Z/run/synchrophotos   # petit dossier en mémoire, partagé avec le serveur : « demande » et « resultat »
fin() { echo "SynchroPhotos : $*"; [ -d $COURS ] && echo "$*" > $COURS/resultat; exit 0; }
# Par le bouton : on prend d'abord la dernière version de ce programme.
if [ "${1:-}" = bouton ]; then
  P=$(mktemp); curl -fsSL --max-time 30 "$INST" -o "$P" && [ -s "$P" ] && bash -n "$P" && exec /bin/bash "$P" suite "$P"
  rm -f "$P"
fi
# Jamais deux installations à la fois (minuterie et bouton).
mkdir -p $Z/run; exec 9> $Z/run/synchrophotos-maj.verrou; flock -n 9 || { echo "SynchroPhotos : installation déjà en cours"; exit 0; }
getv() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" "$ENVR" 2>/dev/null | tail -n1; }

REC=$(getv REC_DIR); URL=$(getv PUBLIC_URL)
[ -n "$REC" ] && [ -n "$URL" ] || fin "réglages du relais introuvables"
MNT=$(dirname "$REC")
mountpoint -q "$MNT" || fin "disque de la Freebox absent"   # jamais de photos sur le petit disque de la VM
T=$(mktemp -d); trap 'rm -rf "$T"; [ "${1:-}" != suite ] || rm -f "$2"' EXIT

NEUVE=$(curl -fsSL --max-time 30 "$VER" | tr -d ' \n'); [ -n "$NEUVE" ] || fin "version illisible"
ICI=$(cat $OPT/appli/version.json 2>/dev/null | tr -d ' \n')
CHANGE=0
# Les versions 0.1.81 et 0.1.82 recommencent à zéro la copie d'une ancienne vidéo si on les redémarre. On laisse finir celle qui est en cours (12 heures au plus), pas celles qui suivent.
video() {
  local F V=$COURS/video; [ -d $COURS ] && [ -f $OPT/serveur/lisibles.js ] && ! grep -q 'morceaux.csv' $OPT/serveur/lisibles.js || return 1
  F=$(find "$MNT/SynchroPhotos/.synchro/tmp" -name 'lisible-*.mp4' -mmin -10 2>/dev/null | head -n1); [ -n "$F" ] || return 1
  [ -f $V ] || basename "$F" > $V
  [ "$(cat $V)" = "$(basename "$F")" ] && [ -n "$(find $V -mmin -720)" ]
}
# Une copie de l'iPhone est en cours ? On ne coupe rien : nouvel essai dans un quart d'heure.
occupe() {
  local P="$MNT/SynchroPhotos/.synchro"
  [ -z "$(find "$P/depot.jsonl" -mmin -4 2>/dev/null)" ] || return 0   # un .zip de Google est en train d'être rangé
  video && return 0
  if [ -f $OPT/serveur/suivi.js ]; then [ -n "$(find "$P/activite.json" -mmin -5 2>/dev/null)" ]
  else [ -n "$(find "$P/reglages.json" -mmin -5 2>/dev/null)" ] || grep -qi "0100007F:$(printf %04X $PORT) [0-9A-F]*:[0-9A-F]* 01 " /proc/net/tcp; fi   # versions sans suivi : une connexion ouverte suffit
}
if [ "$NEUVE" != "$ICI" ]; then
  if [ -d $OPT ] && occupe; then fin "copie en cours, mise à jour reportée"; fi
  # miniatures des photos (JPEG et HEIC de l'iPhone)
  if ! command -v vipsthumbnail >/dev/null; then
    [ "$(df -Pm "$Z/" | awk 'NR==2{print $4}')" -gt 1200 ] || fin "pas assez de place dans la machine virtuelle"
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o DPkg::Lock::Timeout=300 update -qq && apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends libvips-tools >/dev/null || fin "outil de miniatures non installé, nouvel essai plus tard"
    apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends libheif-plugin-libde265 >/dev/null 2>&1 || true   # inclus d'office dans Debian 12
  fi
  curl -fsSL --max-time 300 "$SRC" -o $T/a.tgz && mkdir $T/x && tar -xzf $T/a.tgz -C $T/x --strip-components=1 --wildcards '*/serveur/*' '*/docs/*' || fin "téléchargement incomplet"
  N=$T/n; mkdir $N && mv $T/x/serveur $N/serveur && mv $T/x/docs $N/appli || fin "téléchargement incomplet"
  for f in serveur/serveur.js serveur/lieux.tsv appli/index.html appli/app.js appli/albums.js appli/personnes.js appli/fichiers.js appli/diapo.js appli/objets.js appli/qui.js appli/infos.js appli/menage.js appli/anciennes.js serveur/anciennes.js appli/lien.js appli/retouche.js appli/lisible.js serveur/lisibles.js appli/partage.html appli/partage.js appli/partage.css serveur/partage.js serveur/semblables.js appli/montage.js serveur/objets.js serveur/mots.json; do [ -s $N/$f ] || fin "fichier manquant : $f"; done
  for f in $N/serveur/*.js $N/appli/*.js; do node --check "$f" || fin "fichier invalide : $f"; done
  if [ -d $OPT ] && occupe; then fin "copie en cours, mise à jour reportée"; fi   # une copie a pu commencer pendant le téléchargement
  rm -rf $OPT.neuf $OPT.avant; mkdir -p "$(dirname $OPT)"; mkdir $OPT.neuf; cp -r $N/serveur $N/appli $OPT.neuf/
  [ -d $OPT ] && mv $OPT $OPT.avant; mv $OPT.neuf $OPT; CHANGE=1
fi

D="$MNT/SynchroPhotos"
mkdir -p "$D/.synchro" && : > "$D/.synchro/.essai" && rm "$D/.synchro/.essai" || fin "impossible d'écrire sur le disque de la Freebox"
[ -f "$D/.synchro/disque" ] || : > "$D/.synchro/disque"

# Mémoire et processeur plafonnés : si SynchroPhotos dépasse, c'est lui qui s'arrête, pas l'enregistrement des caméras.
cat > $T/unit <<FIN
[Unit]
Description=SynchroPhotos (photos sur le disque de la Freebox)
After=network-online.target remote-fs.target
RequiresMountsFor="$MNT"
[Service]
Environment=TZ=Europe/Paris SP_PORT=$PORT SP_BASE=/photos SP_RESERVE_GO=50 SP_ADRESSE=$URL SP_ORIGINE=https://masuel254.github.io SP_LIEN=https://masuel254.github.io/synchrophotos/
Environment="SP_DOSSIER=$D"
Environment=SP_MAJ=/run/synchrophotos SP_VERSION=$VER
RuntimeDirectory=synchrophotos
RuntimeDirectoryMode=0700
RuntimeDirectoryPreserve=yes
ExecStart=/usr/bin/node --max-old-space-size=160 /opt/synchrophotos/serveur/serveur.js
Restart=always
RestartSec=30
Nice=15
IOSchedulingClass=idle
CPUWeight=20
CPUQuota=80%
MemoryHigh=320M
MemoryMax=400M
OOMScoreAdjust=800
OOMPolicy=continue
TasksMax=80
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=CAP_DAC_OVERRIDE CAP_DAC_READ_SEARCH CAP_FOWNER CAP_CHOWN
InaccessiblePaths=-/etc/relais
ReadWritePaths="$D"
[Install]
WantedBy=multi-user.target
FIN
if ! cmp -s $T/unit $UNIT; then install -m 644 $T/unit $UNIT; systemctl daemon-reload; systemctl enable synchrophotos.service >/dev/null 2>&1; CHANGE=1; fi
vivant() { for _ in $(seq 1 40); do curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$PORT/photos/" 2>/dev/null && return 0; sleep "${SP_PAUSE:-3}"; done; return 1; }
if [ $CHANGE = 1 ]; then
  systemctl restart synchrophotos.service
  if ! vivant; then
    if [ -d $OPT.avant ]; then rm -rf $OPT; mv $OPT.avant $OPT; systemctl restart synchrophotos.service; fin "la nouvelle version ne démarre pas, retour à la précédente"; fi
    systemctl stop synchrophotos.service; rm -rf $OPT; fin "ne démarre pas, nouvel essai plus tard"
  fi
  rm -rf $OPT.avant
fi

# Bouton « Mettre à jour maintenant » : le serveur pose un fichier vide, le système lance ce programme. La minuterie du relais n'est pas concernée.
cat > $T/bouton.path <<FIN
[Unit]
Description=SynchroPhotos : mise à jour demandée depuis l'appli
[Path]
PathExists=/run/synchrophotos/demande
Unit=synchrophotos-bouton.service
[Install]
WantedBy=multi-user.target
FIN
cat > $T/bouton.service <<FIN
[Unit]
Description=SynchroPhotos : installation demandée depuis l'appli
[Service]
Type=oneshot
ExecStartPre=/bin/rm -f /run/synchrophotos/demande
ExecStart=/bin/bash /opt/synchrophotos-maj.sh bouton
Nice=19
IOSchedulingClass=idle
MemoryMax=300M
TimeoutStartSec=1800
FIN
B=0; for u in path service; do cmp -s $T/bouton.$u $UNITS/synchrophotos-bouton.$u || { install -m 644 $T/bouton.$u $UNITS/synchrophotos-bouton.$u; B=1; }; done
[ $B = 0 ] || systemctl daemon-reload
if [ -f $Z/opt/synchrophotos-maj.sh ] && systemctl enable synchrophotos-bouton.path >/dev/null 2>&1 && systemctl $([ $B = 0 ] && echo start || echo restart) synchrophotos-bouton.path; then : > $COURS/pret; else rm -f $COURS/pret; fi 2>/dev/null

# Adresse https : /photos va à SynchroPhotos, tout le reste au relais comme avant. (Refait si le relais est réinstallé.)
if ! grep -q SynchroPhotos $CADDY; then
  [ "$(grep -c "^[[:space:]]*reverse_proxy 127.0.0.1:$RELAIS$" $CADDY)" = 1 ] || fin "réglage https inattendu, je n'y touche pas"
  cp -p $CADDY $T/caddy
  awk -v p=$PORT -v r=$RELAIS '$0 ~ "^[[:space:]]*reverse_proxy 127.0.0.1:" r "$" { print "\t# SynchroPhotos\n\t@photos path /photos /photos/*\n\thandle @photos {\n\t\treverse_proxy 127.0.0.1:" p "\n\t}\n\thandle {\n\t\treverse_proxy 127.0.0.1:" r "\n\t}"; next } { print }' $T/caddy > $T/caddy2
  caddy validate --adapter caddyfile --config $T/caddy2 >/dev/null 2>&1 || fin "réglage https refusé, rien de changé"
  cat $T/caddy2 > $CADDY
  if ! systemctl reload caddy || ! curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:$RELAIS/ping; then cat $T/caddy > $CADDY; systemctl reload caddy; fin "https remis comme avant"; fi
fi

# Essai de reconnaissance des personnes : un programme à part, quand la Freebox est tranquille, avec sa propre limite de mémoire et sans réseau. Un échec ici ne gêne rien d'autre.
VIS=$Z/opt/synchrophotos-visages; ETAT="$D/.synchro/visages"
ORT="${SP_ORT:-https://registry.npmjs.org}"; ZOO="${SP_ZOO:-https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models}"
prendre() { curl -fsSL --max-time 900 "$1" -o "$2" && [ "$(sha256sum "$2" | cut -d' ' -f1)" = "$3" ]; }
visages() {
  local A N E=$VIS.neuf P="$ETAT/moteur.tmp"
  case "$(uname -m)" in aarch64) A=arm64;; x86_64) A=x64;; *) return 1;; esac
  if [ ! -f $VIS/pret ]; then
    N=$(cat $VIS.essais 2>/dev/null || echo 0); [ "$N" -lt 3 ] || return 1   # trois téléchargements ratés : on n'insiste pas
    echo $((N + 1)) > $VIS.essais
    [ "$(df -Pm "$Z/opt" | awk 'NR==2{print $4}')" -gt 400 ] || return 1
    mkdir -p "$ETAT"; rm -rf $E; mkdir -p $E/node_modules/onnxruntime-node $E/node_modules/onnxruntime-common
    prendre "$ORT/onnxruntime-node/-/onnxruntime-node-1.31.1.tgz" "$P" d7a3de2b1bba92614abc74af909cc0ba4f4dd5347735418794edeb58cfef2d22 && tar -xzf "$P" -C $E/node_modules/onnxruntime-node --strip-components=1 --wildcards package/package.json 'package/dist/*.js' "package/bin/napi-v6/linux/$A/*" \
      && prendre "$ORT/onnxruntime-common/-/onnxruntime-common-1.31.1.tgz" "$P" 967acac0c2a22122461e526aeda07305da7289d94f276920d8a6919483f07bfc && tar -xzf "$P" -C $E/node_modules/onnxruntime-common --strip-components=1 --wildcards package/package.json 'package/dist/cjs/*' \
      && prendre "$ZOO/face_detection_yunet/face_detection_yunet_2023mar.onnx" $E/yunet.onnx 8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4 \
      && prendre "$ZOO/face_recognition_sface/face_recognition_sface_2021dec.onnx" $E/sface.onnx 0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79 \
      || { rm -rf "$P" $E; return 1; }
    rm -f "$P"; : > $E/pret; rm -rf $VIS; mv $E $VIS
  fi
  cat > $T/visages.service <<FIN
[Unit]
Description=SynchroPhotos : reconnaissance des personnes
RequiresMountsFor="$MNT"
[Service]
Type=oneshot
Environment=TZ=Europe/Paris SP_MOTEUR=/opt/synchrophotos-visages
Environment="SP_DOSSIER=$D"
ExecStart=/usr/bin/node --max-old-space-size=96 /opt/synchrophotos/serveur/visages.js
TimeoutStartSec=5h
Nice=19
IOSchedulingClass=idle
CPUWeight=20
CPUQuota=80%
MemoryHigh=300M
MemoryMax=340M
MemorySwapMax=0
OOMScoreAdjust=1000
TasksMax=40
PrivateNetwork=yes
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
CapabilityBoundingSet=CAP_DAC_OVERRIDE CAP_DAC_READ_SEARCH CAP_FOWNER CAP_CHOWN
InaccessiblePaths=-/etc/relais
ReadWritePaths="$ETAT"
FIN
  cat > $T/visages.timer <<FIN
[Unit]
Description=SynchroPhotos : reconnaissance des personnes, dès que la Freebox est tranquille
[Timer]
OnCalendar=*:07/20
[Install]
WantedBy=timers.target
FIN
  mkdir -p "$ETAT"; [ -f "$ETAT/etat.json" ] || echo '{"etat":"prevu"}' > "$ETAT/etat.json"
  local C=0 u; for u in service timer; do cmp -s $T/visages.$u $UNITS/synchrophotos-visages.$u || { install -m 644 $T/visages.$u $UNITS/synchrophotos-visages.$u; C=1; }; done
  [ $C = 0 ] || { systemctl daemon-reload; systemctl enable synchrophotos-visages.timer >/dev/null 2>&1; systemctl restart synchrophotos-visages.timer; }
}
# Ce qu'il y a sur les photos (plage, chien, neige…) : le même moteur, avec un autre modèle. Passe après les visages.
OBJ=$Z/opt/synchrophotos-objets; ETATO="$D/.synchro/objets"; MODELE="${SP_MODELE:-https://raw.githubusercontent.com/masuel254/synchrophotos/modeles/image-v1.onnx}"
objets() {
  local N P="$ETATO/modele.tmp" C=0 u
  [ -f $VIS/pret ] || return 1
  mkdir -p "$ETATO"
  if [ ! -f $OBJ/image-v1.onnx ]; then
    N=$(cat $OBJ.essais 2>/dev/null || echo 0); [ "$N" -lt 3 ] || return 1
    echo $((N + 1)) > $OBJ.essais
    [ "$(df -Pm "$Z/opt" | awk 'NR==2{print $4}')" -gt 250 ] || return 1
    prendre "$MODELE" "$P" dc26bab53bf9f6a1d5beb1ba63322fbe8f02f1165e2f560562188e55cb3f326b && mkdir -p $OBJ && cp "$P" $OBJ/neuf && mv $OBJ/neuf $OBJ/image-v1.onnx || { rm -f "$P" $OBJ/neuf; return 1; }
    rm -f "$P"
  fi
  # la même fiche que pour les visages, avec moins de mémoire
  sed -e 's/reconnaissance des personnes/ce qu'"'"'il y a sur les photos/' -e 's|^Environment=TZ=.*|& SP_IMAGE=/opt/synchrophotos-objets/image-v1.onnx SP_MIN_DEPART=290|' -e 's|serveur/visages.js|serveur/objets.js|' \
    -e 's/^MemoryHigh=.*/MemoryHigh=260M/' -e 's/^MemoryMax=.*/MemoryMax=300M/' -e "s|^ReadWritePaths=.*|ReadWritePaths=\"$ETATO\"|" $T/visages.service > $T/objets.service
  sed -e 's/reconnaissance des personnes/ce qu'"'"'il y a sur les photos/' -e 's|:07/20|:17/20|' $T/visages.timer > $T/objets.timer
  [ -f "$ETATO/etat.json" ] || echo '{"etat":"prevu"}' > "$ETATO/etat.json"
  for u in service timer; do cmp -s $T/objets.$u $UNITS/synchrophotos-objets.$u || { install -m 644 $T/objets.$u $UNITS/synchrophotos-objets.$u; C=1; }; done
  [ $C = 0 ] || { systemctl daemon-reload; systemctl enable synchrophotos-objets.timer >/dev/null 2>&1; systemctl restart synchrophotos-objets.timer; }
}
# Pas pendant un envoi, ni quand quelqu'un attend devant le bouton « Mettre à jour maintenant » : la minuterie suivante s'en charge.
if [ "${1:-}" != suite ] && ! occupe; then
  visages || echo "SynchroPhotos : recherche des visages non installée"
  objets || echo "SynchroPhotos : reconnaissance des images non installée"
fi
fin "en marche ($(tr -d '{}"\n' < $OPT/appli/version.json))"
