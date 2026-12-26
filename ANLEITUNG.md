# Gruppenausfahrt — Web-App für gemeinsame Radtouren

Eine Seite, ein Link. Wer ihn öffnet, ist dabei: keine Installation, kein Konto, kein App Store. Läuft auf iPhone und Android im Browser.

## Was sie zeigt

Die Idee ist eine Linie: Die Gruppe ist ein senkrechter Strich, jeder Fahrer ein Punkt darauf. **Rot bist immer du**, alle anderen sind schwarz. Es gibt keine Reiterleiste; die App folgt den drei Momenten einer Ausfahrt.

**Vorher**
- **Start** – deine letzte Fahrt auf der Karte, dein Stand in der Liga, alle Fahrten und ein Knopf: **Neue Ausfahrt**.
- **Treffpunkt** – wer ist schon da, wer noch wie weit weg? Liste und Karte aktualisieren sich von selbst. **Link senden** oder den QR-Code zeigen (Tipp vergrößert ihn). **Los** startet deine Fahrt; jeder tippt das bei sich. Ist jemand schon losgefahren, sagt es die Überschrift.
- **Strecke** – frei fahren oder eine gespeicherte Fahrt bzw. GPX-Datei als Linie. Mit **Gegen dich selbst fahren** rollt die alte Zeit als Schatten mit.

**Unterwegs**
- **Gruppe** – eine große Zahl (dein Tempo), darunter der nächste Anstieg, dann alle in Fahrreihenfolge mit ihrer Lücke zu dir. Die Abstände der Zeilen wachsen mit der Lücke, aber niemand verdeckt einen anderen.
- **Im Anstieg wird der Bildschirm rot.** Mit einer Strecke zählt die große Zahl die Meter bis oben. Ohne Strecke weiß niemand, wo oben ist; dann bleibt das Tempo stehen, bis der Führende über die Kuppe ist.
- **Karte** – alle auf der Karte, mit Lücke; **Ganze Strecke** zeigt die Route im Ganzen. Ziehen und Zoomen mit den Fingern.
- **Halt** ist immer ein Tipp, **Nachricht** öffnet sechs große Felder.

**Danach**
- **Seite der Fahrt** – öffnet sich nach dem Beenden von selbst: Kilometer, Karte, Verlauf der Abstände. Der Regler fährt dich durch die Fahrt: Der rote Punkt läuft über die Karte, darunter stehen Kilometer und Platz. Dazu Anstiege, Bestzeiten, Zeit vorn im Wind; Teilen als Bild, Nochmal fahren, Replay, GPX, Liga, Löschen.
- **Alle Fahrten** – alle Strecken auf einer Karte, Liste, Segmente und Rekorde.
- **Liga** – der optionale Wettbewerb mit Freunden (siehe unten).
- **Profil** (runder Knopf oben rechts) – Name, hell/dunkel, Sprache, Konto, Straßenkarte, Datenschutz, Hilfe mit Demo-Fahrt, Erweitertes.

Die Zurück-Taste des Handys schließt die offene Seite. Während einer Fahrt fragt sie nach, statt zu beenden.

---

## Aufspielen

Lade **eine** dieser Varianten auf deinen Webspace:

- **`ausfahrt.html`** — alles in einer Datei. Hochladen, fertig.
- **Der Ordner** (`index.html`, `css/`, `js/`, `fonts/`) — wenn du am Code weiterbasteln willst. `python3 build.py` baut daraus wieder die Einzeldatei.

**HTTPS ist Pflicht.** Ohne verschlüsselte Verbindung geben Browser weder GPS noch Kompass frei, und die Verschlüsselung (`crypto.subtle`) fehlt ebenfalls. Kein Sonderfall der App — das ist Browser-Politik.

---

## Erste Ausfahrt

1. Seite öffnen, oben rechts im **Profil** (beim allerersten Mal: *Einstellungen*) deinen Namen setzen. Ein Gruppenschlüssel wird automatisch erzeugt und hinter dem `#` an die Adresse gehängt.
2. **Neue Ausfahrt** tippen, Standort erlauben. Du bist am Treffpunkt.
3. **Link senden**, oder jemandem neben dir den **QR-Code** zeigen.
4. Wenn alle bereit sind: Jeder tippt **Los** (iOS fragt zusätzlich nach Bewegungssensoren).

**Einladung:** Wer deinen Link öffnet, sieht „{Dein Name} wartet auf dich“, trägt seinen Namen ein und ist mit einem Tipp am Treffpunkt. Dein Name steht dafür als `&n=…` im Link, hinter dem `#`, also ohne dass ein Server ihn sieht. Links ohne `n` funktionieren weiter.

**Am Treffpunkt** sendet jedes Handy alle 4 Sekunden „ich bin da“ mit seinem Standort (`p`, `pa`, `po` in `js/lobby.js`), verschlüsselt wie alles andere. Näher als 150 m heißt *bereit*, sonst steht die Entfernung da. Wer die Seite schließt, verschwindet sofort; ohne Lebenszeichen nach einer Minute.

**Tipp fürs iPhone:** Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm". Dann startet sie ohne Adressleiste, fast wie eine echte App — und der Link mit dem Gruppenschlüssel ist gleich mit gespeichert.

---

## Zwei Entscheidungen, die du kennen solltest

### Der Kompass nimmt bewusst *nicht* den Magnetsensor

