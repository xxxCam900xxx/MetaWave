![MetaWave Banner](/concept/images/MetaWave%20-%20Banner.png)

# MetaWave
**Music without limits, streaming without ads**

MetaWave ist ein innovativer Audio-Media-Server mit Client-Anwendung, der es ermöglicht, YouTube-Playlists werbefrei und gemeinsam mit Freunden oder Kollegen zu streamen. Das System lädt automatisch monatlich Playlists herunter und streamt sie endlos im Shuffle-Modus. 

## Was ist MetaWave?

MetaWave löst das Problem des gemeinsamen Musik-Streamings ohne Werbung und mit vollständiger Kontrolle über die Playlist. Jeder verbundene Client kann Songs überspringen, neu shuffeln und die Lautstärke anpassen - alles synchron für alle Teilnehmer.

Beim Auswählen eines späteren Titels in der Queue werden nur die
übersprungenen Titel zufällig wieder in die verbleibende Queue eingefügt.
Die Reihenfolge der anderen Titel bleibt erhalten; der Shuffle-Button mischt
die verbleibende Queue.

### Hauptfunktionen
- **Werbefreies Streaming** von YouTube-Playlists
- **Synchrones Hören** mit mehreren Teilnehmern
- **Gemeinsame Kontrolle** (Skip, Shuffle, Queue Management)
- **Voting und Musikstatistiken** mit Ranglisten und Künstleranteilen
- **Playlist-Sendeplan** mit Hauptplaylist und jährlich wiederkehrenden Saison-Zeiträumen
- **Sichere Authentifizierung** mit monatlichen Wave-Tokens
- **URL-basierter Login** für direkten Zugriff ohne manuelle Token-Eingabe
- **Cross-Platform Client** (Web, iOS, Android via Expo)
- **Individuelle Lautstärkeregelung** pro Client
- **Push-Benachrichtigungen** für neue Tokens

## Projektstruktur

```
MetaWave/
├── app/                          # Client-Anwendungen
│   ├── metawave_app/            # React Native App (Expo)
│   ├── metawave_database/       # Datenbank Setup
│   └── metawave_server/         # Backend Services
│       ├── downloader/          # YouTube Downloader Service
│       ├── radio/               # Radio Streaming Engine
│       └── shared/              # Gemeinsame Ressourcen
├── concept/                     # Projekt-Dokumentation
├── docker/                      # Docker Container Setup
└── README.md                    # Diese Datei
```

## Schnellstart

Docker Desktop starten und im Projekt-Hauptordner in PowerShell ausführen:

```powershell
docker compose -f .\docker\compose.enviroment.yaml up -d
```

