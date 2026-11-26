# MetaWave auf einem Linux-Server betreiben

Diese Anleitung führt dich durch **Update, Start, Playlist-Sync und Kontrolle**.
Sie geht von Ubuntu/Debian, Docker Compose v2 und einem Checkout unter
`~/MetaWave` aus. Falls dein Checkout woanders liegt, passe den Pfad an. Die
Befehle laufen **per SSH auf dem Server**, nicht auf deinem Windows-PC.

> **Wichtig für einen öffentlichen Server:** Das vorhandene Compose-Setup ist
> keine vollständig abgesicherte Produktionsinstallation. Es veröffentlicht
> App und API direkt auf allen Host-Netzwerkadressen; die App wird mit dem
> Expo-Webserver betrieben. Für öffentlichen Zugriff brauchst du insbesondere
> HTTPS, einen passend konfigurierten Reverse Proxy mit WebSocket-Unterstützung
> und Netzwerkbeschränkungen. Prüfe die Sicherheitsanforderungen vor der
> Freigabe. Ein einfacher HTTP-Zugriff über eine öffentliche IP überträgt
> Logins und Tokens unverschlüsselt.

## 1. Vor dem Update: laufendes System prüfen

Verbinde dich per SSH. Falls das Repository noch nicht auf dem Server liegt,
klone es einmalig; wähle bei Bedarf stattdessen die SSH-URL deines
Git-Zugangs:

```bash
ssh BENUTZER@SERVER
git clone https://github.com/xxxCam900xxx/MetaWave.git ~/MetaWave
```

Ist `~/MetaWave` bereits vorhanden, **nicht erneut klonen**. Öffne das
Verzeichnis und prüfe den Zustand:

```bash
cd ~/MetaWave
git status
git branch --show-current
docker version
docker compose version
docker compose -f docker/compose.enviroment.yaml ps --all
```

Bei einer **Neuinstallation** gibt es noch keine Container und Volumes:
Überspringe die Sicherung in
Abschnitt 2, erstelle die Konfiguration in Abschnitt 3 und starte in Abschnitt
4. Bei einem bestehenden System hingegen zuerst die Sicherung durchführen.