Naheliegend wäre der Magnetometer. Auf dem Rad ist er die schlechtere Wahl: Die meisten Lenkerhalterungen sind **magnetisch**, und Lenker, Vorbau und Bremszüge sind Stahl. Der Kompass zeigt dann verlässlich falsch, teils um 90° und mehr.

`coords.heading` aus dem GNSS-Chip hat das Problem nicht — es kommt aus der Doppler-Verschiebung und ist rein kinematisch. Dafür existiert es nur bei Bewegung.

Also: **oberhalb von 2,5 m/s der GPS-Kurs, darunter der Magnetometer als Rückfall.** Im Stand darf die Richtungsmarke auf der Karte also ruhig spinnen — sobald du rollst, übernimmt das GPS.

### Es gibt keinen Server, der die Wahrheit kennt

Jedes Handy rechnet selbst. Die absoluten Streckenpositionen unterscheiden sich deshalb von Gerät zu Gerät — jede Achse beginnt dort, wo *dieses* Handy die erste Position gesehen hat. Die **Differenzen** sind auf allen Geräten gleich, und nur die zählen: Reihenfolge, Lücken, Bergzeiten.

Der Preis: Nach einem Funkloch können zwei Handys kurz leicht verschiedene Stände zeigen. Der Gewinn: kein Backend, keine Registrierung, kein Datenabfluss. (Ausnahme: die optionale **Liga**, siehe unten – die Live-Gruppe bleibt davon unberührt.)

---

## Wie „wer ist vorne" berechnet wird

Das ist der eigentliche Kern, und es ist nicht offensichtlich: **Aus paarweisen Abständen lässt sich keine Reihenfolge ableiten.** Zwei Fahrer 50 m voneinander entfernt — wer führt? Die Distanz sagt es nicht.

Also baut die App eine gemeinsame **Streckenachse**: eine Polylinie, die sich selbst organisiert. Wer am weitesten vorne liegt, verlängert sie; alle anderen werden darauf projiziert und bekommen eine Position als Bogenlänge. Damit fallen ab:

| | |
|---|---|
| Reihenfolge | nach Bogenlänge sortieren |
| Lücke | Differenz der Bogenlängen |
| Überholvorgang | Vorzeichenwechsel einer Differenz |
| Bergsprint | Steigungsintervall der Achse, Zeit je Fahrer darin |

### Drei Fallen, die dabei eingebaut wurden

**Nur *ein* Fahrer darf die Achse verlängern.** Bauen abwechselnd verschiedene Fahrer daran, unterscheiden sich ihre Positionen seitlich um mehrere Meter bei nur 20 m Längsfortschritt. Die Linie zickzackt, die Segmentrichtungen werden falsch, und irgendwann **faltet sie sich auf sich selbst zurück** — ab da laufen die Bogenlängen rückwärts und die Reihenfolge ist für alle kaputt. Genau das ist beim Bauen passiert, bevor der „Routensetzer" eingeführt wurde.

**Der Seitwärts-Schutz gilt nur *innerhalb* der Achse.** Jenseits des Endes wird entlang der letzten Richtung extrapoliert; in einer Kurve wächst der scheinbare Querabstand dann zwangsläufig. Würde die Schutzschwelle dort greifen, entstünde eine Todesspirale: Der Führende käme nicht mehr in die Achse, liefe dadurch weiter voraus, wodurch der Abstand weiter wächst.

**Überholen wird entprellt.** ±4 m GPS-Rauschen erzeugen sonst im Sekundentakt Fantasie-Manöver zwischen zwei Fahrern, die nebeneinander rollen. Ein Wechsel zählt erst ab 8 m Unterschied und muss 3 Sekunden halten.

### Kreisverkehr, enge Kehre, Kreuzungen und Rückwege

Die Streckenachse baut sich beim Fahren aus dem Weg des Führenden auf (der „Routensetzer“). Früher riss sie an vier Stellen ab und fand nie wieder Anschluss:

| Situation | Was schiefging | Jetzt |
|---|---|---|
| **enge Kehre, Kreisverkehr** | Der Knickschutz (Richtung kippt > 100°) hielt den echten Knick für einen GPS-Ausreißer und lehnte jeden Punkt ab. | Bei kurzem Schritt (≤ 30 m) zählt ein scharfer Knick nicht als Ausreißer; bei größerem Schritt darf er zweimal ablehnen, dann gilt er als echte Kurve. In Kurven werden die Punkte dichter (ab 8 m, wenn die Richtung um 40° kippt). |
| **Acht, zweite Runde, Kreuzung** | Wer eine ältere Stelle der Achse kreuzt, galt als „nicht vorn“ und verlängerte sie nicht mehr. | Der Fahrer, der die Achse bisher gebaut hat, setzt sie mit seiner eigenen Spur fort – ohne Rückfrage bei der Projektion. Nur ein *neuer* Setzer nach einem Wechsel muss vorn und nahe an der Achse liegen. |
| **Hin und zurück, Abzweig** | Wie oben: auf dem Rückweg liegt man auf alten Achsenstücken. | Derselbe Weg: Die Achse wächst mit dem Rückweg mit. |
| **Funkloch, Tunnel** | Ein Sprung über 250 m wurde abgelehnt – für immer. | Hält er über fünf Meldungen an, setzt die Achse dort neu an. Die Verbindung zum alten Ende wird nicht gezeichnet (kein Strich über das Nichts) und nicht zur Positionsbestimmung benutzt. |

