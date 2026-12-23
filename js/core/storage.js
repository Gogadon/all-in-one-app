// ============================================================
// storage.js — die EINZIGE Stelle, die persistiert.
// Der Rest der App ruft nur load() / save().
//
// Schnittstelle ist ASYNC, obwohl dahinter (noch) nur
// localStorage steckt → späterer Umzug auf Server/Accounts
// ist ein Austausch DIESER Datei, kein Umbau der App.
// ============================================================

// ACHTUNG: STORAGE_KEY NIEMALS ändern! Unter diesem Schlüssel liegen die
// Daten im localStorage des Geräts. Eine Umbenennung macht alle gespeicherten
// Trainings unauffindbar. Der historische Name bleibt, auch wenn die App
// inzwischen anders heißt.
import { heuteIso, tageZwischen, naechsterTag, istIsoDatum, PAUSEN_TYPEN } from './model.js';

export const STORAGE_KEY = 'gogadon_allinone_v1';
export const SCHEMA_VERSION = 2;
const APP_NAME = 'all-in-one';

// Automatische Tages-Snapshots (Sicherheitsnetz gegen versehentliches Löschen
// IN der App). Alle Snapshots liegen zusammen unter EINEM Schlüssel — so muss
// niemand localStorage-Schlüssel durchzählen.
export const SNAPSHOT_KEY = STORAGE_KEY + '_snapshots';
export const MAX_SNAPSHOTS = 3;

// Ab wann an ein Datei-Backup erinnert wird (Snapshots liegen auf DEMSELBEN
// Gerät — bei Handy-Wechsel oder Browser-Reset sind sie mit weg).
export const EXPORT_ERINNERUNG_TAGE = 30;
// „Später": so lange bleibt die Erinnerung still. Damit ein Hinweis, der
// sichtbar oben steht, nie zur Dauerberieselung wird.
export const ERINNERUNG_PAUSE_TAGE = 7;

// ------------------------------------------------------------
// Zustand
// ------------------------------------------------------------

/** Leerer Grundzustand — die eine Wahrheit über die State-Form. */
export function leererZustand() {
  return {
    schema: SCHEMA_VERSION,
    bibliothek: [],      // Aktivitäten (siehe model.js → neueAktivitaet)
    sessions: [],        // Log (Session → Segment → Eintrag)
    termine: [],         // geplante Termine (Werkzeug B) — eigene Liste, getrennt von sessions
    ausfallTage: [],     // Tage ohne Training mit Grund (krank …) — ebenfalls getrennt
    pausen: [],          // Zeiträume: Urlaub, Studio zu, Trainingspause (siehe model.js → neuePause)
    streak: null,        // Stand der täglichen Streak (siehe streak.js); null = noch nie gerechnet
    koerper: [],         // Körperwerte (Gewicht, KFA …) — Zustand des Körpers, kein Training
    plaene: {},          // pro Modul, z.B. plaene.kraft = { einheiten: [], position: 0 }  (Schritt 2)
    challenges: [],      // Auswertungsschicht (Etappe 4)
    einstellungen: {},   // App-weite Einstellungen
  };
}

// ------------------------------------------------------------
// Laden / Speichern
// ------------------------------------------------------------

/**
 * Was dieses Fenster zuletzt GESEHEN hat — der Rohtext, den load() gelesen
 * oder save() geschrieben hat.
 *
 * Dahinter steckt das Zwei-Fenster-Problem: Die App lädt beim Start alles in
 * den Speicher und schreibt beim Sichern alles zurück. Prüft dabei niemand,
 * ob sich im localStorage inzwischen etwas geändert hat, gewinnt schlicht
 * das Fenster, das zuletzt speichert — und zwar vollständig. Kein
 * Zusammenführen, keine Meldung: ein ganzer Trainingstag kann so still
 * verschwinden, weil irgendwo noch ein alter Tab von gestern offen war.
 *
 * Der Vergleich läuft über den Rohtext statt über einen Zähler: Ein zweiter
 * Speicher-Schlüssel wäre nicht im selben Zug geschrieben worden wie die
 * Daten, der Rohtext ist es zwangsläufig.
 *
 * `undefined` heißt „dieses Fenster hat noch nie gelesen". Dann gibt es auch
 * nichts, womit ein Konflikt entstehen könnte — save() prüft nicht.
 */
