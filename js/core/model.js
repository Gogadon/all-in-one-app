// ============================================================
// model.js — das einheitliche Datenmodell
// Bibliothek → Session → Segment → Eintrag → Messwerte
//
// Kraftübung = Segment mit MEHREREN Einträgen (Sätze)
// Cardio     = Segment mit GENAU EINEM Eintrag
// → gleiche Struktur, ein Code-Pfad. Kein Cardio-Sonderfall.
// ============================================================

import { istMesswert, aggregiere, eintragVolumen } from './metrics.js';

export const KATEGORIEN = Object.freeze(['kraft', 'rad', 'wandern', 'schwimmen', 'sonstiges']);

// ------------------------------------------------------------
// IDs & Datum
// ------------------------------------------------------------

export function neueId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  // Fallback (sehr alte Browser): Zeit + Zufall
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** Heutiges Datum als "YYYY-MM-DD" (lokale Zeit, nicht UTC). */
export function heuteIso(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ------------------------------------------------------------
// Datums-Helfer
//
// WICHTIG: Alle rechnen auf ISO-Strings ('YYYY-MM-DD') und intern in UTC.
// Ein `new Date()` + `toISOString()` wäre fehlerhaft — es rechnet die lokale
// Zeit nach UTC zurück und kippt dadurch an Tagesgrenzen um einen Tag.
// Deshalb: erst mit heuteIso() den lokalen Kalendertag bestimmen, dann rein
// in UTC weiterrechnen.
// ------------------------------------------------------------

/** Montag der Woche, in der `heute` liegt (ISO). */
export function wochenStart(heute = heuteIso()) {
  const [y, m, d] = heute.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const tag = (dt.getUTCDay() + 6) % 7;   // Mo=0
  dt.setUTCDate(dt.getUTCDate() - tag);
  return dt.toISOString().slice(0, 10);
}

/** Erster Tag des Monats, in dem `heute` liegt (ISO). */
export function monatsStart(heute = heuteIso()) {
  return heute.slice(0, 7) + '-01';
}

/** Erster Tag des Jahres, in dem `heute` liegt (ISO). */
export function jahresStart(heute = heuteIso()) {
  return heute.slice(0, 4) + '-01-01';
}

/** Der Kalendertag nach `iso` (ISO). */
export function naechsterTag(iso) {
  const [y, m, t] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, t + 1));
  return d.toISOString().slice(0, 10);
}

/** Der Kalendertag vor `iso` (ISO). */
export function vorigerTag(iso) {
  const [y, m, t] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, t - 1)).toISOString().slice(0, 10);
}

/** "2026-09-22" — und ein Datum, das es wirklich gibt. */
export function istIsoDatum(wert) {
  if (typeof wert !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(wert)) return false;
  const [j, m, t] = wert.split('-').map(Number);
  const d = new Date(j, m - 1, t);
  return d.getFullYear() === j && d.getMonth() === m - 1 && d.getDate() === t;
}