**Kreuzungen und Überlagerungen bei der Positionsbestimmung.** Für alle anderen Fahrer wird die Position auf der Achse per Projektion bestimmt („s“ = Meter seit dem Start). Wo sich die Strecke kreuzt oder überlagert, liegen zwei Achsenstücke gleich nah; das „nächste“ wäre Zufall, und der Fahrer sprang um eine Runde vor oder zurück (in der Messung schwankte der Abstand zwischen Führendem und einem Fahrer 30 m dahinter zwischen −651 und +745 m). Jetzt zählen alle Stücke, die nicht deutlich weiter weg sind als das nächste, und unter ihnen gilt das, das zur bisherigen Position passt („Kontinuität“). Nahe am Achsenende zählt der Querabstand zur verlängerten Linie, denn der Fahrer liegt dort meist ein Stück davor.

**Wie das geprüft wurde:** mit synthetischen Spuren (GPS-Rauschen 3 m, 1 Hz) – Kreisverkehr (r = 16 und 20 m, 1,25 und 2 Runden), Kehre (r = 7 und 10 m), Hin-und-zurück mit Abzweig, Funkloch, Acht, Rundkurs mit zwei Runden – jeweils mit einem zweiten Fahrer 30 m dahinter, über mehrere Zufallsmuster. Vorher endete die Achse in fünf der acht Fälle Hunderte Meter vor dem Fahrer; jetzt sind es in allen acht weniger als 35 m, und der Abstand zum Nachfahrer bleibt zwischen −6 und 44 m (Soll: 30 m ± Rauschen). Die bisherige Prüfung mit bekannter Wahrheit (`test/sim.js`: Serpentine, zwei Berge, vier Fahrer) besteht weiterhin.

**Was noch nicht abgedeckt ist:** Zwei *verschiedene* Straßen, die sich auf weniger als etwa 25 m annähern und dabei parallel laufen, kann die Achse nur über die Kontinuität auseinanderhalten. Ein Fahrer, der die Achse auf einer Parallelstraße „mitten im Feld“ verlässt und erst viel später zurückkehrt, wird erst nach fünf Meldungen als abgehängt behandelt. Echte GPX-Dateien aus Tunneln und Hochhausschluchten habe ich nicht getestet.

### Was gemessen wurde

Gegen eine simulierte Ausfahrt mit bekannter Wahrheit — vier Fahrer, ±4 m Positionsrauschen, ±6 m Höhenrauschen, echte Alpenkehre mit 30 m Radius, zwei Anstiege:

| | Ergebnis |
|---|---|
| Reihenfolge korrekt | **100 %** (370 eindeutige Stichproben) |
| Achsenlänge | 3806 m von 3914 m wahr |
| Größter Querabstand | 2,8 m |
| Anstieg 1 Höhengewinn | +62,0 m (wahr: +60) |
| Anstieg 2 Höhengewinn | +47,9 m (wahr: +48) |
| Bergrangliste | Bergziege gewinnt beide, wie vorgegeben |
| Überholvorgänge | 4 erkannt bei 3 wahren Kreuzungen |
| Abriss des Schwächsten | erkannt |

Nachvollziehbar mit `node test/sim.js`. `python3 test/layout_check.py` tippt sich durch die echte Seite im Browser, mit drei Handys, die sich am Treffpunkt finden.

---

## Vertraulichkeit

Im Standardbetrieb läuft der Austausch über einen **öffentlichen** MQTT-Broker. Deshalb verlässt keine Position das Handy im Klartext: Alles ist AES-GCM-verschlüsselt.

Der Schlüssel steht im **URL-Fragment**, hinter dem `#`. Fragmente werden von Browsern grundsätzlich **nicht an Server gesendet** — weder an den Broker, noch an deinen Webspace, noch in irgendein Log dazwischen. Der Broker sieht ausschließlich Zufallsbytes.

Raum-ID und Schlüssel werden per HKDF getrennt aus demselben Geheimnis abgeleitet, damit die öffentlich sichtbare Raum-ID nichts über den Schlüssel verrät.

**Die Kehrseite:** Wer den Link weitergibt, gibt den Schlüssel weiter. Für eine neue, saubere Gruppe: **Neue Gruppe öffnen**.

---

## Optional: eigener Relay

Der öffentliche Broker kostet nichts und braucht kein Konto, garantiert aber auch nichts. Fällt einer aus, rotiert die App automatisch zum nächsten (EMQX → HiveMQ → Mosquitto). Wenn du es verlässlicher willst:

```bash
cd worker
npm install -g wrangler
wrangler login
wrangler deploy
```

Danach die `wss://…`-Adresse in der App unter **Ich → Verbindung → Erweitert** eintragen. Der Worker ist absichtlich dumm — er verteilt Bytes und speichert nichts. Lesen kann er ohnehin nichts: Die Nutzlast ist schon auf dem Handy verschlüsselt. Selbst als Betreiber siehst du in den Logs nur Zufallsbytes.

---

## Grenzen — ehrlich

**Akku.** Dauer-GPS plus aktives Display: grob 4–6 Stunden. Für lange Touren eine Powerbank ans Oberrohr.

**Bildschirmsperre.** Die App fordert einen Wake Lock an, den unterstützen aber nicht alle Browser. Sperrt der Bildschirm, drosseln viele Browser das GPS oder stoppen es. Es ist eine Web-App — das ist die Grenze gegenüber einer nativen App, und sie lässt sich nicht wegprogrammieren.