let zuletztGesehen;

/** Fehler von save(), wenn ein anderes Fenster dazwischengeschrieben hat. */
function konfliktFehler() {
  const err = new Error('In einem anderen Fenster wurde inzwischen gespeichert.');
  err.konflikt = true;      // daran erkennt die Oberfläche den Fall
  return err;
}

/**
 * Steht im Speicher etwas anderes, als dieses Fenster zuletzt gesehen hat?
 * Für das `storage`-Ereignis: damit ein Fenster den fremden Stand nachladen
 * kann, statt bis zum Zusammenstoß beim Speichern zu warten.
 */
export function fremderStand() {
  if (zuletztGesehen === undefined) return false;
  try {
    return localStorage.getItem(STORAGE_KEY) !== zuletztGesehen;
  } catch {
    return false;
  }
}

/** Nur für Tests: so tun, als hätte dieses Fenster noch nie gelesen. */
export function vergissGesehenes() {
  zuletztGesehen = undefined;
}

/**
 * Zustand laden. Nichts gespeichert oder kaputt → leerer Zustand.
 * Bei kaputten Daten wird VOR dem Überschreiben eine Rettungskopie
 * unter `${STORAGE_KEY}_defekt` abgelegt.
 */
export async function load() {
  let roh = null;
  try {
    roh = localStorage.getItem(STORAGE_KEY);
  } catch {
    return leererZustand(); // z.B. Storage blockiert
  }
  zuletztGesehen = roh;     // auch `null` ist ein gesehener Stand: „da war nichts"
  if (roh == null) return leererZustand();

  try {
    const state = JSON.parse(roh);
    pruefeGrundform(state);
    return migriere(state);
  } catch (err) {
    console.error('Gespeicherter Zustand unlesbar — starte leer.', err);
    // Rettungskopie der kaputten Rohdaten sichern. Scheitert das (Speicher voll,
    // blockiert), muss man es wissen — sonst sind die Daten wirklich weg.
    try {
      localStorage.setItem(STORAGE_KEY + '_defekt', roh);
      console.warn('Rettungskopie der defekten Daten liegt unter', STORAGE_KEY + '_defekt');
    } catch (kopieErr) {
      console.warn('Rettungskopie konnte NICHT angelegt werden:', kopieErr.message);
    }
    return leererZustand();
  }
}

/**
 * Zustand speichern. Wirft bei vollem/blockiertem Speicher einen klaren Fehler.
 *
 * Hat ein anderes Fenster seit dem Laden geschrieben, wird NICHT gespeichert,
 * sondern ein Fehler mit `.konflikt === true` geworfen — die Oberfläche fragt
 * dann nach. `{ erzwingen: true }` ist die Antwort „trotzdem, meiner gilt".
 */
export async function save(state, { erzwingen = false } = {}) {
  pruefeGrundform(state);

  if (!erzwingen && zuletztGesehen !== undefined) {
    let jetzt, lesbar = true;
    // Ist der Speicher blockiert, scheitert gleich das Schreiben mit einer
    // klaren Meldung. Hier deshalb nicht auch noch einen Konflikt melden,
    // den es gar nicht gibt.
    try { jetzt = localStorage.getItem(STORAGE_KEY); } catch { lesbar = false; }
    // `null` heißt: da steht gar nichts mehr (Browserdaten gelöscht). Dann
    // gibt es auch nichts zu überschreiben — schreiben statt eine Rückfrage
    // stellen, die von einem „anderen Fenster" erzählt, das es nicht gibt.
    if (lesbar && jetzt != null && jetzt !== zuletztGesehen) throw konfliktFehler();
  }

  const roh = JSON.stringify(state);
  try {
    localStorage.setItem(STORAGE_KEY, roh);
  } catch (err) {
    throw new Error('Speichern fehlgeschlagen (Speicher voll oder blockiert): ' + err.message);
  }
  zuletztGesehen = roh;
}