Anschliessend [http://localhost](http://localhost) öffnen. Für den ersten Start
mit Konfiguration und Image-Build siehe die
[einfache Docker-Anleitung](docker/QUICKSTART.md). Der Client läuft bereits
im Container; ein zusätzliches `npm start` ist dafür nicht nötig.
Für einen Linux-Server mit bestehender Installation, Backup, Update und
Playlist-Sync siehe die [Server-Anleitung](DEPLOYMENT.md).

## Architektur & Infrastruktur

![Infrastruktur](/concept/images/Infrastructure.drawio.png)

### Komponenten

- **Frontend Client**: React Native App mit Expo (Web, iOS, Android)
- **Backend Server**: Node.js mit Express
- **Datenbank**: MySQL für User-Management und Metadaten
- **Downloader**: Python-basierter YouTube-zu-Audio Converter
- **Notification Service**: E-Mail-Benachrichtigungen für die Token-Verteilung

### Services

| Service | Technologie | Beschreibung |
|---------|------------|-------------|
| **Authentication** | Node.js + JWT | Monatliche Wave-Token Generation |
| **Radio Engine** | Node.js + WebSocket | Audio-Streaming & Kontrolle |
| **Notification** | Node.js + Nodemailer | Token-Verteilung |
| **Downloader** | Python + yt-dlp | YouTube-zu-Audio Konvertierung |

## Dokumentation

| Datei | Beschreibung |
|-------|-------------|
| [DEPLOYMENT.md](DEPLOYMENT.md) | Linux-Server: Backup, Update, Start und Playlist-Sync |
| [URL_LOGIN.md](URL_LOGIN.md) | URL-Parameter Login Feature |
| [concept/README.md](concept/README.md) | Detaillierte Projektbeschreibung |
| [concept/ENDPOINTS.md](concept/ENDPOINTS.md) | API-Dokumentation |
| [concept/DOWNLOADER_LOGIC.md](concept/DOWNLOADER_LOGIC.md) | Downloader-Architektur |
| [concept/URL_LOGIN_DEMO.html](concept/URL_LOGIN_DEMO.html) | Interaktive Login-Demo |
| [docker/README.md](docker/README.md) | Docker Setup Guide |
| [docker/GET_YT_COOKIES.md](docker/GET_YT_COOKIES.md) | YouTube Cookie Setup |

## Entwicklung

### Lokale Entwicklung

1. **Backend starten**
   ```bash
   cd app/metawave_server/radio
   npm install
   npm start
   ```

2. **Frontend entwickeln**
   ```bash
   cd app/metawave_app
   npm install
   npm run web    # Für Web-Development
   npm run ios    # Für iOS Simulator
   npm run android # Für Android Emulator
   ```

3. **Downloader testen**
   ```bash
   cd app/metawave_server/downloader
   pip install -r requirements.txt
   python download_chunk.py
   ```

### API-Endpunkte

Die vollständige API-Dokumentation finden Sie in [concept/ENDPOINTS.md](concept/ENDPOINTS.md).

Wichtige Endpunkte:
- `POST /auth/login` - Authentifizierung mit Wave-Token
- `GET /auth/login?wavetoken=...` - URL-basierte Authentifizierung (neu!)
- `GET /stream` - Audio-Stream abrufen
- `GET /stream/control/skip` - Nächsten Song abspielen
- `POST /notification/email/invite` - E-Mail-Benachrichtigungen aktivieren

### URL-basierter Login

MetaWave unterstützt jetzt direkten Zugriff über URL-Parameter:

```
https://metawave.example.com/?wavetoken=MW202601-RADIO
```

Dies ermöglicht:
- **Shortcuts & Bookmarks** mit eingebettetem Token
- **Direct Access Links** für interne Tools
- **Schnellzugriff** ohne manuelle Token-Eingabe

Mehr Details: [URL_LOGIN.md](URL_LOGIN.md) | Demo: [URL_LOGIN_DEMO.html](concept/URL_LOGIN_DEMO.html)

## Konfiguration

### Environment Variablen

Erstellen Sie `.env` Dateien für:
- Database-Konfiguration
- YouTube API Credentials
- SMTP-Konfiguration für E-Mail-Benachrichtigungen
- JWT Secrets

Beispiel-Konfigurationen finden Sie in den jeweiligen Docker-Ordnern.

## Client Features

### Voting und Statistiken

Im Player kann jeder Browser pro Wiedergabe des aktuellen Titels eine positive
oder negative Stimme abgeben, ändern oder durch erneutes Anklicken zurücknehmen.
Bei einem erneuten Liedstart kann neu abgestimmt werden; frühere Stimmen bleiben
in den Gesamträngen erhalten. Pause und Fortsetzen zählen nicht als neuer Start.
Bereits vor dieser Umstellung abgegebene Stimmen bleiben als historische Stimmen
erhalten. Die zufällige
Browser-ID liegt im lokalen Speicher: Nach dem Löschen der Browserdaten oder
auf einem anderen Gerät gilt eine neue ID. Das ist keine manipulationssichere
Identitätsprüfung.

Das Statistik-Symbol im Player öffnet eine eigene Seite mit Ranglisten nach
Upvotes, Downvotes und Abspielstarts sowie Künstleranteilen an den aktiven Titeln. Gezählt
werden serverseitige Liedstarts ab Einführung der Funktion, nicht Zuhörer oder
vollständig gehörte Titel. Künstler werden nach dem hinterlegten Künstlerfeld
gruppiert; gemeinsam angegebene Künstler bleiben eine Gruppe.

Stimmen und Zähler liegen im
persistenten Songs-Volume unter `.metawave-voting/statistics.json`; wer Zugriff
auf diesen Speicher hat, sollte ihn wie andere Nutzungsdaten behandeln.

### Web-App
- Responsive Design für Desktop und Mobile
- Live-Synchronisation mit anderen Clients
- Playlist-Management
- Volume-Kontrolle

### Mobile App (React Native)
- Native iOS/Android Performance
- Push-Benachrichtigungen
- Offline-Fähigkeiten
- Gesture-basierte Kontrollen

## Sicherheit

- **Wave-Token**: Monatlich rotierende JWT-Token
- **Sichere API**: CORS und Rate-Limiting
- **Firewall-Integration**: Für produktive Deployments
- **SSL/TLS**: HTTPS für alle Verbindungen

## Deployment

### Produktiv-Deployment
Detaillierte Anweisungen für das produktive Deployment finden Sie in [DEPLOYMENT.md](DEPLOYMENT.md).

### Docker-Compose
Das Projekt nutzt ein modulares Docker-Setup:
- `compose.enviroment.yaml` - Haupt-Orchestration
- `compose.database.yaml` - MySQL Setup
- `compose.server.yaml` - Backend Services
- `compose.app.yaml` - Frontend Container

## Contributing

1. Fork das Repository
2. Erstelle einen Feature-Branch (`git checkout -b feature/amazing-feature`)
3. Commit deine Änderungen (`git commit -m 'Add amazing feature'`)
4. Push zum Branch (`git push origin feature/amazing-feature`)
5. Erstelle einen Pull Request

## Lizenz

Dieses Projekt steht unter der [LICENSE](LICENSE) - siehe die Lizenz-Datei für Details.

## Support & Kontakt

Bei Fragen oder Problemen:
- Erstelle ein Issue im Repository
- Prüfe die Dokumentation in `/concept/`
- Folge dem Setup-Guide in `/docker/README.md`

---

**MetaWave** - Entwickelt mit ❤️ für das ultimative gemeinsame Musik-Erlebnis.