**Höhenmeter.** GPS-Höhe rauscht um mehrere Meter. Deshalb werden nur Anstiege ab etwa **200 m Länge und 12 Höhenmetern** erkannt. Eine kurze steile Rampe fällt durch. Ein Barometer könnte das, aber der Browser gibt darauf keinen Zugriff.

**Serpentinen.** Hin- und Rückweg müssen weiter auseinanderliegen als das GPS-Rauschen. Eine normale Alpenkehre (~60 m zwischen den Schenkeln) ist unproblematisch; eine extrem enge Spitzkehre kann kurz verwirren.

**Erste 150 m.** Solange die Achse zu kurz ist, schweigen Reihenfolge und Ereigniserkennung bewusst — sonst gäbe es reine Startartefakte.

**Funklöcher.** Positionen werden nicht nachgesendet. Ein verlorenes Paket ist verloren; nach spätestens 15 Sekunden erscheint „KEIN SIGNAL" am Fahrer, nach 3 Minuten fällt er aus der Liste.

---

## Wenn du weiterbasteln willst

Die Module sind bewusst getrennt und ohne Browser testbar:

| Datei | Inhalt |
|---|---|
| `js/geo.js` | Haversine, Peilung, Projektion auf Segmente |
| `js/route.js` | die Streckenachse — das Herzstück |
| `js/analytics.js` | Reihenfolge, Überholen, Antritte, Berge, Abriss |
| `js/crypto.js` | HKDF-Ableitung, AES-GCM |
| `js/net.js` | MQTT bzw. eigener Relay |
| `js/sensors.js` | GPS, Kursquelle, Wake Lock |
| `js/ui.js` / `js/app.js` | Darstellung und Verdrahtung |