// ------------------------------------------------------------
// Backup (Export / Import als JSON-Datei)
// ------------------------------------------------------------

/** Zustand → Backup-JSON-String (mit Metadaten, hübsch formatiert). */
export function exportBackup(state) {
  pruefeGrundform(state);
  return JSON.stringify({
    app: APP_NAME,
    schema: state.schema ?? SCHEMA_VERSION,
    exportiertAm: new Date().toISOString(),
    daten: state,
  }, null, 2);
}

/**
 * Dateiname für ein Backup — mit Uhrzeit, nicht nur mit Datum.
 * Zwei Exporte am selben Tag sollen nebeneinander im Download-Ordner
 * liegen und nicht als "…(1).json" raten lassen, welcher der neuere ist.
 * Bewusst Ortszeit: der Name soll zu der Uhr passen, auf die man schaut.
 */
export function backupDateiname(jetzt = new Date()) {
  const z = (n, breite = 2) => String(n).padStart(breite, '0');
  const datum = `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
  const zeit = `${z(jetzt.getHours())}${z(jetzt.getMinutes())}${z(jetzt.getSeconds())}`;
  return `all-in-one-backup-${datum}-${zeit}.json`;
}

/**
 * Backup-JSON-String → Zustand (validiert + migriert).
 * Akzeptiert auch "nackte" Zustände ohne Backup-Hülle (robust).
 * Wirft mit verständlicher Meldung, wenn die Datei nichts taugt.
 */
export function importBackup(jsonString) {
  return pruefeBackup(jsonString).state;
}

/**
 * Wie importBackup, aber MIT Bericht: was wurde verworfen, was repariert.
 *
 * Für den Import-Dialog gedacht — der Nutzer soll vor dem Ersetzen sehen, was
 * dabei unter den Tisch fällt. Vorher landete das nur in der Konsole, die auf
 * einem Handy niemand sieht.
 *
 * @returns {{ state: object, verworfen: Array, repariert: Array, ersetzt: string[], pausenVerworfen: number }}
 */
export function pruefeBackup(jsonString) {
  let obj;
  try {
    obj = JSON.parse(jsonString);
  } catch {
    throw new Error('Das ist keine gültige JSON-Datei.');
  }
  const state = (obj && typeof obj === 'object' && 'daten' in obj) ? obj.daten : obj;
  try {
    pruefeGrundform(state);
  } catch {
    throw new Error('Diese Datei sieht nicht wie ein Backup dieser App aus.');
  }
  // Kaputte Einzel-Sessions (z.B. aus einem von Hand bearbeiteten Backup)
  // rauswerfen, BEVOR migriert wird — so kann ein defekter Datensatz weder die
  // Migration noch später das UI stören, ohne das ganze Backup unbrauchbar zu
  // machen.
  const ersetzt = normalisiereListen(state);
  const { verworfen, repariert } = normalisiereSessions(state);
  const pausenVerworfen = normalisierePausen(state);
  return { state: migriere(state), verworfen, repariert, ersetzt, pausenVerworfen };
}

// ------------------------------------------------------------
// Migration & Validierung
// ------------------------------------------------------------

/**
 * Schema-Migration: hebt ältere Zustände Stufe für Stufe aufs aktuelle Schema.
 * (Noch leer — Schema 1 ist das erste. Die Leiter steht für später bereit.)
 */
export function migriere(state) {
  let schema = state.schema ?? 1;
  while (schema < SCHEMA_VERSION) {
    switch (schema) {
      case 1: state = migriereV1zuV2(state); schema = 2; break;
      default:
        throw new Error(`Keine Migration von Schema ${schema} bekannt.`);
    }
  }
  if (schema > SCHEMA_VERSION) {
    throw new Error(`Backup stammt aus einer neueren App-Version (Schema ${schema}).`);
  }
  state.schema = SCHEMA_VERSION;
  // Fehlende Top-Level-Felder ergänzen (macht Backups aus frühen Ständen robust):
  const leer = leererZustand();
  for (const key of Object.keys(leer)) {
    if (!(key in state)) state[key] = leer[key];
  }
  return state;
}

/** Minimale Formprüfung — wirft, wenn das kein Zustand dieser App sein kann. */
function pruefeGrundform(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new Error('Zustand ist kein Objekt.');
  }
  if (!Array.isArray(state.bibliothek) || !Array.isArray(state.sessions)) {
    throw new Error('Zustand hat nicht die erwartete Form (bibliothek/sessions fehlen).');
  }
}

/** Ist das ein reines Objekt (kein null, kein Array)? Kleiner Helfer. */
function istObjekt(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x);
}


/**
 * Eine Session prüfen — und dabei zwei Dinge auseinanderhalten:
 *
 *   UNBRAUCHBAR: ohne Datum oder ohne Segment-Liste lässt sich nichts
 *                anfangen. Solche Sessions fliegen raus.
 *   REPARIERBAR: ein einzelner Messwert, der keine Zahl ist. Den entfernen
 *                wir und behalten den Rest.
 *
 * Der Unterschied ist wichtig: Eine ganze Trainingseinheit wegen einer
 * krummen Zahl wegzuwerfen wäre schlimmer als das Problem. Mutiert die
 * Session (entfernt nur das Kaputte).
 *
 * @returns {{ ok: boolean, grund?: string, reparaturen: string[] }}
 */
function pruefeSession(s) {
  const reparaturen = [];
  if (!istObjekt(s)) return { ok: false, grund: 'kein Datensatz', reparaturen };
  if (!istIsoDatum(s.datum)) {
    return { ok: false, grund: `Datum fehlt oder ist unlesbar (${JSON.stringify(s.datum)})`, reparaturen };
  }
  if (!Array.isArray(s.segmente)) return { ok: false, grund: 'Übungsliste fehlt', reparaturen };

  for (const [i, seg] of s.segmente.entries()) {
    if (!istObjekt(seg)) return { ok: false, grund: `Übung ${i + 1} ist kein Datensatz`, reparaturen };
    if (typeof seg.aktivitaetId !== 'string' || seg.aktivitaetId === '') {
      return { ok: false, grund: `Übung ${i + 1} verweist auf nichts`, reparaturen };
    }
    if (!Array.isArray(seg.eintraege)) {
      return { ok: false, grund: `Übung ${i + 1} hat keine Satzliste`, reparaturen };
    }
    for (const e of seg.eintraege) {
      if (!istObjekt(e)) return { ok: false, grund: `Übung ${i + 1} enthält einen kaputten Satz`, reparaturen };
      if (e.messwerte != null && !istObjekt(e.messwerte)) {
        return { ok: false, grund: `Übung ${i + 1}: Messwerte sind kein Datensatz`, reparaturen };
      }
      // Ab hier reparieren statt verwerfen.
      if (e.messwerte == null) e.messwerte = {};
      for (const [typ, wert] of Object.entries(e.messwerte)) {
        if (typeof wert !== 'number' || !Number.isFinite(wert)) {
          delete e.messwerte[typ];
          reparaturen.push(`${typ} war keine Zahl`);
        }
      }
      if (!Array.isArray(e.flags)) e.flags = [];
    }
  }
  return { ok: true, reparaturen };
}

/**
 * Sessions durchsehen: Unbrauchbares entfernen, Reparierbares reparieren.
 * Mutiert state.sessions.
 *
 * Gibt einen Bericht zurück, statt nur in die Konsole zu schreiben — wer ein
 * Backup einspielt, soll VORHER sehen, was dabei verloren geht. Auf einem
 * Handy sieht niemand eine Konsole.
 *
 * @returns {{ verworfen: Array<{datum: string, grund: string}>,
 *             repariert: Array<{datum: string, was: string}> }}
 */
export function normalisiereSessions(state) {
  const bericht = { verworfen: [], repariert: [] };
  if (!Array.isArray(state?.sessions)) return bericht;

  state.sessions = state.sessions.filter((s) => {
    const { ok, grund, reparaturen } = pruefeSession(s);
    const datum = istIsoDatum(s?.datum) ? s.datum : '(ohne Datum)';
    if (!ok) { bericht.verworfen.push({ datum, grund }); return false; }
    for (const was of new Set(reparaturen)) bericht.repariert.push({ datum, was });
    return true;
  });
  return bericht;
}

/**
 * Pausen ohne gültigen Zeitraum oder mit unbekannter Art entfernen.
 * @returns Anzahl der verworfenen Einträge.
 */
export function normalisierePausen(state) {
  if (!Array.isArray(state?.pausen)) return 0;
  const vorher = state.pausen.length;
  state.pausen = state.pausen.filter(p => istObjekt(p) && typeof p.id === 'string' && p.id !== ''
    && istIsoDatum(p.von) && istIsoDatum(p.bis) && p.von <= p.bis && PAUSEN_TYPEN.includes(p.typ));
  return vorher - state.pausen.length;
}

/**
 * Top-Level-Listen prüfen: Was den falschen Typ hat, wird durch die leere
 * Vorgabe ersetzt. Ohne das überlebt z.B. ein koerper: "kaputt" den Import
 * und fällt der App erst später auf die Füße.
 */
export function normalisiereListen(state) {
  const ersetzt = [];
  const leer = leererZustand();
  for (const [key, vorgabe] of Object.entries(leer)) {
    if (key === 'schema' || key === 'streak') continue;   // streak prüft streak.js selbst
    const ist = state[key];
    if (ist == null) continue;                       // fehlt → migriere() ergänzt
    const sollArray = Array.isArray(vorgabe);
    const passt = sollArray ? Array.isArray(ist) : istObjekt(ist);
    if (!passt) { state[key] = sollArray ? [] : {}; ersetzt.push(key); }
  }
  return ersetzt;
}

// ============================================================
// Migration Schema 1 → 2: Alternativen werden echte Übungen
//
// VORHER (V1): Eine Übung trug eingebettete Alternativen als Objekte:
//   alternativen: [ { id, name, einstellungen } ]
// Sessions verwiesen via segment.altOf auf diese eingebettete id.
//
// NACHHER (V2): Alternativen sind echte Bibliotheks-Übungen. Die Übung
// trägt nur noch VERWEISE (IDs):
//   alternativen: [ uebungsId, uebungsId, … ]
//
// Regeln (mit Manuel abgestimmt):
//  - Gleichnamige Alternativen werden zu EINER Übung zusammengeführt
//    (z.B. „Face Pulls" 3× → eine Übung, dreifach verlinkt).
//  - Ist eine Alternative namensgleich mit einer bestehenden HAUPT-Übung,
//    wird auf diese echte Übung verwiesen (kein Duplikat).
//  - segment.altOf wird auf die neue (echte) Übungs-ID umgezogen, damit die
//    bisherige Historie erhalten bleibt.
// ============================================================
export function migriereV1zuV2(state) {
  const norm = (n) => String(n ?? '').toLowerCase().trim().replace(/\s+/g, ' ');
  const neueId = () => 'm2_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  const bib = state.bibliothek ?? [];
  // Index bestehender Hauptübungen nach normalisiertem Namen.
  const hauptNachName = new Map();
  for (const a of bib) hauptNachName.set(norm(a.name), a.id);

  // Zwei Mappings:
  //  altIdZuNeu:   alte eingebettete Alternativ-id → neue echte Übungs-id
  //                (für die Umschreibung von segment.altOf)
  //  nameZuNeu:    normalisierter Name → neue echte Übungs-id
  //                (für die Zusammenführung gleichnamiger)
  const altIdZuNeu = new Map();
  const nameZuNeu = new Map();
  const neueUebungen = [];

  for (const uebung of bib) {
    const alts = uebung.alternativen;
    if (!Array.isArray(alts) || alts.length === 0) { uebung.alternativen = []; continue; }
    const verweise = [];
    for (const alt of alts) {
      // Schon im V2-Format (String-id)? Dann unverändert übernehmen.
      if (typeof alt === 'string') { verweise.push(alt); continue; }
      if (!alt || !alt.name) continue;
      const key = norm(alt.name);

      // 1) Verweist der Name auf eine bestehende Hauptübung? → deren id nutzen.
      let zielId = hauptNachName.get(key);

      // 2) Sonst: schon eine zusammengeführte neue Übung mit dem Namen? → wiederverwenden.
      if (!zielId) zielId = nameZuNeu.get(key);

      // 3) Sonst: neue echte Übung anlegen.
      if (!zielId) {
        zielId = neueId();
        const neu = {
          id: zielId,
          name: alt.name,
          kategorie: uebung.kategorie ?? 'kraft',
          messwerte: [...(uebung.messwerte ?? [])],
          einstellungen: { ...(alt.einstellungen ?? {}) },
          alternativen: [],
        };
        if (uebung.cardio) neu.cardio = true;
        neueUebungen.push(neu);
        nameZuNeu.set(key, zielId);
      }

      // altOf-Umschreibung: die alte eingebettete id zeigt künftig auf zielId.
      if (alt.id) altIdZuNeu.set(alt.id, zielId);
      if (!verweise.includes(zielId)) verweise.push(zielId);
    }
    uebung.alternativen = verweise;
  }

  // Neue Übungen in die Bibliothek aufnehmen.
  state.bibliothek = [...bib, ...neueUebungen];

  // Bestehende Sessions: segment.altOf auf die neuen ids umziehen.
  for (const s of state.sessions ?? []) {
    for (const seg of s.segmente ?? []) {
      if (seg.altOf && altIdZuNeu.has(seg.altOf)) {
        seg.altOf = altIdZuNeu.get(seg.altOf);
      }
    }
  }

  return state;
}

// ============================================================
// Automatische Tages-Snapshots
//
// Sicherheitsnetz gegen versehentliches Löschen/Überschreiben INNERHALB der
// App: Beim Start wird höchstens EIN Snapshot pro Kalendertag angelegt, die
// letzten MAX_SNAPSHOTS bleiben erhalten.
//
// ⚠️ KEIN Geräte-Backup: Die Snapshots liegen im selben localStorage wie die
// Daten. Handy-Wechsel, Browser-Daten löschen oder App neu installieren nimmt
// sie mit. Dagegen hilft nur der Datei-Export — deshalb die Export-Erinnerung.
// ============================================================

/** Alle Snapshots, neueste zuerst. Kaputte/fehlende Liste → []. */
export function snapshots() {
  let roh = null;
  try { roh = localStorage.getItem(SNAPSHOT_KEY); } catch { return []; }
  if (!roh) return [];
  try {
    const liste = JSON.parse(roh);
    if (!Array.isArray(liste)) return [];
    return liste.filter(s => s && typeof s.datum === 'string' && s.daten);
  } catch {
    return [];   // unlesbare Snapshots sind kein Grund, die App zu stören
  }
}

/**
 * Tages-Snapshot anlegen — höchstens einer pro Kalendertag.
 * @returns true, wenn geschrieben wurde (sonst: heute gab es schon einen,
 *          oder der Speicher wollte nicht).
 *
 * Scheitert das Schreiben (Speicher voll), wird mit weniger Snapshots erneut
 * versucht und am Ende nur gewarnt: ein fehlgeschlagenes Sicherheitsnetz darf
 * niemals den normalen Betrieb blockieren.
 */
export function sichereSnapshot(state, heute = heuteIso(), { erzwingen = false, grund = '' } = {}) {
  if (!state || typeof state !== 'object') return false;
  const liste = snapshots();
  // Ein Tages-Snapshot pro Tag. `erzwingen` ist für Rettungspunkte vor
  // gefährlichen Schritten (Import) — die dürfen nicht daran scheitern, dass
  // heute schon einer existiert.
  if (!erzwingen && liste.some(s => s.datum === heute)) return false;

  const eintrag = {
    datum: heute,
    erstelltAm: new Date().toISOString(),
    sessions: (state.sessions ?? []).length,
    uebungen: (state.bibliothek ?? []).length,
    grund,
    daten: state,
  };

  for (let behalten = MAX_SNAPSHOTS; behalten >= 1; behalten--) {
    const neu = [eintrag, ...liste].slice(0, behalten);
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(neu));
      return true;
    } catch {
      // Speicher voll → mit einem Snapshot weniger nochmal versuchen
    }
  }
  console.warn('Snapshot konnte nicht angelegt werden (Speicher voll?).');
  return false;
}

/**
 * Snapshot zurückholen (validiert + migriert, wie ein Datei-Backup).
 * Gibt einen frischen Zustand zurück; der gespeicherte bleibt unberührt.
 */
export function ladeSnapshot(erstelltAm) {
  const treffer = snapshots().find(s => s.erstelltAm === erstelltAm);
  if (!treffer) throw new Error('Dieser Wiederherstellungspunkt existiert nicht mehr.');
  const kopie = JSON.parse(JSON.stringify(treffer.daten));
  try {
    pruefeGrundform(kopie);
  } catch {
    throw new Error('Dieser Wiederherstellungspunkt ist beschädigt.');
  }
  normalisiereSessions(kopie);
  normalisierePausen(kopie);
  return migriere(kopie);
}

/** Alle Snapshots verwerfen (z.B. beim „Alles zurücksetzen"). */
export function loescheSnapshots() {
  try { localStorage.removeItem(SNAPSHOT_KEY); } catch { /* egal */ }
}

// ------------------------------------------------------------
// Export-Erinnerung
// ------------------------------------------------------------

/** Listen, die von Hand entstehen — jede einzelne ist ein Backup wert. */
const DATEN_LISTEN = ['bibliothek', 'sessions', 'termine', 'ausfallTage', 'pausen', 'koerper', 'challenges'];

/**
 * Gibt es überhaupt etwas zu verlieren?
 * Zählt alles, was von Hand entsteht, nicht nur Sessions: wer die App
 * (noch) bloß für Körperwerte, Termine oder den Plan nutzt, hat genauso
 * viel Arbeit drin und soll dieselbe Erinnerung bekommen.
 */
export function hatSchuetzenswerteDaten(state) {
  if (DATEN_LISTEN.some(k => (state?.[k] ?? []).length > 0)) return true;
  return Object.values(state?.plaene ?? {}).some(p => (p?.einheiten ?? []).length > 0);
}

/** Datum des letzten Datei-Exports festhalten (im Zustand, wandert also mit). */
export function merkeExport(state, heute = heuteIso()) {
  state.einstellungen ??= {};
  state.einstellungen.letzterExport = heute;
  delete state.einstellungen.erinnerungPause;   // erledigt → Pause hinfällig
  return state;
}

/**
 * „Später": Erinnerung für ERINNERUNG_PAUSE_TAGE Tage stilllegen.
 * Bewusst eine Pause und kein „nie wieder" — der Hinweis kommt verlässlich
 * zurück, bis wirklich exportiert wurde.
 */
export function verschiebeErinnerung(state, heute = heuteIso(), tage = ERINNERUNG_PAUSE_TAGE) {
  let bis = heute;
  for (let i = 0; i < tage; i++) bis = naechsterTag(bis);
  state.einstellungen ??= {};
  state.einstellungen.erinnerungPause = bis;
  return state;
}

/** Tage seit dem letzten Datei-Export — null, wenn noch nie exportiert. */
export function tageSeitExport(state, heute = heuteIso()) {
  const iso = state?.einstellungen?.letzterExport;
  if (typeof iso !== 'string' || iso === '') return null;
  return Math.max(0, tageZwischen(iso.slice(0, 10), heute));
}

/**
 * Soll an ein Datei-Backup erinnert werden?
 * Ja, wenn es überhaupt etwas zu verlieren gibt UND der letzte Export lange
 * her ist (oder nie stattfand).
 */
export function brauchtExportErinnerung(state, heute = heuteIso()) {
  if (!hatSchuetzenswerteDaten(state)) return false;
  // „Später" gedrückt? Dann bis zum Pausenende Ruhe.
  const pause = state?.einstellungen?.erinnerungPause;
  if (typeof pause === 'string' && heute < pause) return false;
  const tage = tageSeitExport(state, heute);
  return tage == null || tage >= EXPORT_ERINNERUNG_TAGE;
}
