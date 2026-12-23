# All-in-One

Fitness-Tracking-App für Kraft, Rad, Wandern, Schwimmen, Körperwerte und
selbstgesetzte Ziele.
Vanilla JavaScript, keine Frameworks, kein Build-Schritt. Läuft als PWA.

Live: https://gogadon.github.io/all-in-one-app/

---

## Schnellstart

**Entwickeln:** Dateien bearbeiten, zu GitHub hochladen. Kein Build, kein Bundler.
GitHub Pages deployt automatisch (kann ein paar Minuten dauern).

**Testen:**
```
npm test
```
Führt alle Node-Tests aus. Sie laufen ohne Browser und **ohne jede
Abhängigkeit** — die gesamte Logik ist so gebaut, dass sie ohne DOM prüfbar
ist.

**Prüfen (optional):**
```
npm install     # einmalig, holt ESLint
npm run lint
```

Beides läuft außerdem automatisch bei jedem Push und jedem Pull Request
(`.github/workflows/pruefen.yml`) — die Tests in zwei Zeitzonen, damit
Datumsfehler auffallen und nicht vom Rechner abhängen, auf dem sie liefen.
Findet Fehler, die kein Test sehen kann (siehe „Tests"). Rein optional:
`npm test` braucht es nicht, die App braucht es nicht, und auf GitHub Pages
landet kein Byte davon — `node_modules/` steht in `.gitignore`.

**Lokal ansehen:** Einen beliebigen statischen Server im Projektordner starten,
z.B. `python3 -m http.server`. Direkt `index.html` öffnen geht *nicht*
(ES-Module brauchen HTTP).

---

## Grundidee der Architektur

**„Dicker Kern, dünne Module."**

Der Kern (`js/core/`) kennt kein einziges Sportmodul. Er stellt ein Datenmodell
bereit, das für *jede* Aktivität funktioniert. Die Module (`js/modules/`) sind
dünne Schichten darüber, die nur ihre Besonderheiten beisteuern.

### Das Datenmodell

```
Session  →  Segment  →  Eintrag  →  Messwerte
```

- **Session** = ein Trainingstag (oder eine Radtour)
- **Segment** = eine Übung/Aktivität innerhalb der Session
- **Eintrag** = ein Satz (Kraft) oder der eine Datensatz der Tour (Rad)
- **Messwerte** = die Zahlen: Gewicht, Wiederholungen, Distanz, Puls …

Eine Kraftübung mit 4 Sätzen = ein Segment mit 4 Einträgen.
Eine Radtour = ein Segment mit einem Eintrag.
Derselbe Code-Pfad für beides.

### Abhängigkeitsrichtung

Wichtige Regel: **Abhängigkeiten zeigen immer nach unten.**

```
app.js              ← die Hülle; wird von niemandem importiert
   ↓
module-registry.js  ← kennt alle Module, beschreibt sie EINMAL
   ↓
modules/ + views/   ← kennen den Kern, nie app.js
   ↓
core/ + ui/         ← kennen keine Module
```

Ein Modul, das `app.js` importiert, erzeugt einen Zirkelbezug und macht die
Tests unmöglich (sie laden Module einzeln, ohne DOM).

### Die Registry: ein Modul, eine Stelle

`js/module-registry.js` beschreibt jedes Modul genau einmal — Name, Icon,
Tabs, planbar?, Zählwort (`nomen`), Statuszeile fürs Dashboard, die Kennzahl
der Wochenzeile (`wochenKennzahl`), die Fabrik. Alles Weitere fällt daraus
ab: die Kacheln entstehen per `map`, die Navigation fragt `tabs`, das Routing
fragt dieselbe Tabelle, und `DASHBOARD_MODULE` — wer überhaupt eine
Wochenzeile bekommt — ist schlicht „alle mit einer Wochen-Kennzahl".

Vorher lagen diese Angaben in acht parallelen Listen in `app.js`. Ein Modul
einzuhängen hieß, an rund zehn Stellen daran zu denken — und genau dieses
Vergessen war die Ursache eines Anzeigefehlers: Die Liste mit den
Session-Namen kannte Schwimmen nicht, also hieß jede Schwimmeinheit
„Wanderung".

**Ein neues Modul kommt in die Registry, sonst nirgendwo hin.** Was das Modul
über sich selbst weiß (Messwerte, Texte, Logik), bleibt in seiner eigenen
Config — die Registry beschreibt nur, wie es in der Navigation auftaucht.

### Ansichten bekommen ihren Zustand übergeben

Alles unter `js/views/` sind Funktionen mit Argumenten, keine Funktionen mit
Umgebung:

```js
tagSheetHtml(state, iso, { offen, krankBis, pauseForm })
```

Das ist der Unterschied zwischen prüfbar und nicht prüfbar. Solange diese
Ansichten in `app.js` steckten, ließen sie sich in Node gar nicht laden
(`app.js` fasst beim Start das DOM an) — und genau dort konnte ein
Anzeigefehler monatelang unbemerkt wohnen. Neue Ansichten deshalb bitte
genauso: Zustand rein, String raus.

---

## Was liegt wo

| Datei | Zweck |
|---|---|
| `js/app.js` | Die Hülle: Tabs, Dashboard, Import/Export, Event-Verdrahtung |
| `js/core/model.js` | Datenmodell + **alle Datums-Helfer** |
| `js/core/metrics.js` | Messwert-Registry (welche Zahlen es gibt, wie sie formatiert werden) |
| `js/core/statistik.js` | Zeitraum-Aggregation (Woche/Monat/Jahr) für die Statistik-Ansicht |
| `js/core/plan.js` | Trainingszyklus, Einheiten, Positionsberechnung |
| `js/core/streak.js` | Tägliche Streak: was ein Tag zählt, vergangene Tage abschließen |
| `js/core/library.js` | Übungs-Bibliothek |
| `js/core/storage.js` | Speichern, Laden, Backup, Migration |
| `js/core/koerper.js` | Körperwerte-Register + Verlauf (Gewicht, KFA …) |
| `js/core/scheiben.js` | Hantelscheiben pro Seite: Ziel − Stange, halbiert, von der schwersten Scheibe abwärts |
| `js/module-registry.js` | **Alle Module, einmal beschrieben.** Erste Anlaufstelle für ein neues Modul |
| `js/route.js` | Adresse ⇄ Ansicht (Hash-Routing, reine Logik) |
| `js/rueckblick.js` | Jahresrückblick („Wrapped"): Saison, Auto-Öffnen, alle Kennzahlen eines Jahres |
| `js/views/kalender-ansicht.js` | Wochen-Streifen, Monatsraster, Tages-Sheet |
| `js/views/daten-ansicht.js` | Unterseite „Daten & Backup" |
| `js/views/session-zeilen.js` | Die Zeile, die Kraft-Verlauf **und** Tages-Sheet teilen |
| `js/views/rueckblick-ansicht.js` | Die Story-Karten des Jahresrückblicks und die Daten fürs Teilen-Bild |
| `js/ui/tastatur.js` | Bildschirmtastatur: „Weiter" ins nächste Feld, verdeckte Felder nachführen |
| `js/modules/kraft.js` | Kraft-Fabrik: Oberflächen-Zustand, Ansichten zusammensetzen, Aktionen |
| `js/modules/kraft/logik.js` | Die Rechenregeln: Progression, PRs, Verlauf, Prefill |
| `js/modules/kraft/eingabe-html.js` | DER eine Renderer für Eingabefelder |
| `js/modules/kraft/heute-ansicht.js` | Kraft: Heute-Tab |
| `js/modules/kraft/plan-ansicht.js` | Kraft: Plan-Tab + Bottom-Sheets |
| `js/modules/kraft/fortschritt-ansicht.js` | Kraft: Fortschritt (Charts) |
| `js/modules/rad.js` | Radmodul (freie Touren, kein Plan) |
| `js/modules/wandern.js` | Wandermodul (freie Touren; Schritte, Höhenmeter, Std:Min) |
| `js/modules/schwimmen.js` | Schwimmmodul (freie Einheiten; Bahnen als Primär-Einheit) |
| `js/modules/koerper.js` | Körper-Tab (Werte eintragen, Verlauf) |
| `js/modules/challenge.js` | Ziele — liest die anderen Module aus, erzeugt kaum eigene Daten |
| `js/ui/` | Wiederverwendbare Bausteine: Dialoge, Bottom-Sheet, Charts, Teilen-Karte |
| `sw.js` | Service Worker — nur für Installierbarkeit, **cacht bewusst nichts** |

---

## Fallstricke (bitte lesen, bevor du etwas änderst)

### 1. `STORAGE_KEY` niemals ändern

In `js/core/storage.js`:
```js
export const STORAGE_KEY = 'gogadon_allinone_v1';
```
Unter diesem Schlüssel liegen die Trainingsdaten im localStorage des Geräts.
Eine Umbenennung macht alle gespeicherten Trainings unauffindbar. Der Name ist
historisch — die App heißt inzwischen anders, der Schlüssel bleibt.

### 1b. Zwei Fenster, ein Speicher

Die App lädt beim Start **alles** in den Speicher und schreibt beim Sichern
**alles** zurück. Ist dieselbe App noch in einem zweiten Fenster offen — ein
vergessener Tab reicht —, gewann früher schlicht, wer zuletzt speicherte, und
zwar vollständig. Kein Zusammenführen, keine Meldung: ein ganzer Trainingstag
konnte still verschwinden.

Zwei Netze dagegen, beide in `core/storage.js` bzw. `app.js`:

1. **Das `storage`-Ereignis.** Schreibt ein anderes Fenster, holt dieses hier
   sich den neuen Stand sofort — meist, bevor überhaupt jemand hinschaut. Das
   Ereignis kommt nur in den *anderen* Fenstern an, nie im schreibenden.
   Während ein Dialog oder Sheet offen ist, wird bewusst **nicht** neu
   gezeichnet; das würde unter den Fingern wegspringen.
2. **Der Konflikt beim Speichern.** `save()` merkt sich den Rohtext, den es
   zuletzt gelesen oder geschrieben hat. Steht beim nächsten Speichern etwas
   anderes im Speicher, wird nicht geschrieben, sondern ein Fehler mit
   `.konflikt === true` geworfen. Die Oberfläche fragt dann nach —
   `save(state, { erzwingen: true })` ist die Antwort „meiner gilt".

Verglichen wird der **Rohtext**, kein Zähler: ein zweiter Speicher-Schlüssel
wäre nicht im selben Zug geschrieben worden wie die Daten, der Rohtext ist es
zwangsläufig.

Zwei Fälle sind ausdrücklich **kein** Konflikt: derselbe Inhalt (da ist nichts
zu verlieren) und ein leerer Speicher (Browserdaten gelöscht — dann gibt es
kein anderes Fenster, von dem man erzählen könnte).

Wer hier etwas ändert: `zuletztGesehen` muss nach **jedem** erfolgreichen
Schreiben aktualisiert werden. Fehlt das, blockiert sich die App ab dem
zweiten Speichern selbst.

### 2. Datumsrechnung: immer über die Helfer in `model.js`

Nie `new Date()` + `toISOString()` kombinieren. Das rechnet die lokale Zeit
nach UTC zurück und kippt an Tagesgrenzen um einen Tag. (Genau dieser Bug steckte
mal in der Wochenstatistik: Montags um 00:30 zeigte sie die falsche Woche.)

Stattdessen: `heuteIso()` liefert den lokalen Kalendertag als String, alle
weiteren Helfer (`wochenStart`, `monatsStart`, `tageZwischen` …) rechnen darauf
rein in UTC weiter.

### 3. Die Zyklus-Position wird berechnet, nicht gespeichert

Der Kraft-Zyklus hat einen **Anker** (`plan.anker = { iso, index }`). Beim
Öffnen läuft die App vom Anker bis heute durch und berechnet, wo du stehst:

- **Ruhetag** (Einheit mit `typ: 'rest'` oder nur Cardio) → rückt automatisch weiter
- **Krafttag erledigt** → rückt weiter (aber erst am *nächsten* Kalendertag)
- **Krafttag offen** → bleibt stehen, wartet auf dich
- **Übersprungen** → rückt sofort weiter, beliebig oft pro Tag

Deshalb zeigen Heute-Tab und Plan-Tab am selben Tag immer denselben Zyklustag.
Und ein importiertes Backup kann nie „veralten".

Wer `plan.position` direkt setzt, wird beim nächsten Rendern überschrieben.
Für „Heute korrigieren" gibt es `setzeAnker()`.

**Ruhetage** lassen sich im Plan ausdrücklich markieren (`einheit.typ = 'rest'`,
Schalter im Einheiten-Editor). Ohne Markierung wird geraten: eine Einheit, in
der ausschließlich Cardio steckt, gilt als „Active Rest". Die ausdrückliche
Marke gewinnt immer — deshalb prüft `istRuhetag()` sie zuerst.

### 3a. Eine Kraft-Einheit pro Kalendertag

`kannKraftSessionStarten(state, datum)` ist die Regel, nicht der ausgeblendete
Knopf. Zwei volle Einheiten an einem Tag sind nichts, was der Körper leistet,
und der Zyklus rechnet ohnehin in Kalendertagen. Wer abends etwas nachträgt,
ergänzt die bestehende Einheit — sie bleibt den ganzen Tag bearbeitbar.

Übersprungene Tage blockieren nicht: „übersprungen" ist ja das Gegenteil einer
Einheit. Die Prüfung liegt bewusst im Kern, damit eine spätere UI-Änderung sie
nicht versehentlich aushebelt.

### 3b. Ausfall-Tage (krank) sind kein Training

`state.ausfallTage` ist eine eigene Top-Level-Liste (`{ id, datum, typ, notiz,
erstelltAm }`), nach demselben Muster wie `state.termine`: nie aus Sessions
abgeleitet, erzeugt nie eine Session und fließt **nie** in Statistik oder
Wochenzahlen ein. `typ` ist von Anfang an dabei, damit `'urlaub'` oder
`'verletzung'` später ohne Schema-Änderung dazukommen können.

Ein Ausfall-Tag verdrängt nichts: Wer trotz Erkältung radeln war, sieht im
Kalender beides. Am Kraft-Zyklus ändert er bewusst nichts — ein offener
Krafttag wartet ohnehin, bis er erledigt oder übersprungen ist.

### 3b-1. Pausen und die tägliche Streak

`state.pausen` hält Zeiträume (`{ id, von, bis, typ, notiz, erstelltAm }`, beide
Grenzen inklusive, `typ` = `urlaub` · `studio` · `pause`). Eigene Liste statt
`ausfallTage`, weil man einen Urlaub als Ganzes verschiebt oder löscht. Pausen
dürfen sich nicht überschneiden; Krankheitstage dürfen darin liegen.

`js/core/streak.js` bewertet jeden Kalendertag, die erste passende Regel gilt:

| Tag | Wirkung |
|---|---|
| mindestens eine wertbare Einheit, egal welches Modul | +1 |
| Pause oder krank | eingefroren |
| Restday laut Kraft-Zyklus | +1, startet aber keine neue Streak |
| alles andere, auch „übersprungen" | zurück auf 0 |

**Verloren heißt verloren.** Vergangene Tage werden genau einmal bewertet und
in `state.streak` (`{ tage, bis, laengste }`) abgeschlossen. Nachgetragene
Pausen, Krankmeldungen und Touren ändern die Streak nicht mehr, gelöschte aber
auch nicht. `schliesseTageAb()` muss deshalb laufen, BEVOR sich am Zustand etwas
ändert: `app.js` ruft es beim Start, nach jedem Import und vor jeder Aktion auf.

Fehlt `state.streak` (ältere Backups), wird einmalig aus dem Verlauf gerechnet.
Vor `plan.anker` ist die damalige Zyklus-Position nicht überliefert; dort gelten
nach einer Einheit so viele Tage als Restdays, wie im heutigen Zyklus auf sie
folgen. Das ist eine Näherung.

### 3c. Die Adresse spiegelt die Ansicht (Hash-Routing)

`#/dashboard` · `#/kraft/heute` · `#/rad/verlauf` · `#/daten` · `#/kalender`.
Ein Reload landet dadurch wieder dort, wo man war, und eine Ansicht lässt sich
als Lesezeichen ablegen.

**Hash statt echter Pfade, mit Absicht:** Die App liegt als statische Dateien
auf GitHub Pages. `/kraft/heute` würde beim Neuladen einen 404 erzeugen, weil
dort keine Datei liegt — ein Hash kommt nie beim Server an.

Gesetzt wird per `replaceState`: Der Zurück-Knopf verlässt die App wie bisher,
statt sich erst durch jeden Tab-Wechsel zurückzuarbeiten. Wer Tab-Wechsel in
der History haben will, tauscht das in `app.js` gegen `pushState`.

Unbekannte Routen fallen sauber zurück (fremdes Modul → Dashboard, unpassender
Tab → „heute"), damit ein altes Lesezeichen nie in einer leeren Ansicht endet.

### 3d. Körperwerte sind kein Training

`state.koerper` ist eine eigene Top-Level-Liste (`{ id, datum, werte, notiz,
erstelltAm }`) — wie `termine` und `ausfallTage`: erzeugt nie eine Session und
fließt **nie** in Statistik oder Wochenzahlen ein. Eine Messung ist ein
*Zustand* des Körpers, keine Aktivität.

Bewusst **nicht** in `metrics.js`: Dort meint `gewicht` das GEHOBENE Gewicht.
Ein zweites `gewicht` mit anderer Bedeutung im selben Register wäre genau die
Doppeldeutigkeit, die dieses Projekt vermeidet. Körperwerte haben deshalb ihr
eigenes kleines Register in `core/koerper.js` — neue Waage mit neuem Wert =
ein Eintrag dort, sonst nichts.

**Eine Messung pro Tag:** Ein zweiter Eintrag am selben Tag ergänzt den
vorhandenen (upsert), statt eine zweite Zeile zu erzeugen — so bleibt der
Verlauf eine Kurve statt einer Punktewolke.

**Zeitraum der Karten** (7 Tage / 30 Tage / 1 Jahr / Gesamt / Eigene): rollende
Fenster ab heute, keine Kalendermonate. Die Grenze zählt **mit** — bei
„7 Tage" gehört die Messung von vor genau 7 Tagen dazu, sonst hätte, wer sich
wöchentlich wiegt, jede Woche nur einen einsamen Punkt. Der Zeitraum schneidet
nur Kurve und Trend zu; die große Zahl ist immer der aktuelle Wert, und Eingabe
und Verlaufsliste bleiben unberührt. Bei „Gesamt" (Voreinstellung) vergleicht
der Trend wie eh und je mit der Messung davor, in allen anderen den ersten mit
dem letzten Wert im Zeitraum. Die Auswahl steht in
`einstellungen.koerperZeitraum`; `koerperZeitraum()` liest sie immer in
sauberer Form, auch wenn im Speicher Unsinn steht.

Das Feld „Tage zurück" trägt `data-einzeln`: Es gehört zu keinem Formular,
also springt „Weiter" auf der Tastatur weder hinein noch heraus (siehe
`ui/tastatur.js`). Ohne das landete man nach der Tageszahl im Datumsfeld der
nächsten Messung.

### 4. Service Worker cacht nichts — mit Absicht

Er existiert, damit Chrome die App als installierbar erkennt, und er sorgt
dafür, dass Deploys sofort ankommen.

Wichtig zu verstehen: „kein Cache" hieß früher nur, dass der Service Worker
selbst keinen anlegt. Der **normale HTTP-Cache des Browsers** greift trotzdem —
GitHub Pages liefert statische Dateien mit Gültigkeitsdauer aus. In einer
installierten PWA gibt es kein „Hard Reload", deshalb konnte ein Deploy
minutenlang unsichtbar bleiben, obwohl im Code „Updates sind sofort da" stand.

Deshalb holt der `fetch`-Handler eigene Dateien mit `cache: 'reload'` (geht am
HTTP-Cache vorbei und frischt ihn auf); ohne Netz fällt er auf `force-cache`
zurück, damit die Seite nicht einfach kaputt ist. Registriert wird mit
`updateViaCache: 'none'`, sonst käme ausgerechnet `sw.js` selbst aus dem Cache.

Falls je echtes Offline-Caching dazukommt: **unbedingt** einen sichtbaren
„Update verfügbar"-Flow mitbauen. Sonst hält der alte Service Worker die alten
Dateien fest, und neue Versionen erscheinen erst nach Tagen.

### 5. Eingabefelder nicht bei jedem Tastendruck neu rendern

Wird ein Feld während der Eingabe neu erzeugt, verliert es den Fokus und der
„Weiter"-Knopf der Handy-Tastatur springt ins Leere. Deshalb speichert
`k.wert` nur und rendert *nicht* neu.

### 5a. Die Satz-Zeile bleibt einzeilig — die Felder geben nach

`kg × L / R` mit +/−-Knopf braucht auf einem 360-px-Handy rund 60 px mehr,
als da sind. Statt umzubrechen, werden die Eingabefelder schmaler, nur so
weit wie nötig und nie unter ihre Mindestbreite (kg fasst „102,5", L/R zwei
Ziffern). Die Schrift bleibt gleich groß. Drei Dinge halten das zusammen:

- `.satz` hat **kein** `flex-wrap`. Mit wrap bricht Flexbox um, *bevor* es
  schrumpft.
- Breite und Mindestbreite sitzen an der `.feld-box`, das `<input>` füllt sie
  mit `width:100%`. Hat das Feld selbst eine feste Breite, meldet es diese als
  Minimum, und es schrumpft nichts.
- Ein Rekord ist kein eigenes Abzeichen in der Zeile, sondern markiert das
  Feld, das ihn trägt (Rand + 🎉 auf der Ecke). Das kostet keine Breite. Der
  Aufkleber hängt in der Box, damit er beim Schrumpfen mitwandert.

Nur unter 330 px (z. B. das Außendisplay eines Klapphandys) darf die Zeile
noch umbrechen.

**Das gilt nur für Kraftsätze.** Cardio in der Kraft-Einheit (Laufband,
Ergometer …) hat bis zu fünf Felder mit dreistelligen Werten — das passt in
keine Zeile. Dort wird nicht geschrumpft, sondern bei normaler Feldbreite in
eine zweite Zeile umgebrochen (`.satz.cardio`). Die Schrumpf-Regeln tragen
deshalb `:not(.cardio)`. Ohne diese Ausnahme wurden „109" und „183"
abgeschnitten; ein Test in `render-smoke.test.js` prüft den Geltungsbereich.

### 5c. Die Notiz zum Tag erscheint überall, wo der Tag erscheint

`session.notiz` ist die Notiz unten im Heute-Tab (z. B. „Trizeps-Prio"). Sie
steht:

- im **Kraft-Verlauf** (Liste der Einheiten) vollständig unter den Übungen
  (`sessionNotizHtml` in `views/session-zeilen.js`),
- unter jeder **alten Zahlenzeile**, im Fortschritt und bei „Verlauf ⌄" im
  Training, auf eine Zeile gekürzt. `segmenteVor` und `fortschrittsSerie`
  reichen dafür `notiz` mit durch,
- als **„Letztes Mal (…)"** vor dem Start und oben in der laufenden Einheit:
  die Notiz der letzten früheren Session *derselben* Einheit
  (`letzteNotizDerEinheit`). Hatte das letzte Mal keine Notiz, erscheint
  nichts. Es wird bewusst keine ältere hervorgeholt, die nicht mehr stimmt.

Bis Oktober 2026 stand sie nur im Heute-Tab des Tages selbst und versteckt im
Kalender-Tagesblatt.

### 5e. Der Jahresrückblick rechnet nicht selbst

`js/rueckblick.js` stammt im Ablauf aus dem „Gym Wrapped“ der alten
Trainings-App (Story-Karten, Dezember/Januar). Die Rechenwege von damals sind
aber **nicht** übernommen. Jede Zahl kommt aus derselben Funktion wie
anderswo in der App:

- aktive Tage, Kraft-Volumen, Touren-km und -Bahnen: `zeitraumUebersicht(state, 'jahr')`
  (dieselbe Funktion wie die Wochenstatistik auf dem Dashboard),
- Rekorde: `eintragPR`, höchstens einer pro Übung und Tag, wie 🏆 auf der Teilen-Karte.
  Steht eine Übung zweimal in einer Einheit („+ Übung hinzufügen“), zählt sie
  trotzdem einmal: Beide gehen über `uebungenDerSession` (kraft/logik.js), das
  die Segmente je Übung zusammenfasst,
- „trainiert“: `identVon`. Wer auf die Alternative ausgewichen ist, hat die
  Alternative trainiert.

**Bewusste Ausnahme – Krafteinheiten:** Das Dashboard zählt jede Einheit im
Kraft-Modul. Der Rückblick zählt nur Einheiten mit mindestens einer Übung der
Kategorie `kraft`. Einheiten nur mit Laufband, Fahrrad & Co. (`sonstiges`)
sind **Active Rest**, eigene Zahl `activeRest`. Sie zählen als aktiver Tag,
aber nicht als Krafteinheit. Auch Lieblingsübung und Quiz zählen nur
Kraftübungen, sonst wäre das Aufwärm-Laufband jedes Jahr die Lieblingsübung.

Ein Test vergleicht den Rückblick ausdrücklich mit Dashboard und Teilen-Karte.
Wer hier eigene Zählweisen einbaut, bekommt einen Rückblick, der etwas anderes
behauptet als der Rest der App.

Der **größte Zuwachs** vergleicht das erste Top-Gewicht des Jahres mit dem
*besten*, nicht mit dem letzten. Sonst frisst eine Krankheitspause im Herbst
den Fortschritt vom Frühjahr auf.

**Saison und Auto-Öffnen:** Im Dezember gilt das laufende Jahr, im Januar das
vergangene. Beim ersten Start in der Saison öffnet sich der Rückblick einmal
von selbst. Als „gesehen“ gilt er schon beim Öffnen, nicht erst nach der
letzten Karte (`einstellungen.rueckblickGesehen`). Danach öffnet ihn die
Kachel auf dem Start-Bildschirm. Unter „Daten & Backup“ steht jedes Jahr mit
Daten (`rueckblickJahre`), auch lange nach der Saison.

**Quiz bei Gleichstand:** Sind mehrere Übungen gleich oft trainiert, ist jede
davon richtig (`lieblingsUebungen`, ohne Obergrenze). Das Quiz bietet drei an,
Karte und Teilen-Bild kürzen mit „und 2 weitere“ bzw. „+2“. Ausgewertet wird
über die **ID**, nicht den Namen: Die Bibliothek erzwingt keine eindeutigen Namen.

**Trainings-Typ:** Wer im Jahr keine einzige Krafteinheit hat, ist nicht „Der
Eisenbieger“, sondern „Der Ausdauernde“.

**Teilen-Bild:** Werte werden nach gemessener Breite eingepasst (`passeText`
in share.js): erst die Schrift verkleinern, dann mit … kürzen. Zeichen zählen
reicht nicht, „WWW“ ist breiter als „iii“. Was hinter einem Namen steht
(„+2“, „+12,5 kg“), kommt als `zusatz` und wird nie weggekürzt.

**Ebenen:** Die Karte liegt über den Tippflächen (links zurück, rechts
weiter), lässt Taps aber durch (`pointer-events:none`). Nur ihre Knöpfe
fangen sie ab. Liegt die Karte darunter, lassen sich Quiz und Teilen nicht
antippen. Ein `z-index` am Knopf hilft dann nicht, weil er nur innerhalb der
Karte gilt. Passt eine Karte nicht auf den Bildschirm, scrollt das Overlay;
Balken, ✕, Tippflächen und Hinweis bleiben `position:fixed` stehen.

**Einblenden nur beim Öffnen:** Das Overlay wird bei jeder Karte neu gebaut.
Die Einblende-Animation hängt deshalb an der Klasse `ein`, die nur
`oeffneRueckblick` setzt. Hing sie am Overlay selbst, lief sie bei jedem
Tippen von 0 los, und für eine Viertelsekunde schien das Dashboard durch.

### 5d. Teilen-Karte: Rekorde und Steigerungen sind zwei Bereiche

🏆 **Rekorde** vergleichen mit der *ganzen* Historie (`eintragPR`), ↑
**Steigerungen** nur mit dem *letzten Mal* derselben Übung. Nach einer Pause
ist deshalb jede Rückkehr Richtung altes Gewicht eine Steigerung, aber kein
Rekord. Auf der Karte stehen beide getrennt (`highlightBereiche` in
`ui/share.js`): Rekorde betont in der Akzentfarbe, darunter „Steigerungen zum
letzten Mal“ ruhiger. Leere Bereiche fallen weg. Tour-Highlights (Rad,
Wandern, Schwimmen) sind immer Rekorde.

Der **Tagesrückblick** darunter zählt Rekorde nach Art getrennt
(`rueckblickZeilen` in `kraft/logik.js`): „1 neues Top-Gewicht · 1 Wdh-Rekord“.
Vorher hieß jeder Rekord „Top-Gewicht“, auch ein Wiederholungs-Rekord.

### 5b. Löschen prüft ALLE Referenzen, nicht nur Sessions

`referenzenVonAktivitaet(state, id)` beantwortet an einer Stelle, wo eine Übung
überall hängt: Sessions, Plan-Einheiten und Alternativ-Verweise.

Vorher fragte das Löschen nur die Sessions ab und meldete „noch nirgends
benutzt". Eine Übung, die in einer Plan-Einheit steckte, aber nie trainiert
wurde, ließ sich damit hart löschen — die Einheit zeigte danach auf eine ID,
die es nicht mehr gibt.

Sessions und Plan-Einheiten **blockieren** das Löschen (bei Plan-Einheiten
bewusst blockieren statt still herauslöschen, sonst ändert sich der Plan,
ohne dass es jemand merkt). Alternativ-Verweise blockieren **nicht** — die
räumt `entferneAktivitaet` selbst auf.

**„Alle Übungen" im Plan-Tab** ist die einzige Stelle, an der man *jede*
Übung erreicht — auch solche, die in keiner Einheit stecken (Alternativen,
spontan im Training angelegte) und archivierte. Vorher gab es für die kein
⚙️, und Archivieren war praktisch endgültig: `reaktiviere()` existierte im
Kern, aber kein Knopf rief es auf. Die Zahl „42×" zählt nach derselben Regel
wie Verlauf und Vorschläge (`identVon`, nur abgehakte Segmente mit Sätzen,
höchstens einmal pro Session): Wer auf die Alternative ausgewichen ist, hat
die Alternative trainiert. Rechnung in `uebungsUebersicht()`
(`modules/kraft/logik.js`).

### 6. Alternativen sind echte Bibliotheks-Übungen (ID-Verweise)

Eine Übung trägt `alternativen: [uebungsId, …]` — reine Verweise auf andere
echte Übungen in der Bibliothek. Eine Alternative ist also KEIN eingebettetes
Objekt mehr (das war Schema 1), sondern eine vollwertige Übung mit eigener
Historie, Progression und Einstellungen.

- Umschalten im Heute-Tab setzt `segment.altOf = <uebungsId>`.
- `identVon(segment)` gibt `altOf ?? aktivitaetId` zurück — dadurch nutzt die
  Alternative automatisch ihre eigene Historie.
- Verweise sind **einseitig**: A→B heißt nicht automatisch B→A.
- `entferneAlternative` löscht nur den Verweis; die echte Übung bleibt.
- `wirdVerwendet` zählt eine Übung als benutzt, wenn sie als Haupt-Aktivität
  **oder** als Alternative (`altOf`) in einer Session steckt. Beides schützt
  vor dem Löschen — sonst würde eine alte Session ins Leere zeigen.
- `entferneAktivitaet` räumt beim Löschen einer Übung deren ID aus allen
  Alternativ-Listen, damit keine toten Verweise zurückbleiben.
- Die Migration von Schema 1→2 (in `storage.js`) wandelt alte eingebettete
  Alternativen in echte Übungen um und führt gleichnamige zusammen.

### 6d. Der Import sagt, was er wegwirft

`pruefeBackup()` gibt neben dem Zustand einen Bericht zurück, und der
Import-Dialog zeigt ihn VOR dem Ersetzen. Auf einem Handy sieht niemand
eine Konsole — ein stiller `console.warn` ist dort dasselbe wie gar nichts.

Zwei Sorten, die nicht verwechselt werden dürfen:

- **unbrauchbar** (kein Datum, keine Übungsliste, Übung ohne Verweis) → die
  Session fliegt raus, mit Datum und Grund im Bericht.
- **reparierbar** (ein einzelner Messwert, der keine Zahl ist) → nur dieser
  Wert wird entfernt, die Einheit bleibt.

Der Unterschied ist Absicht: Eine ganze Trainingseinheit wegen einer krummen
Zahl wegzuwerfen wäre schlimmer als das Problem selbst.


### 6c. In Eingabefeldern steht nie ein Tausendertrenner

Ein Feld muss zurücklesen können, was es anzeigt. `formatZahl` setzt deutsche
Tausenderpunkte (12.000) — `parseZahl` liest einen Punkt sonst als
Dezimaltrenner. Aus 12.000 Schritten wurden beim Bearbeiten 12, aus
12.500 wurden 12,5.

Deshalb: **Werte in `<input>` immer über `formatZahlEingabe()`**, nie über
`formatZahl()`. Letzteres ist ausschließlich für Anzeigetexte.

`parseZahl` erkennt zusätzlich von Hand getippte Gruppierung: Ist ein Komma
da, ist es der Dezimaltrenner und Punkte sind Gruppierung (1.234,5). Ohne
Komma gilt ein Punkt mit genau drei folgenden Ziffern als Tausendertrenner
(12.000 wird 12000), alles andere als Dezimalpunkt (12.5 wird 12,5).

### 6b. Scheiben werden IMMER „pro Seite" angezeigt

Eine Übung kann ein Stangengewicht tragen (`einstellungen.stange`, im
⚙️ der Übung — auch pro Alternative, die Multipresse hat eine andere Stange
als die freie Langhantel). Steht eins drin, zeigt der Heute-Tab unter den
Sätzen eine graue Zeile pro *verschiedenem* Gewicht:

```
97,5 kg → 20 + 15 + 5 + 1,25 pro Seite
Stange 15 kg
```

Zwei Regeln, die nicht verhandelbar sind:

- **Immer pro Seite, und das steht auch dran.** „2×20" ohne diesen Zusatz
  ist genau die Zweideutigkeit, bei der eine Stange doppelt beladen wird.
- **Eingetragen wird das Gesamtgewicht**, Stange inklusive. Die Stange wird
  fürs Rechnen abgezogen, nie vom gespeicherten Wert.

Gesucht wird die Lösung mit den **wenigsten Scheiben**, und zwar vollständig
statt gierig von oben: Gierig stimmt nur, wenn jede Scheibe die nächstgrößere
teilt — bei einem eigenen Satz wie 4/3 kg fand es für 6 kg nichts, obwohl
3 + 3 passt. Über 1000 kg wird nicht mehr gerechnet, dann gibt es keine
Anzeige.

Der Scheibensatz (`einstellungen.scheiben`) ist **app-weit** — er beschreibt
das Studio, nicht die Übung. Leer heißt Standard (20/15/10/5/2,5/1,25).
Stückzahlen gibt es nicht; die Rechnung geht davon aus, dass genug da ist.

### 6a. Ein Vorschlag gehört zu der Historie, aus der er stammt

Beim Abhaken füllt `prefillEintrag` den ersten Satz mit den Werten der letzten
Session — und markiert ihn mit `quelle: 'prefill'`. Sobald der Nutzer etwas
tippt (oder Vorzeichen/Aufwärmsatz umschaltet), wird daraus `quelle:
'manuell'`.

Diese Markierung ist der ganze Trick beim Wechsel auf eine Alternative:

- Steht dort nur noch ein unberührter Vorschlag, wird er durch den Vorschlag
  der **neuen** Übung ersetzt — und bleibt **leer**, wenn es dazu keine
  Historie gibt. Sonst stünden dort Gewichte, die für diese Übung nie
  gehoben wurden, und die Alternative würde sich diese fremde Zahl beim
  nächsten Mal auch noch merken.
- Getippte Werte bleiben **immer** stehen, in beide Richtungen.

Wer `k.wert` & Co. anfasst: die `beruehrt()`-Zeile nicht wegoptimieren, sonst
ist der Marker wieder bedeutungslos.

---

## Ein neues Modul einhängen

1. **Modul schreiben.** Ist es eine Sportart, die man einfach loggt (wie Rad,
   Wandern, Schwimmen), reicht eine Config auf der Touren-Fabrik
   (`modules/touren/tour-modul.js`) — das sind rund 70 Zeilen. Exportieren:
   `MODUL`, `erstelleXModul`, `TITEL_EINZAHL`, `NOMEN` und die Statistik.
2. **In `js/module-registry.js` eintragen.** Genau ein Eintrag: Name, Icon,
   Tabs, planbar?, Statuszeile — und, wenn das Modul eigene Einheiten erzeugt,
   `nomen` plus `wochenKennzahl`. Die Reihenfolge dort ist die Reihenfolge der
   Kacheln auf dem Dashboard.
3. **Kategorie ergänzen** in `KATEGORIEN` (`core/model.js`) und eine
   Akzentfarbe in `css/style.css` (`--<modul>`), plus `.modul-kachel.<modul>`.
4. **Fertig.** Navigation, Routing, Kalender-Punkte und Dashboard-Kachel
   entstehen aus der Registry.

Was du **nicht** tun musst: irgendwo eine Liste von Modulnamen erweitern. Wenn
du beim Einbauen doch eine findest, gehört sie in die Registry. (Zwei gab es
noch: `DASHBOARD_MODULE` in `dashboard.js` und eine Wörter-Tabelle in
`app.js`. Beide sind weg — und die Wörter-Tabelle widersprach der Registry
sogar: Die Kachel sagte „2 Wanderungen", die Zeile darunter „2 Touren".)

---

## Tests

369 Tests, alle ohne Browser lauffähig, ohne eine einzige Abhängigkeit:

```
npm test
```

Sie kommen in vier Sorten, und die Unterscheidung ist wichtig, weil jede
Sorte eine andere Art von Fehler fängt:

| Sorte | Datei(en) | fängt |
|---|---|---|
| **Logik** | `kraft.test.js`, `statistik.test.js`, `kalender.test.js` … | Rechenfehler: Progression, PRs, Zyklus, Zeiträume, Datumsgrenzen |
| **Ansichten** | `ansichten.test.js` | Was im HTML steht: Namen, Einheiten, die drei Gesichter eines Tages |
| **Render-Smoke** | `render-smoke.test.js` | Ob jedes Modul überhaupt sinnvoll rendert — inkl. Sweep auf `undefined`/`NaN` |
| **Aktions-Smoke** | `aktionen-smoke.test.js` | Fehlende Namen: ruft **jede** Aktion **jedes** Moduls einmal auf |

### Warum es die letzten beiden Sorten gibt

Beide sind aus echten Fehlern entstanden, die vorher niemand gesehen hat:

1. Im Kraft-Verlauf stand die Hauptübung statt der benutzten Alternative.
   `loeseSegmentAuf` war sauber getestet und lieferte die richtige Antwort —
   die Oberfläche hat sie nur nicht benutzt. Die Lücke lag nicht in der
   Logik, sondern **zwischen** Logik und HTML.
2. Beim Aufteilen von `kraft.js` fielen fünf Namen aus dem Import-Block.
   Alle Tests blieben grün, weil die betroffenen Aktionen (Teilen,
   Umbenennen) von keinem Test aufgerufen wurden. Aufgefallen ist es beim
   Benutzen: „segmentZusammenfassungWerte is not defined".

**Merksatz daraus:** Ein Test sieht nur Code, den er auch ausführt. Grün
heißt „was ich angefasst habe, war in Ordnung" — nicht „alles ist heil".

### Regeln für neue Tests

- Neue Logik gehört in eine reine Funktion, die man ohne DOM testen kann.
  Ist etwas nur im Browser prüfbar, ist es meist zu eng mit der Darstellung
  verwoben.
- Neue Ansichten bekommen ihren Zustand als Argument (siehe oben) — dann
  reicht `tests/helpers/umgebung.js` als Browser-Attrappe.
- Ein neuer, grüner Test beweist erst mal nichts. Kaputtmachen, was er prüfen
  soll, und schauen, ob er umfällt. Sonst prüft er womöglich nichts.

### Was die Tests NICHT abdecken

- Alles hinter einer Rückfrage (`bestaetige`/`hinweis`) — im Test klickt
  niemand die Antwort. Sauber lösen ließe sich das, indem die Dialoge über
  `ctx` hereingereicht werden, so wie `sheet` es schon wird.
- CSS und Layout. Dafür braucht es einen echten Browser.
- Namen, die es nirgends gibt, in Code den kein Test aufruft. Dafür gibt es
  `npm run lint` (siehe unten).

### `npm run lint` — die andere Hälfte

```
npm install     # einmalig
npm run lint
```

ESLint liest den Code, ohne ihn auszuführen. Das ist der entscheidende
Unterschied: Ein Test sieht nur Code, den er ausführt — ein Linter sieht
allen Code, immer. Die Regel `no-undef` hätte alle fünf verlorenen Namen von
oben in zwei Sekunden gezeigt, auch die drei, die noch niemand benutzt hatte.

Dazu ein paar Nachbarn derselben Art: doppelte Schlüssel in einem Objekt
(einer gewinnt still), Code hinter `return`, Selbstzuweisungen. Alles Dinge,
bei denen der Code weiterläuft und trotzdem etwas anderes tut als gedacht.

Es ist die **einzige** Abhängigkeit des Projekts und bewusst optional:
`npm test` läuft ohne sie, die App sowieso, und `node_modules/` ist
ignoriert. Vor jedem größeren Umbau einmal laufen lassen — dafür ist es da.

Warnungen (unbenutzte Namen) dürfen stehen bleiben; **Fehler** nicht.

---

## Backup & Migration

**Export:** Zahnrad im Dashboard → Daten → Backup exportieren.
Erzeugt `all-in-one-backup-JJJJ-MM-TT-HHMMSS.json` — mit Uhrzeit in Ortszeit,
damit zwei Exporte am selben Tag nebeneinander liegen und die alphabetische
Sortierung zugleich die chronologische ist.

**Import:** Gleiche Stelle. Der Import prüft den `app`-Namen im JSON *nicht*,
deshalb laden auch ältere Backups (mit dem früheren Namen) weiterhin.

Der Ablauf ist bewusst in dieser Reihenfolge: **prüfen → fragen → Rettungspunkt
→ ersetzen**. Gefragt wird erst nach dem Prüfen, damit niemand einen Import
bestätigt, der ohnehin an einer kaputten Datei scheitert; der erzwungene
Rettungspunkt („vor Import") hält den Stand von *unmittelbar davor* fest — der
Tages-Snapshot ist ja der von heute früh.

Bei kaputten gespeicherten Daten legt die App eine Rettungskopie unter
`gogadon_allinone_v1_defekt` an und startet leer. Die Konsole sagt dann Bescheid.

**Automatische Wiederherstellungspunkte:** Beim Öffnen legt die App höchstens
einen Snapshot pro Kalendertag an (die letzten 3 bleiben), alle zusammen unter
`gogadon_allinone_v1_snapshots`. Weil der Snapshot beim *Start* entsteht, ist es
der Stand **vor** den Änderungen des Tages — genau das, was man bei einem
Versehen zurückhaben will. Zurückholen unter Daten → Wiederherstellungspunkte.

Wichtig: Snapshots liegen im selben localStorage wie die Daten. Sie retten vor
versehentlichem Löschen **in** der App, aber nicht vor Handy-Wechsel, App-Neu-
installation oder gelöschten Browserdaten. Dagegen hilft nur der Datei-Export —
deshalb erinnert das Dashboard nach 30 Tagen ohne Export daran
(`state.einstellungen.letzterExport` hält das Datum fest).

Der Hinweis steht **oben** auf dem Dashboard, nicht unten: einen Hinweis, den
man erst erscrollen muss, sieht niemand. Bewusst **kein** Modal — er käme bei
jedem Start wieder, bis exportiert ist, und würde sich zum Wegklick-Reflex
abnutzen. Als Ventil gibt es „Später" (`erinnerungPause`, 7 Tage Ruhe); ein
echter Export löscht die Pause wieder.

---

## Design

Dunkler Hintergrund, eine Akzentfarbe pro Modul:

| | |
|---|---|
| Kraft | `#CDFD34` (Lime) |
| Rad | `#37D7F4` (Cyan) |
| Challenge | `#FF6B9D` (Rosé) |
| Wandern | `#FCB44B` (Amber) |
| Schwimmen | `#A78BFA` (Violett) |

Schriften: Bricolage Grotesque (Überschriften, Zahlen), Sora (Fließtext, UI).

Das App-Icon ist ein Hexagon mit einem Punkt in der Mitte: die sechs Kanten
deuten die Module an, der Punkt ist der Nutzer.

---

## Offene Ideen

- Module: Joggen/Laufen
- Dialoge (`bestaetige`/`hinweis`) über `ctx` hereinreichen statt direkt zu
  importieren — dann sind auch die Aktionen dahinter testbar
- Dashboard als kompaktes Kachel-Raster, wenn mehr Module dazukommen
- Teilen vom Dashboard (Wochen-/Monatsstatistik)
- App-weiter Kalender: Personal Training, geplante Touren
- Challenge-Ausbau: Serien, Abzeichen („ohne Motor")
- GPX-Import fürs Rad (Strecke, Höhenmeter, Puls aus der Datei lesen)