/** Ein ISO-Tag als UTC-Date-Objekt (Mitternacht). Ignoriert Zeitanteile. */
export function isoZuDatum(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Ganze Kalendertage von `vonIso` bis `bisIso` (negativ, wenn bis < von). */
export function tageZwischen(vonIso, bisIso) {
  return Math.round((isoZuDatum(bisIso) - isoZuDatum(vonIso)) / 86400000);
}

/**
 * Grenzen eines Zeitraums als { von, bis } (ISO). `bis` ist EXKLUSIV,
 * also der erste Tag NACH dem Zeitraum — bequem für `datum < bis`.
 * art: 'woche' | 'monat' | 'jahr'. `anker` = ein beliebiger Tag darin.
 * Rechnet wie die übrigen Helfer in UTC, damit nichts an Tagesgrenzen kippt.
 */
export function zeitraum(art, anker = heuteIso()) {
  if (art === 'woche') {
    const von = wochenStart(anker);
    const [y, m, d] = von.split('-').map(Number);
    const bis = new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
    return { von, bis };
  }
  if (art === 'monat') {
    const von = monatsStart(anker);
    const [y, m] = von.split('-').map(Number);   // m ist 1-basiert → Date.UTC(y, m, 1) = Folgemonat
    const bis = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    return { von, bis };
  }
  if (art === 'jahr') {
    const von = jahresStart(anker);
    const y = Number(von.slice(0, 4));
    return { von, bis: `${y + 1}-01-01` };
  }
  throw new Error(`Unbekannte Zeitraum-Art: ${art}`);
}

/**
 * Verschiebt den Zeitraum um `schritt` Einheiten (−1 = zurück, +1 = vor) und
 * gibt einen Anker-Tag im neuen Zeitraum zurück (dessen ersten Tag). Für die
 * vor/zurück-Pfeile der Statistik-Ansicht. Rechnet ebenfalls in UTC.
 */
export function verschiebeZeitraum(art, anker, schritt) {
  const { von } = zeitraum(art, anker);
  const [y, m, d] = von.split('-').map(Number);
  let dt;
  if (art === 'woche')      dt = new Date(Date.UTC(y, m - 1, d + 7 * schritt));
  else if (art === 'monat') dt = new Date(Date.UTC(y, m - 1 + schritt, 1));
  else if (art === 'jahr')  dt = new Date(Date.UTC(y + schritt, 0, 1));
  else throw new Error(`Unbekannte Zeitraum-Art: ${art}`);
  return dt.toISOString().slice(0, 10);
}

// ------------------------------------------------------------
// Fabriken — erzeugen valide Objekte, mehr nicht.
// (Reines JSON, keine Klassen → wandert 1:1 in localStorage/Backups.)
// ------------------------------------------------------------

/** Aktivität für die Bibliothek. Wirft bei ungültiger Kategorie/Messwerten. */
export function neueAktivitaet({ name, kategorie, messwerte = [], einstellungen = {}, alternativen = [] }) {
  if (!name || !name.trim()) throw new Error('Aktivität braucht einen Namen.');
  if (!KATEGORIEN.includes(kategorie)) throw new Error(`Unbekannte Kategorie: ${kategorie}`);
  const unbekannt = messwerte.filter(t => !istMesswert(t));
  if (unbekannt.length) throw new Error(`Unbekannte Messwerte: ${unbekannt.join(', ')}`);
  return {
    id: neueId(),
    name: name.trim(),
    kategorie,
    messwerte: [...messwerte],   // welche Typen diese Aktivität nutzt (Reihenfolge = Eingabe-Reihenfolge)
    einstellungen: { ...einstellungen },   // Progression, einarmig, assistiert … (v.a. Kraft)
    alternativen: [...alternativen],       // Verweise: [uebungsId, …] (Schema 2 — echte Bibliotheks-Übungen)
  };
}

/** Session = was tatsächlich passiert ist. ausPlan leer → spontan. */
/**
 * Zählt eine Tour/Session in Summen (Statistik, Dashboard, Challenges) mit?
 * Nur ABGESCHLOSSENE, nicht übersprungene Sessions. Eine gerade offene (halb
 * eingetragene) Tour würde Gesamtzahlen sonst verfälschen — genau diese Regel
 * gilt einheitlich überall, wo aufsummiert wird.
 */
export function istWertbareTour(s) {
  return s.abgeschlossen === true && !s.uebersprungen;
}

/**
 * Sessions/Touren „neueste zuerst": nach `datum` absteigend, und bei gleichem
 * Tag zuerst die zuletzt EINGETRAGENE. Der Tages-Stichentscheid nutzt
 * `erstelltAm` (Eintrag-Zeitpunkt); fehlt der (alte Daten), zählt die
 * Reihenfolge in der Liste — neue Sessions werden hinten angehängt, also ist
 * ein höherer Index die spätere Tour. Es wird bewusst keine Uhrzeit der
 * eigentlichen Aktivität erfasst; die Eintrag-Reihenfolge ist die beste
 * Näherung an „was kam zuletzt".
 */
export function sortiereNeuesteZuerst(liste) {
  return liste
    .map((s, i) => ({ s, i }))
    .sort((a, b) =>
      b.s.datum.localeCompare(a.s.datum)
      || (b.s.erstelltAm ?? '').localeCompare(a.s.erstelltAm ?? '')
      || b.i - a.i)
    .map(x => x.s);
}

export function neueSession({ datum = heuteIso(), ausPlan = null, notiz = '' } = {}) {
  // erstelltAm hält die Eintrag-Zeit fest (volles Datum+Uhrzeit). Nötig, um
  // mehrere Touren am selben Tag korrekt „neueste zuerst" zu sortieren — das
  // Feld `datum` allein hat keine Uhrzeit. Alte Sessions ohne erstelltAm
  // fallen in der Sortierung auf die Einfüge-Reihenfolge zurück.
  return { id: neueId(), datum, erstelltAm: new Date().toISOString(), ausPlan, notiz, segmente: [] };
}

/**
 * Ein geplanter Termin (Werkzeug B): eigene, schlanke Liste `state.termine`,
 * getrennt von den Sessions. Ein Termin ist reine Absicht — er wird nie
 * automatisch zur Session und fließt nie in Statistik oder Wochenzahlen ein.
 * `erstelltAm` sortiert mehrere Termine desselben Tags stabil.
 */
export function neuerTermin({ datum, modul, notiz = '' }) {
  return { id: neueId(), datum, modul, erstelltAm: new Date().toISOString(), notiz };
}

/**
 * Ein Ausfall-Tag: ein Tag, an dem bewusst NICHT trainiert wurde, weil etwas
 * dazwischenkam — Krankheit vorneweg. Eigene Liste `state.ausfallTage`, nach
 * demselben Muster wie `termine`: getrennt von den Sessions, wird nie zur
 * Session und fließt NIE in Statistik oder Wochenzahlen ein.
 *
 * `typ` ist von Anfang an dabei, damit später 'urlaub' oder 'verletzung' ohne
 * Schema-Änderung dazukommen können.
 */
export const AUSFALL_TYPEN = Object.freeze(['krank']);

export function neuerAusfallTag({ datum, typ = 'krank', notiz = '' }) {
  if (!datum) throw new Error('Ausfall-Tag braucht ein Datum.');
  return { id: neueId(), datum, typ, notiz, erstelltAm: new Date().toISOString() };
}

/**
 * Eine Pause: ein ZEITRAUM ohne Training mit Ansage — Urlaub, geschlossenes
 * Studio, geplante Trainingspause. Eigene Liste `state.pausen` statt einzelner
 * `ausfallTage`, weil man einen Urlaub als Ganzes verschiebt oder löscht.
 * Grenzen BEIDE inklusive. Wie Termine und Ausfall-Tage: nie eine Session, nie
 * in der Statistik. Die Wirkung auf die Streak steht in streak.js.
 */
export const PAUSEN_TYPEN = Object.freeze(['urlaub', 'studio', 'pause']);

// Länger ist fast sicher ein Tippfehler beim Jahr.
const MAX_PAUSE_TAGE = 366;

export function neuePause({ von, bis = von, typ = 'urlaub', notiz = '' }) {
  if (!istIsoDatum(von) || !istIsoDatum(bis)) throw new Error('Eine Pause braucht ein gültiges Von- und Bis-Datum.');
  if (!PAUSEN_TYPEN.includes(typ)) throw new Error(`Unbekannte Pausen-Art: ${typ}`);
  if (von > bis) [von, bis] = [bis, von];
  if (tageZwischen(von, bis) + 1 > MAX_PAUSE_TAGE) {
    throw new Error('Eine Pause kann höchstens ein Jahr dauern. Stimmt die Jahreszahl?');
  }
  return { id: neueId(), von, bis, typ, notiz, erstelltAm: new Date().toISOString() };
}

/** Segment = eine Aktivität innerhalb einer Session. altOf = genutzte Alternative. */
export function neuesSegment(aktivitaetId, { altOf = null } = {}) {
  if (!aktivitaetId) throw new Error('Segment braucht eine aktivitaetId.');
  return { id: neueId(), aktivitaetId, altOf, eintraege: [] };
}

/** Eintrag = ein Satz (Kraft) bzw. DIE eine Zeile (Cardio). */
export function neuerEintrag(messwerte = {}, { flags = [], quelle = 'manuell' } = {}) {
  const unbekannt = Object.keys(messwerte).filter(t => !istMesswert(t));
  if (unbekannt.length) throw new Error(`Unbekannte Messwerte: ${unbekannt.join(', ')}`);
  return { id: neueId(), messwerte: { ...messwerte }, flags: [...flags], quelle };
}

// ------------------------------------------------------------
// Log-Logik — kleine, generische Helfer. EIN Pfad für alles.
// ------------------------------------------------------------

/** Segment an Session anhängen (gibt das Segment zurück). */
export function addSegment(session, segment) {
  session.segmente.push(segment);
  return segment;
}

/** Eintrag an Segment anhängen (gibt den Eintrag zurück). */
export function addEintrag(segment, eintrag) {
  segment.eintraege.push(eintrag);
  return eintrag;
}

/** Alle Einträge einer Session (flach, über alle Segmente). */
export function alleEintraege(session) {
  return session.segmente.flatMap(seg => seg.eintraege);
}

/** Hat der Eintrag ein Flag (z.B. 'aufwaermsatz')? */
export function hatFlag(eintrag, flag) {
  return Array.isArray(eintrag.flags) && eintrag.flags.includes(flag);
}

/**
 * Aggregierter Wert eines Segments für einen Messwert-Typ.
 * Funktioniert identisch für Kraft (n Sätze) und Cardio (1 Eintrag).
 */
export function segmentWert(segment, typ, { ohneFlag = null } = {}) {
  let eintraege = segment.eintraege;
  if (ohneFlag) eintraege = eintraege.filter(e => !hatFlag(e, ohneFlag));
  return aggregiere(typ, eintraege.map(e => e.messwerte[typ]));
}

/**
 * Aggregierter Wert einer ganzen Session für einen Messwert-Typ.
 * filterSegment (optional): z.B. nur Segmente einer Kategorie.
 */
export function sessionWert(session, typ, { filterSegment = null, ohneFlag = null } = {}) {
  let segmente = session.segmente;
  if (filterSegment) segmente = segmente.filter(filterSegment);
  let eintraege = segmente.flatMap(seg => seg.eintraege);
  if (ohneFlag) eintraege = eintraege.filter(e => !hatFlag(e, ohneFlag));
  return aggregiere(typ, eintraege.map(e => e.messwerte[typ]));
}

/** Volumen (kg) eines Segments: Σ gewicht × wdh. Aufwärmsätze zählen NICHT. */
export function segmentVolumen(segment) {
  return segment.eintraege
    .filter(e => !hatFlag(e, 'aufwaermsatz'))
    .reduce((sum, e) => sum + eintragVolumen(e.messwerte), 0);
}

/** Volumen (kg) einer Session. */
export function sessionVolumen(session) {
  return session.segmente.reduce((sum, seg) => sum + segmentVolumen(seg), 0);
}

// ------------------------------------------------------------
// Bibliothek-Zugriff (arbeitet auf state.bibliothek)
// ------------------------------------------------------------

/** Aktivität per ID. */
export function findeAktivitaet(state, id) {
  return state.bibliothek.find(a => a.id === id) ?? null;
}

/**
 * Löst ein Segment zu {aktivitaet, alternative, anzeigeName} auf.
 * altOf gesetzt → Name/Einstellungen der Alternative, Typ bleibt der Hauptaktivität.
 */
export function loeseSegmentAuf(state, segment) {
  const aktivitaet = findeAktivitaet(state, segment.aktivitaetId);
  if (!aktivitaet) return { aktivitaet: null, alternative: null, anzeigeName: '(gelöschte Aktivität)' };
  let alternative = null;
  if (segment.altOf) {
    // altOf ist jetzt die ID einer echten Bibliotheks-Übung (V2-Modell).
    alternative = findeAktivitaet(state, segment.altOf) ?? null;
  }
  return { aktivitaet, alternative, anzeigeName: alternative?.name ?? aktivitaet.name };
}

// ------------------------------------------------------------
// Session-Abfragen (arbeiten auf state.sessions)
// ------------------------------------------------------------

/** Alle Sessions eines Tages ("YYYY-MM-DD"). */
export function sessionsAmTag(state, iso) {
  return state.sessions.filter(s => s.datum === iso);
}

/** Geplante Termine an einem Tag (Werkzeug B / Kalender-Planung). */
export function termineAmTag(state, iso) {
  return (state.termine ?? []).filter(t => t.datum === iso);
}

/** Der Ausfall-Eintrag dieses Tages — null, wenn der Tag normal war. */
export function ausfallAmTag(state, iso) {
  return (state.ausfallTage ?? []).find(a => a.datum === iso) ?? null;
}

// Sicherung gegen versehentlich riesige Zeiträume (z.B. vertippt beim Datum).
const MAX_AUSFALL_SPANNE = 366;

/**
 * Tage von..bis (BEIDE inklusive) als Ausfall markieren.
 * Reihenfolge egal — vertauschte Grenzen werden gedreht. Tage, die schon einen
 * Eintrag haben, bleiben unangetastet (kein Duplikat, keine Überschreibung).
 * @returns Anzahl der NEU markierten Tage.
 */
export function markiereAusfall(state, vonIso, bisIso = vonIso, { typ = 'krank', notiz = '' } = {}) {
  state.ausfallTage ??= [];
  const [von, bis] = vonIso <= bisIso ? [vonIso, bisIso] : [bisIso, vonIso];
  let neu = 0;
  let tag = von;
  for (let i = 0; tag <= bis && i < MAX_AUSFALL_SPANNE; i++) {
    if (!ausfallAmTag(state, tag)) {
      state.ausfallTage.push(neuerAusfallTag({ datum: tag, typ, notiz }));
      neu++;
    }
    tag = naechsterTag(tag);
  }
  return neu;
}

/** Ausfall-Markierung eines Tages entfernen. @returns true, wenn etwas wegfiel. */
export function entferneAusfall(state, iso) {
  const vorher = (state.ausfallTage ?? []).length;
  state.ausfallTage = (state.ausfallTage ?? []).filter(a => a.datum !== iso);
  return state.ausfallTage.length !== vorher;
}

/** Die Pause, in die dieser Tag fällt — oder null. */
export function pauseAmTag(state, iso) {
  return (state.pausen ?? []).find(p => p.von <= iso && iso <= p.bis) ?? null;
}

/** Pausen, die [von, bis) berühren (bis EXKLUSIV wie bei zeitraum()), älteste zuerst. */
export function pausenImZeitraum(state, von, bis) {
  return (state.pausen ?? [])
    .filter(p => p.von < bis && p.bis >= von)
    .sort((a, b) => a.von.localeCompare(b.von));
}

/**
 * Pause anlegen (ohne `id`) oder bearbeiten (mit `id`). Wirft bei ungültigen
 * Angaben und bei Überschneidung mit einer anderen Pause — dann bleibt alles,
 * wie es war.
 */
export function speicherePause(state, { id = null, von, bis, typ, notiz }) {
  state.pausen ??= [];
  const bestehend = id ? state.pausen.find(p => p.id === id) : null;
  if (id && !bestehend) throw new Error('Diese Pause gibt es nicht mehr.');
  const neu = neuePause({ von, bis, typ, notiz });
  if (state.pausen.some(p => p.id !== id && p.von <= neu.bis && p.bis >= neu.von)) {
    throw new Error('In diesem Zeitraum ist schon eine andere Pause eingetragen.');
  }
  if (bestehend) {
    return Object.assign(bestehend, { von: neu.von, bis: neu.bis, typ: neu.typ, notiz: neu.notiz });
  }
  state.pausen.push(neu);
  return neu;
}

/** Pause löschen. @returns true, wenn etwas wegfiel. */
export function entfernePause(state, id) {
  const vorher = (state.pausen ?? []).length;
  state.pausen = (state.pausen ?? []).filter(p => p.id !== id);
  return state.pausen.length !== vorher;
}

/** Sessions, die eine bestimmte Aktivität enthalten — neueste zuerst. */
export function sessionsMitAktivitaet(state, aktivitaetId, { limit = null } = {}) {
  const treffer = state.sessions
    .filter(s => s.segmente.some(seg => seg.aktivitaetId === aktivitaetId))
    .sort((a, b) => b.datum.localeCompare(a.datum));
  return limit ? treffer.slice(0, limit) : treffer;
}

/** Kategorien, die in einer Session vorkommen (für Tags/Farben im Feed). */
export function sessionKategorien(state, session) {
  const set = new Set();
  for (const seg of session.segmente) {
    const akt = findeAktivitaet(state, seg.aktivitaetId);
    if (akt) set.add(akt.kategorie);
  }
  return [...set];
}