Naheliegende Erweiterungen: ein QR-Code zum Link (praktisch am Treffpunkt), Sprachausgabe bei Abriss („Dirk ist 200 m zurück"), Zwischensprints auf frei gesetzten Marken, oder die Achse aus einer importierten GPX-Route vorbelegen statt sie erst zu lernen — dann stünden Reihenfolge und Berge ab Meter eins.

---

## Karte und QR-Code: was dahintersteckt

**Straßenkarte (optional).** Standardmäßig hat die Karte keinen Hintergrund – nur Achse und Fahrer. Der Knopf **Straßenkarte** legt eine offene Karte (OpenStreetMap) darunter. Sie ist aus, bis man sie einschaltet, weil ein Kachelserver dabei die **IP-Adresse und den ungefähren Ausschnitt** sieht. Name, Gruppe und Gruppenschlüssel erfährt er nicht: Die Anfrage enthält nur Zoom und Kachelnummer, und der Schlüssel steht im Fragment (`#…`) der Adresse, das nie an einen Server geht. Beim ersten Einschalten fragt die App deshalb nach; die Wahl bleibt gespeichert. Ohne Netz bleibt der Hintergrund leer, alles andere funktioniert weiter.

Die Kacheln werden passend zu Ausschnitt und Drehung auf den Bildschirm gelegt (im Modus „Kurs“ dreht sich die Straßenkarte mit), im dunklen Theme abgedunkelt, und es werden höchstens 30 Kacheln je Bild geladen. Die Quellenangabe „© OpenStreetMap-Mitwirkende“ steht unten rechts – sie ist Pflicht.

**Eigener Kartenanbieter.** Die öffentlichen OSM-Kacheln sind für gelegentliche Nutzung gedacht ([Nutzungsrichtlinie](https://operations.osmfoundation.org/policies/tiles/)). Wird die App von vielen genutzt, gehört ein eigener oder kommerzieller Anbieter her. Die Adresse lässt sich ohne Codeänderung ersetzen: in der Browser-Konsole `localStorage.setItem('tileurl','https://…/{z}/{x}/{y}.png')` (und die Quellenangabe des Anbieters beachten).

**Bedienung wie bei jeder Karte.** Mit einem Finger (oder der Maus) verschieben, mit zwei Fingern zoomen – der Punkt zwischen den Fingern bleibt dabei stehen –, Doppeltippen zoomt hinein, das Mausrad zoomt um den Zeiger, und nach einem schnellen Wisch läuft die Karte kurz aus. Der Knopf **⌖** oben links erscheint, sobald man die Ansicht verändert hat, und stellt sie zurück (ebenso ein Tipp auf „Alle“ oder „Ich“). Verschiebung und Zoom liegen über dem automatischen Ausschnitt: Die Karte folgt der Gruppe weiter, nur eben mit deinem Versatz. Der Zoom ist auf 250 m bis 3 cm je Pixel begrenzt.

**Ruckelfreie Bewegung.** Positionen kommen nur etwa einmal pro Sekunde, die der anderen Fahrer alle zwei; gezeichnet wird mit 30 Bildern pro Sekunde. Die Karte rechnet deshalb zwischen den Meldungen weiter: Aus den letzten beiden Positionen wird ein Tempo geschätzt, der Punkt gleitet damit bis zur nächsten Meldung (höchstens 2,6 s, danach steht er), und trifft sie ein, nähert er sich der echten Position in etwa einer Viertelsekunde an, statt zu springen. Dasselbe gilt für Fahrtrichtung und die Drehung im Modus „Kurs“. In einer Messung mit der Simulation sank der größte Sprung eines Punktes von 4,0 auf 0,5 px (Karte) bzw. von 1,9 auf 0,5 px (Kompass).

Das ist reine Darstellung. Rang, Lücken und Überholvorgänge rechnen weiter mit den gemeldeten Positionen. Der Preis: Die Anzeige hängt einen Sekundenbruchteil hinter der Wirklichkeit, und wer plötzlich stark bremst, rollt auf dem Bildschirm noch bis zu 2,6 s weiter, bis die nächste Meldung ihn einholt. Zum Vergleich lässt sich die Glättung in der Browser-Konsole mit `Smooth.enabled = false` abschalten. Die Zeichenschleifen laufen nur, solange Karte bzw. Kompass sichtbar sind und die Seite im Vordergrund ist.

**Die Achse ist ein Spline.** Durch die Stützpunkte (alle 20 m) läuft eine Catmull-Rom-Kurve, ohne dass ein Punkt verschoben wird. Das Achsenende liegt meist ein Stück hinter dem Führenden; die gestrichelte Verbindung schließt diese Lücke.

**Beschriftungen weichen aus.** Fahren mehrere dicht beisammen, probiert jeder Name nacheinander unten, oben, rechts, links – du zuerst, dann nach Rang. Findet sich kein Platz, bleibt die Rangzahl im Punkt.

**QR-Code:** Er kodiert denselben Link wie „Link teilen“ (inklusive Relay und Gruppenschlüssel), immer schwarz auf weiß mit Ruhezone, Fehlerkorrektur M. Erzeugt wird er lokal (Bibliothek *qrcode-generator*, MIT, in `js/qrcode.js`); es wird nichts nachgeladen. Da der Code den Schlüssel enthält, gilt dasselbe wie für den Link: nur zeigen, wenn jemand wirklich mitfahren soll.

Die Prüfbilder dazu liegen in `test/debug/` (`tiles-*.png` zeigen die Straßenkarte, `gest-*.png` die Gesten, `smooth-*.png` die Glättung).

---

## Demo-Fahrt

Beim ersten Start oder unter **Profil → Hilfe → Demo-Fahrt ansehen** (oder direkt mit `…/index.html?sim`) fährst du mit Anna, Ben, Carla und Dirk eine 6-km-Runde mit zwei Kehren und drei Anstiegen. Es braucht weder GPS noch Netz, es wird nichts gesendet und **nichts gespeichert**.

Die schmale Leiste gibt es nur in der Demo: **×1 / ×5 / ×20** (Zeitraffer, gerechnet wird immer mit 1 Hz) und **Antritt** (15 Sekunden mit 150 %). Die Positionen laufen durch denselben Weg wie echte Meldungen, samt GPS-Rauschen von rund 4 m. Dirk baut nach etwa vier Minuten ein. **Beenden** führt auf die Seite der Fahrt, wie bei einer echten.

Simulationen aus älteren Versionen liegen noch im Speicher, erscheinen aber nirgends mehr. Löschen: **Profil → Erweitert → Daten**.

---

## Schatten: gegen eine frühere Fahrt oder einen Plan fahren

Der Schatten (im Code: *Ghost*) fährt eine gespeicherte Fahrt noch einmal ab, mit der damaligen Zeit. Er steht als hohler Punkt in der Gruppe und auf der Karte. Er wird nicht gesendet und zählt nicht als Führung.

**Speichern.** Jede beendete Ausfahrt wird automatisch abgelegt (ab 40 Punkten, also rund einer Minute). Alle 60 Sekunden entsteht außerdem ein Entwurf: Ist der Akku leer oder der Browser abgestürzt, wird die Fahrt beim nächsten Öffnen wiederhergestellt.

**Losfahren.** Am Treffpunkt **Strecke** antippen, eine Fahrt wählen und **Gegen dich selbst fahren** einschalten; darunter lässt sich das Tempo ändern (z. B. 102 %). Der Schatten wartet am Startpunkt und fährt los, sobald du näher als 40 m bist.

**Quellen für einen Schatten**

| Quelle | So geht’s |
|---|---|
| eigene Fahrt | automatisch gespeichert |
| GPX **mit** Zeitstempeln | *GPX-Datei laden* – z. B. Export aus Strava, Garmin, Wahoo |
| GPX-Route **ohne** Zeit | dieselbe Schaltfläche, danach fragt die App nach einem Zieltempo (km/h) |
| Trainingsplan | JSON-Datei mit Abschnitten, s. u. |

**Trainingsplan.** Eine JSON-Datei mit Abschnitten aus Dauer (`min`) und Tempo (`kmh`), siehe `beispiele/intervall-4x4.json`:

```json
{ "name": "4x4 Intervalle",
  "segments": [ { "min": 10, "kmh": 24 }, { "min": 4, "kmh": 34 } ] }
```

Der Ghost fährt die Abschnitte nacheinander auf einer Strecke ab. Die Strecke kommt aus einem Feld `"gpx"` mit dem GPX-Text in der Plandatei, sonst aus der zuletzt gespeicherten Ausfahrt (die App fragt vorher nach). Endet die Strecke oder der Plan, kommt der Ghost ins Ziel. Aus einer Trainingsplattform brauchst du dafür Dauer und Zieltempo je Intervall – Leistungswerte (Watt) rechnet die App nicht in Tempo um, das hängt von Strecke und Fahrer ab.

**Grenzen, die man kennen sollte**
- Ein Ghost ist eine Ortsspur: Er fährt **dort**, wo die Aufzeichnung war. Zum Mitfahren musst du dieselbe Strecke fahren; sonst ist er einfach weit weg.
- Gespeichert wird im Browser dieses Geräts (localStorage, etwa 5 MB, das reicht für rund 15 Drei-Stunden-Fahrten). Löscht der Browser die Seitendaten, sind die Ausfahrten weg – ein **Konto** (siehe unten) oder **GPX** sichert sie.
- Der Ghost fährt seine aufgezeichnete Zeit, samt Pausen. Wer damals eine Viertelstunde am Café stand, dem steht der Ghost auch eine Viertelstunde.

Die Prüfbilder und -skripte liegen in `test/debug/`.

---

## Höhenprofil, Route, Replay, Segmente, Rekorde, Bilanz

### Höhenprofil
Zu sehen im Replay: waagerecht die Strecke, senkrecht die Höhe, Anstiege kräftig nachgezogen, jeder Fahrer als Punkt (du rot). Unterwegs steht der nächste Anstieg unter der großen Zahl. Ohne Strecke kennt die App nur, was der Führende schon gefahren ist; mit Strecke auch das Stück voraus.

### Strecke
Am Treffpunkt unter **Strecke** wählen, oder auf der Seite einer Fahrt **Nochmal fahren**. Sie liegt als Linie auf der Karte, mit Start (Kreis) und Ziel (Quadrat). Es gibt bewusst keine Warnung bei Abweichung. Die Wahl bleibt gespeichert.

### Gruppen-Replay
**Replay ansehen** (auf der Seite einer Fahrt) spielt die Gruppenfahrt noch einmal ab: Karte, Profil, Rangliste mit Lücken und das jeweils letzte Ereignis. Die Fahrt läuft durch dieselbe Auswertung wie live – Rang, Überholen, Antritte und Abrisse sind also nicht nachgestellt, sondern zum jeweiligen Zeitpunkt berechnet. Tempo ×1/×10/×60/×300, Schieberegler zum Vor- und Zurückspulen (rückwärts wird von vorn neu gerechnet, das dauert bei langen Fahrten einen Moment; „berechne …“ zeigt es an).

Aufgezeichnet wird jeder Fahrer, dessen Meldungen ankommen, alle 2 s, kompakt (rund 12 Byte je Punkt, fünf Fahrer über drei Stunden ≈ 170 KB). Fährt man allein, gibt es nur die eigene Spur. Wer erst mitten in der Fahrt dazukam, erscheint ab dann. Ein Absturz während der Fahrt rettet die eigene Spur (Entwurf), nicht die der anderen.

### Segmente und Rekorde (Fahrten → Segmente / Rekorde)
**Segmente.** Nach jeder Fahrt werden die Anstiege automatisch als Segment gespeichert; fährst du sie wieder, wird die Zeit verglichen (Bestzeit, letzte Zeit, Verlauf, Tempo, Hm/h). Eigene Segmente legst du mit **Segment aus einer Fahrt anlegen** an: Fahrt wählen, Anfang und Ende mit den Reglern setzen, Namen vergeben – die App sucht es dann in allen gespeicherten Fahrten. Auch aus alten GPX-Dateien (Strava, Garmin), die du importierst.

*Wiedererkennen:* Die Fahrt muss in der Nähe (35 m) des Anfangs beginnen und des Endes ankommen, dazwischen dem Verlauf folgen (mittlere Abweichung ≤ 32 m) und die Länge muss ungefähr stimmen. Die Zeit wird aus dem Punkt kürzester Annäherung interpoliert; das ist auf etwa ±1–2 s genau. Die erkannten Grenzen eines Anstiegs schwanken von Fahrt zu Fahrt um einige Dutzend Meter – deshalb gilt Überlappung, nicht der Anfangspunkt, als „dasselbe Segment“.

**Rekorde ohne Ort:** schnellste 1 / 5 / 10 / 20 / 40 km, beste 5 und 20 Minuten, Spitzentempo (5 s), meiste Höhenmeter, längste Fahrt.

**Live auf dem Ausfahrt-Bildschirm:** Kommst du an ein bekanntes Segment, erscheint ein Banner mit deiner Zeit und dem Vorsprung oder Rückstand auf die Bestzeit (verglichen an zehn Zwischenzeiten). Am Ende steht das Ergebnis, bei einer Bestzeit gibt es Vibration (Android). Der Live-Wert ist vorläufig (±1–3 s); maßgeblich ist die Auswertung nach der Fahrt.

**Warum die Spur vorher geglättet wird:** Ein GPS-Fix springt um ±4 m; bei 1 Hz addieren diese Zacken rund 20–25 % Weg dazu (eine 6-km-Runde „ist“ dann 7,4 km lang). Ohne Glättung wären Distanz-Rekorde und Segmentlängen zu groß und das Wiederfinden scheiterte an der Längenprüfung. Rohdaten und GPX-Export bleiben unverändert.

### Seite der Fahrt
Beim Auswerten läuft die Fahrt einmal durch dieselbe Rechnung wie live; dabei werden 60 Stichproben genommen, wer wie weit hinter dem Führenden war. Daraus entsteht das Diagramm (gestaucht, damit zehn Meter im Feld auch dann sichtbar bleiben, wenn jemand einen Kilometer zurückliegt) und der Satz darüber. Er behauptet nur, was die Reihenfolge der Stichproben hergibt. **Teilen** erzeugt ein PNG mit deiner Linie ohne Straßenkarte – es verrät die Form der Strecke, aber keinen Ort.

### Grenzen
- Segmente, Rekorde und Bilanz gelten für **dieses Gerät** (localStorage, ~5 MB). Löscht der Browser die Seitendaten, sind sie weg. Mit einem Konto werden Rekorde und erkannte Anstiege aus den gesicherten Fahrten neu berechnet; selbst angelegte Segmente und ihre Namen nicht.
- Sehr kurze Anstiege (unter 300 m oder 20 Hm) werden nicht automatisch angelegt – die GPS-Höhe gibt das nicht her. Eigene Segmente gehen beliebig kurz (ab 150 m).
- Simulierte Höhen und GPS-Rauschen sind eine Näherung; die Genauigkeit der Segmentzeiten auf echten Straßen ist nicht gemessen.

---

## Kurznachrichten per Knopf (ohne Tippen)

**Halt** steht immer auf dem Bildschirm. **Nachricht** öffnet sechs große Felder: **Panne, Vorsicht, Warten, Langsamer, Kaffee?** und **SOS Hilfe!**

**Beim Empfänger** füllen Halt, Panne, Vorsicht und Hilfe den ganzen Bildschirm, mit Name und Entfernung („Dirk, 310 m hinter dir“) und den Knöpfen **Ich warte** und **Auf der Karte zeigen**; nach 25 Sekunden verschwinden sie von selbst. Alles andere ist ein Hinweis über den Knöpfen, der das Tempo nicht verdeckt. Dazu Vibration (nur Android).

**Schutz vor Fehlbedienung**
- Nach dem Senden 2,5 Sekunden Pause, damit ein Wackeln am Lenker keine Serie auslöst.
- **Hilfe!** braucht zwei Tipps. Danach erinnert die App daran, dass nur die Gruppe Bescheid weiß, und bietet **112 anrufen** an.
- Ohne Netz sagt die App **„Nicht gesendet“**, statt still zu scheitern.

**Was über die Leitung geht:** nur ein kurzer Code („flat“), dein Name und die Zeit. Sender und Empfänger ordnen den Code selbst zu; unbekannte Codes werden verworfen. Alles läuft durch denselben verschlüsselten Kanal wie die Positionen.

**Zuverlässigkeit:** Der Kanal sendet einmal und bekommt keine Bestätigung. Deshalb geht jede Nachricht nach 1,5 Sekunden noch einmal raus; eine Nachrichten-ID sorgt dafür, dass sie nur einmal zählt. Nachrichten, die älter als 90 Sekunden sind, werden ignoriert.

---

## Aussehen

Farben wählt niemand: Du bist rot, alle anderen schwarz (nachts weiß), der Name steht daneben. Trikotfarben und Emoji gibt es nicht mehr; Meldungen älterer Versionen mit `c` und `j` werden weiter verstanden, die Angaben aber nicht gezeigt.

Die Farben stehen als Variablen oben in `css/app.css` (`--me` ist das Rot). `.live.climb` färbt den Bildschirm im Anstieg um. Die Schrift (Host Grotesk, SIL Open Font License, `fonts/OFL.txt`) liegt im Ordner `fonts/`. Die Seite lädt nichts von Google Fonts.

---

## Konto: Fahrten sichern (optional)

Mitfahren geht immer ohne Konto. Ohne Konto liegen die Fahrten nur im Browser dieses Handys; die Seite einer Fahrt
sagt das und bietet **Fahrt sichern** an. Anmelden: E-Mail eingeben, Code aus der Mail eintippen. Kein Passwort.

- **Fahrten sichern** ist ein Schalter und aus, bis du ihn einschaltest. Wer auf „Fahrt sichern“ tippt, schaltet ihn damit ein.
  Wer in einer Liga mitfährt, lädt seine Fahrten ohnehin hoch; dann ist er an, solange man ihn nicht ausschaltet.
- **Neues Handy:** anmelden, und die Fahrten sind wieder da, samt Rekorden. Die neuesten liegen auf dem Handy, ältere stehen
  mit „im Konto“ in der Liste und werden beim Antippen geholt. Im Browser ist nur Platz für ein paar Stunden Fahrt.
- **Gruppenfahrten:** Gesichert wird nur deine eigene Linie, nie die der anderen. Auf einem neuen Handy zeigt eine Gruppenfahrt
  deshalb nur dich.
- **Löschen** löscht überall: auf diesem Handy und im Konto (ohne Netz später). Auf anderen Geräten bleibt die Kopie.
- **Ohne Netz** wartet eine Fahrt und wird später gesichert. Was der Server ablehnt (unter 2 Minuten, über 72 km/h im Schnitt,
  GPS-Sprünge), steht auf der Kontoseite mit Grund.
- **Konto löschen** entfernt alles vom Server. Die Fahrten auf dem Handy bleiben.

Code: `js/backup.js` (zurückholen, löschen), `js/liga-sync.js` (hochladen; ein Upload dient Sicherung und Liga), Kontoseite in
`js/liga-ui.js`. Prüfung: `python3 liga/test/backup_check.py`.

---

## Liga: Wettbewerbe im Freundeskreis (optional)

Wer mag, meldet sich unter **Liga** an und misst sich mit Freunden: Wer fährt im Monat die meisten Kilometer,
die meisten Höhenmeter, das höchste Tempo, führt am längsten? Die Live-Gruppe braucht das nicht und läuft
weiter ohne Konto.

**Anmeldung:** dasselbe Konto wie oben. E-Mail eingeben, Code aus der Mail eintippen, fertig. Ein neues Handy oder gelöschte Browserdaten
sind kein Problem: gleiche Adresse, neuer Code, dasselbe Konto. Die Adresse selbst wird auf dem Server nicht
gespeichert, nur ein Prüfwert.

**Ligen:** Du legst eine an (Name, Zeitraum, Kategorien) und verschickst den Einladungslink oder QR-Code.
Zeiträume: Woche, Monat, 3 Monate, Jahr, alle N Tage oder einmalig von–bis. Am Ende jedes Zeitraums wird
der Stand festgehalten (**Ruhmeshalle**, Titel-Zähler). Fahrten dürfen bis zu 48 Stunden nach Ende noch
nachgeliefert werden. Du kannst in mehreren Ligen gleichzeitig sein; der Ersteller ist Admin.

**Fahrten:** Nach jeder Fahrt werden Kennzahlen und die Strecke hochgeladen (automatisch, wenn du das
möchtest; ohne Netz später). Auch importierte GPX-Dateien zählen. Simulation, Ghost und Pläne nie. Der Server
lehnt Unmögliches ab (GPS-Sprünge, über 72 km/h im Schnitt, doppelte Fahrten) und sagt warum.

**Kategorien (alle einzeln wählbar):**
Kilometer, Fahrzeit, Höhenmeter, Anzahl Fahrten, Fahrtage, Serie (Tage in Folge), längste Fahrt, längste
Fahrzeit, Höhenmeter an einem Tag · Topspeed, schnellster Schnitt ab 20 km, Bestzeit 10/20/40 km, beste Stunde ·
Steigrate, Kletterkönig (Punkte aus Liga-Segmenten) · Wasserträger (Führungszeit), Angriffe, Ausreißer,
gemeinsam gefahrene Kilometer, Kaffeepausen · Entdecken (neue Kartenkacheln von ca. 0,8 km).
Dazu eine **Gesamtwertung** nach Platzpunkten, **Team-Ziele** („zusammen 3000 km") und **persönliche Ziele**.

**Liga-Stand auf dem Ausfahrt-Bildschirm:** Unter dem Tempo (und auf dem Bereit-Bildschirm unter dem Startknopf) steht eine Zeile, z. B. „▲ Anna +12,4 km · Du 314 km · ▼ Ben −8,1 km".
Tippen wechselt die Kategorie. Kilometer und Fahrzeit laufen während der Fahrt live mit; die anderen zeigen
den Stand vom letzten Abruf.

**Datenschutz:** Deine Strecken sieht **nur du**. Die anderen sehen Zahlen und Fahrtnamen. Willst du eine
Fahrt zeigen, teilst du sie ausdrücklich („Fahrten → Fahrt öffnen → In der Liga teilen"); dann fehlen die ersten und letzten
300 m, damit dein Zuhause nicht auftaucht, und die anderen können gegen ihre Zeit fahren. Gruppenaufzeichnungen
(mit Positionen anderer) werden nie hochgeladen. Alles ist jederzeit löschbar (Fahrt, Liga verlassen, Konto).
Die Daten liegen bei Cloudflare, nicht Ende-zu-Ende verschlüsselt.

**Einrichten (für dich als Betreiber):** [liga/DEPLOY.md](liga/DEPLOY.md). Ohne diese Schritte zeigt die App
„Konto und Liga gibt es auf diesem Server nicht". Hintergrund und Entscheidungen: [liga/PLAN.md](liga/PLAN.md).

---

## Sprache: Deutsch / English

Unter **Profil → Sprache** schaltest du zwischen Deutsch und Englisch um. Die Wahl wird auf dem
Gerät gemerkt; der Startzustand ist Deutsch. Mit `?lang=en` (oder `?lang=de`) im Link geht es auch direkt.
Der Gruppenlink zum Teilen enthält die Sprache absichtlich nicht – jeder wählt selbst.

Übersetzt ist alles, was die App anzeigt: alle Ansichten, Meldungen, Bilanz (auch das Bild), Replay, Liga, Fehlermeldungen
des Liga-Servers und die Anmelde-Mail (sie wird in der Sprache der App verschickt). Zahlen und Datumsangaben folgen der
Sprache (12,4 km / 12.4 km). Gespeicherte Ausfahrten behalten den Namen, den sie beim Speichern bekommen haben.

**Für Entwickler:** Der deutsche Text ist der Schlüssel. Im Code steht `T('Nicht verbunden')`, mit Platzhaltern
`T('noch {n} Tage', { n: 3 })`; die englischen Texte stehen in `js/i18n-en.js`. Fehlt ein Eintrag, bleibt der deutsche Text
stehen – nichts geht kaputt. Der statische Text von `index.html` wird automatisch erfasst und braucht keine Markierung.
`python3 test/i18n_check.py` (mit laufendem `wrangler dev`) findet fehlende und überzählige Einträge, klickt im englischen
Modus durch alle Ansichten und meldet Texte ohne Übersetzung oder mit deutschen Wörtern.