Docker Compose muss `include` unterstützen (mindestens Version 2.20).
Falls dein Benutzer Docker nicht ausführen darf, verwende für die
Docker-Befehle `sudo` oder richte den Zugriff nach der
[Docker-Installationsanleitung](https://docs.docker.com/engine/install/) ein.
Mitgliedschaft in der Docker-Gruppe entspricht weitreichendem Root-Zugriff.

Prüfe vor `git pull`, ob der richtige Branch ausgecheckt ist und ob lokale
Änderungen oder unversionierte Dateien betroffen sind. Nicht einfach
überschreiben: eigene Änderungen zuerst sichern oder klären. Die lokalen
`.env`-Dateien und Cookies dürfen nicht ins Repository gelangen.

**Ein Update unterbricht das Radio und kann laufende Downloads und
Speaker-Vorbereitungen abbrechen.** Warte nach Möglichkeit, bis der Playlist
Manager keinen laufenden Sync mehr anzeigt. Plane ein Wartungsfenster.

## 2. Sicherung vor jedem Update

Die Datenbank verwendet derzeit ein **anonymes Docker-Volume**. Beim Entfernen
oder Neuerstellen des Containers kann eine neue, leere Datenbank entstehen.
Sichere deshalb vor dem Update Datenbank und Daten-Volumes; verlasse dich nicht
allein auf den Weiterbestand des Volumes. Verwende kein `down -v`, `docker
volume prune` oder ähnliches. Ein Backup ist erst nach einem erfolgreichen
Restore-Test auf einem getrennten Testsystem verlässlich.

Das folgende Beispiel sichert die Dienste mit einer kurzen Unterbrechung.
Es geht vom Compose-Projektnamen `metawave` und den Standard-Volume-Namen aus.
Falls du einen anderen Projektnamen benutzt, zuerst die tatsächlichen Namen
mit `docker volume ls` und `docker inspect` ermitteln und unten anpassen.

```bash
cd ~/MetaWave
umask 077
BACKUP_DIR="$HOME/metawave-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

# Prüfen, ob diese Volumes existieren; andernfalls nicht fortfahren.
docker volume inspect metawave_songs metawave_speaker_data > /dev/null

# Schreibtätigkeit beenden. Das Radio ist danach nicht verfügbar.
docker compose -f docker/compose.enviroment.yaml stop downloader radio metawave-speaker
```

Nur wenn Volume-Prüfung und Stoppen erfolgreich waren, den Dump ausführen:

```bash
# Datenbank-Dump erzeugen. Das Passwort wird im Container aus dessen
# Umgebung gelesen und nicht in die Kommandozeile eingetragen.
docker compose -f docker/compose.enviroment.yaml exec -T database sh -c \
  'exec mariadb-dump -u root -p"$MARIADB_ROOT_PASSWORD" --single-transaction --routines --events --databases "$MARIADB_DATABASE"' \
  > "$BACKUP_DIR/database.sql"
```

Prüfe unmittelbar den Exit-Code des Dump-Befehls und die Datei:

```bash
echo "Exit-Code: $?"
ls -lh "$BACKUP_DIR/database.sql"
```

Nur bei Exit-Code **0** und einer nicht leeren Datei fortfahren. Bei einem
Fehler ist die Sicherung unvollständig; behebe ihn, bevor du das Update
startest. Für die Dateiarchive wird `alpine:3.20` bei Bedarf von Docker Hub
geladen:

```bash
docker run --rm \
  --mount type=volume,source=metawave_songs,target=/source,readonly \
  --mount type=bind,source="$BACKUP_DIR",target=/backup \
  alpine:3.20 tar -czf /backup/songs.tar.gz -C /source .

docker run --rm \
  --mount type=volume,source=metawave_speaker_data,target=/source,readonly \
  --mount type=bind,source="$BACKUP_DIR",target=/backup \
  alpine:3.20 tar -czf /backup/speaker-data.tar.gz -C /source .

ls -lh "$BACKUP_DIR"
```

Beide `docker run`-Befehle müssen erfolgreich sein. `songs` enthält Musik,
Metadaten, Sync-Status und Statistiken; `speaker_data` enthält
Speaker-Einstellungen und Beiträge. Modell-Caches (`metawave_ollama_models`
und `metawave_speaker_models`) sind hier **nicht** enthalten und müssen bei
Verlust erneut heruntergeladen oder separat gesichert werden. Sichere ausserdem
die drei `.env`-Dateien, gegebenenfalls Cookies sowie Reverse-Proxy- und
Zertifikatskonfiguration geschützt und getrennt vom Server. Backups enthalten
vertrauliche Daten; Zugriffe beschränken und regelmässig einen Restore auf
einem separaten Testsystem prüfen.

Falls du das Update jetzt nicht durchführen möchtest, starte die gestoppten
Dienste wieder mit dem Startbefehl aus Abschnitt 4.

## 3. Konfiguration prüfen

Für eine bestehende Installation vorhandene Dateien **nicht überschreiben**.
Bei einer Neuinstallation fehlen sie möglicherweise; dann erstelle sie:

```bash
cd ~/MetaWave
nano docker/metawave_database/.env
nano docker/metawave_server/.env
nano docker/metawave_app/.env
```

In `nano` speicherst du mit `Strg+O`, Enter; mit `Strg+X` beendest du.

### Datenbank: `docker/metawave_database/.env`

```env
MARIADB_ROOT_PASSWORD=EIGENES_LANGES_ROOT_PASSWORT
MARIADB_DATABASE=database_metawave
MARIADB_USER=metawave_user
MARIADB_PASSWORD=EIGENES_LANGES_DB_PASSWORT
```

### Server: `docker/metawave_server/.env`

```env
DB_HOST=database
DB_PORT=3306
DB_NAME=database_metawave
DB_USER=metawave_user
DB_PASS=EIGENES_LANGES_DB_PASSWORT
AUTH_SECRET=LANGER_ZUFAELLIGER_GEHEIMER_WERT
AUTH_TOKEN_EXPIRY=3600
NODE_ENV=production
YT_COOKIES=
```

`DB_PASS`, Benutzer und Datenbankname müssen zu den Datenbankwerten passen.
Erzeuge für eine Neuinstallation z. B. mit `openssl rand -hex 32` einen
Zufallswert für `AUTH_SECRET`. Bei einer bereits initialisierten Datenbank
ändert eine nachträglich bearbeitete `.env` **nicht** automatisch die
gespeicherten MariaDB-Zugangsdaten. Ein neuer `AUTH_SECRET` macht bestehende
Anmelde-Tokens ungültig.

### App: `docker/metawave_app/.env`

```env
EXPO_PUBLIC_API_BASE=https://api.DEINE-DOMAIN
```

Hier steht die **vom Browser erreichbare HTTPS-Basisadresse der API**, ohne
abschliessenden Slash. Der Reverse Proxy muss diese Adresse auf den
Radio-Service weiterleiten und WebSocket-Upgrades unterstützen. `localhost`
wäre aus Sicht eines externen Browsers dessen eigener Rechner. HTTPS-App und
HTTP-API führen zudem zu Mixed-Content-Problemen.

Bei `NODE_ENV=production` erlaubt die API als Browser-Origin derzeit nur
`https://metawave.timofej.ch` und `https://www.metawave.timofej.ch`. Für eine
andere App-Domain muss die Origin-Liste in
[`server.js`](app/metawave_server/radio/server.js) angepasst und das Radio-Image
neu gebaut werden. CORS ist keine Zugriffskontrolle für die API; nicht einfach
durch den Entwicklungsmodus ersetzen.

Der Downloader-Build erwartet eine Cookie-Datei im Quellverzeichnis, auch wenn
keine Cookies benutzt werden. Falls sie noch nicht existiert, lege einen
Platzhalter an, **ohne eine bestehende Datei zu überschreiben**:

```bash
cd ~/MetaWave
if [ ! -e app/metawave_server/downloader/www.youtube.com_cookies.txt ]; then
  printf '# Netscape HTTP Cookie File\n' > app/metawave_server/downloader/www.youtube.com_cookies.txt
fi
```

Mit `YT_COOKIES=` werden keine Cookies verwendet. Echte Cookies sind
Zugangsdaten und werden aktuell **ins Downloader-Image kopiert**. Datei, Image
und Backups entsprechend schützen; Hinweise zum Export stehen in
der [Cookie-Anleitung](docker/GET_YT_COOKIES.md).

## 4. Neueste Version holen und starten

Erst nach erfolgreicher Sicherung und Prüfung der Konfiguration:

```bash
cd ~/MetaWave
git pull --ff-only
```

Wenn Git einen Fehler meldet, nicht mit den folgenden Update-Befehlen
fortfahren, sondern Branch, lokale Änderungen und Upstream prüfen. Prüfe
nach dem Pull auch Release-Hinweise und Konfigurationsänderungen. Die
`init.sql` wird nur bei einer **neuen** MariaDB-Datenbank initial ausgeführt;
ein neues Image führt sie nicht automatisch auf einer vorhandenen Datenbank
erneut aus. Erforderliche Migrationen sind daher gesondert zu prüfen.

```bash
docker compose -f docker/compose.enviroment.yaml up -d --build
docker compose -f docker/compose.enviroment.yaml ps --all
```

Der Build und der erste Modell-Download können lange dauern und benötigen
mehrere GB Speicher. `database`, `radio` (Container `server`), `downloader`,
`app` (Container `client`), `ollama` und `metawave-speaker` sollen laufen.
`ollama-init` mit `Exited (0)` ist normal; ein anderer Exit-Code ist ein
Fehler. Bei einem fehlgeschlagenen Build oder Start Logs prüfen und das
System nicht als erfolgreich aktualisiert betrachten.

**Optional NVIDIA-GPU:** Verwende statt des obigen `up`-Befehls den folgenden
Befehl, aber nur wenn NVIDIA-Treiber und NVIDIA Container Toolkit
auf dem Server eingerichtet und GPU-Zugriff für Docker bereits geprüft sind:

```bash
docker compose -f docker/compose.enviroment.yaml \
  -f docker/compose.speaker-gpu.yaml up -d --build
```

Dieses Override aktiviert CUDA für Speaker und Ollama. Ohne Override läuft der
Speaker auf CPU. Wenn du das Override bereits verwendest, gib es bei den
`up`- und `build`-Befehlen weiterhin an, sonst kann die GPU-Konfiguration
verloren gehen. Mehr dazu in der [Speaker-Anleitung](app/metawave_speaker/README.md#cpu-und-nvidia-gpu).

## 5. Playlist-Sync starten

1. Öffne deine öffentliche **HTTPS-App-Adresse** im Browser und melde dich mit
   dem aktuellen WaveToken an. Falls du ihn benötigst:

   ```bash
   docker compose -f docker/compose.enviroment.yaml logs --tail 100 radio
   ```

   Suche nach `Aktueller MetaWave Code`. Logs und Token vertraulich behandeln.
2. Öffne **Einstellungen → Playlist Manager**. Füge bei Bedarf eine
   erreichbare YouTube-Playlist hinzu und lasse sie aktiv. Bestehende
   Playlists bleiben in der Datenbank.
3. Klicke **Jetzt synchronisieren** und beobachte Status und Meldungen im
   Playlist Manager. Auch im Terminal:

   ```bash
   docker compose -f docker/compose.enviroment.yaml logs -f --tail 100 downloader
   ```

   `Strg+C` beendet nur die Log-Anzeige, nicht den Sync. Der Downloader muss
   während des gesamten Laufs verfügbar bleiben. Grosse Playlists können
   lange dauern. Es läuft höchstens ein Sync gleichzeitig.
4. Warte auf den erfolgreichen Abschluss; ein gestarteter Download allein
   bedeutet noch keinen erfolgreichen Sync. Danach Player öffnen und
   Wiedergabe prüfen. Metadaten werden vom Radio normalerweise automatisch
   nachgeladen; nach einem Neustart kann dies etwas dauern.

Der Sync lädt neue Titel, prüft die Downloads und ergänzt LUFS-Werte.
Zusätzlich läuft er monatlich ab dem **1. um 06:00 Uhr Schweizer Zeit**.
War der Dienst ausgeschaltet, wird ein fälliger Lauf nach dem Start
nachgeholt; nach einem Fehler frühestens eine Stunde später erneut versucht.
Du kannst ihn auch manuell anstossen.

**Entfernte Titel:** Die automatische Dateibereinigung ist derzeit gesperrt,
solange das Radio läuft. Stehen entfernte Titel zur Bereinigung an, endet
der Sync deshalb mit einem Fehler; bereits heruntergeladene Titel und
LUFS-Werte bleiben erhalten. Nicht durch einfaches dauerhaftes Setzen von
`ALLOW_OFFLINE_CLEANUP=1` umgehen: Eine Bereinigung ist nur bei während des
gesamten Bereinigungslaufs gestopptem Radio und nach Datensicherung sicher.
Auch leere oder nicht erreichbare Playlists und fehlgeschlagene Downloads
führen zu einem Fehler statt einer unkontrollierten Bereinigung.

Verwende nur Inhalte, für die du die erforderlichen Nutzungsrechte besitzt.
Die älteren Chunk-Skripte sind kein Ersatz für den normalen Playlist-Manager-Sync.

## 6. Nach dem Update kontrollieren

```bash
cd ~/MetaWave
docker compose -f docker/compose.enviroment.yaml ps --all
docker compose -f docker/compose.enviroment.yaml logs --tail 100 database radio downloader
docker compose -f docker/compose.enviroment.yaml logs --tail 100 ollama-init metawave-speaker
curl -I http://localhost/
curl -I http://localhost:8000/
```

Der API-Root leitet normalerweise auf `/swagger` um; eine Weiterleitung ist
hier kein Fehler. Diese lokalen Checks beweisen nur die Erreichbarkeit auf dem
Server. Teste zusätzlich von einem externen Gerät über HTTPS:

- App öffnen, anmelden und prüfen, dass bestehende Playlists vorhanden sind.
- Sync-Status prüfen; bei Bedarf manuell synchronisieren und Abschluss abwarten.
- Player starten, Titelwechsel und gemeinsame Steuerung auf zwei Geräten testen
  (auch WebSocket-Verbindung über den Proxy).
- Falls genutzt, unter **Einstellungen → Speaker** eine Vorschau testen.

Bei Fehlern zuerst die Logs des betroffenen Dienstes prüfen. Für
`Downloader nicht erreichbar` müssen Datenbank und Downloader laufen. Bei
YouTube-Fehlern Playlist-Zugriff und gegebenenfalls Cookies prüfen; bei
Browser-CORS-/Mixed-Content-Fehlern öffentliche API-Adresse, HTTPS,
Origin-Liste und Proxy prüfen. Nach einem unerwartet leeren System keine
neuen Daten überschreiben: Container und Volume-Zuordnung prüfen und ggf.
die Sicherung kontrolliert wiederherstellen.

## 7. Betrieb und Sicherheit

- Zum vorübergehenden Anhalten: `docker compose -f docker/compose.enviroment.yaml stop`.
  Wieder starten: `docker compose -f docker/compose.enviroment.yaml up -d`
  (bei GPU-Betrieb das Override ergänzen).
- Die Compose-Datei bindet Port **80** für die App und **8000** für die API
  an alle Host-Adressen. Ein Proxy allein schliesst diese direkten Zugänge
  nicht. Sorge dafür, dass nur der Proxy öffentlich erreichbar ist; beachte,
  dass Docker veröffentlichte Ports an manchen Host-Firewall-Regeln vorbei
  routen kann. Cloud-Firewall und tatsächliche externe Erreichbarkeit prüfen.
  Datenbank, Downloader, Ollama und Speaker haben hier keine veröffentlichten
  Host-Ports.
- HTTPS-Zertifikate, DNS, WebSocket-Upgrades und Proxy-Zugriff auf App und API
  müssen zur eigenen Infrastruktur passen. Ein Host-Proxy auf Port 80
  kollidiert mit dem bereits belegten App-Port; die Bindings müssen dann
  entsprechend angepasst werden.
- Die aktuelle API ist nicht allein durch CORS geschützt. Prüfe insbesondere
  Authentifizierung, Rate-Limits, Zugangsbeschränkung, Updates und Monitoring,
  bevor du einen öffentlichen Dienst freigibst.
- Die initiale Schema-Datei ist keine allgemeine Migrationslösung. Vor jedem
  Update Änderungen und benötigte Migrationen prüfen und Backups auf einem
  separaten System testweise wiederherstellen.
