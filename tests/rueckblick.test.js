// ============================================================
// tests/rueckblick.test.js — Jahresrückblick („Wrapped")
//
// Wichtigste Zusage: Der Rückblick nennt dieselben Zahlen wie der Rest der
// App. Deshalb wird hier nicht nur gerechnet, sondern gegen Dashboard und
// Teilen-Karte verglichen.
// ============================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installiereBrowserAttrappe } from './helpers/umgebung.js';

installiereBrowserAttrappe();

const { leererZustand } = await import('../js/core/storage.js');
const { neueSession, neuesSegment, neuerEintrag, addSegment, addEintrag } = await import('../js/core/model.js');
const { addAktivitaet, addAlternative } = await import('../js/core/library.js');
const { setzeMessung } = await import('../js/core/koerper.js');
const { zeitraumUebersicht } = await import('../js/dashboard.js');
const { sessionHighlights } = await import('../js/modules/kraft/logik.js');
const {
  jahresRueckblick, rueckblickJahrFuer, sollRueckblickAutomatischOeffnen,
  merkeRueckblickGesehen, hatRueckblickDaten, trainingsTyp, rueckblickJahre, TRAININGS_TYPEN,
} = await import('../js/rueckblick.js');
const {
  rueckblickKarten, karteInhalt, rueckblickHtml, quizOptionen, rueckblickTeilenDaten, lieblingsUebungen,
} = await import('../js/views/rueckblick-ansicht.js');
const { datenHtml } = await import('../js/views/daten-ansicht.js');
const { passeText } = await import('../js/ui/share.js');

// ------------------------------------------------------------
// Testwelt
// ------------------------------------------------------------

function welt() {
  const state = leererZustand();
  const ak = (name, kategorie = 'kraft', messwerte = ['gewicht', 'wdh']) =>
    addAktivitaet(state, { name, kategorie, messwerte });
  const a = {
    bank: ak('Bankdrücken'), curls: ak('Bizeps-Curls'), latzug: ak('Latzug'),
    kh: ak('KH-Bank'), lauf: ak('Laufband', 'sonstiges', ['dauer']),
    rad: ak('Radtour', 'rad', ['distanz']), schwimm: ak('Schwimmen', 'schwimmen', ['bahnen']),
  };
  addAlternative(state, a.bank.id, a.kh.id);
  return { state, a };
}

/**
 * Kraft-Session. saetze: [[gewicht, wdh, warm?], …] pro Übung.
 * uebungen: [{ akt, alt?, saetze, erledigt? }]
 */
function kraft(state, datum, uebungen, { abgeschlossen = true, uebersprungen = false } = {}) {
  const s = neueSession({ datum });
  s.modul = 'kraft'; s.abgeschlossen = abgeschlossen;
  if (uebersprungen) s.uebersprungen = true;
  for (const { akt, alt = null, saetze, erledigt = true } of uebungen) {
    const seg = addSegment(s, neuesSegment(akt.id, { altOf: alt?.id ?? null }));
    seg.erledigt = erledigt;
    for (const [gewicht, wdh, warm] of saetze) {
      addEintrag(seg, neuerEintrag(gewicht == null ? { dauer: wdh } : { gewicht, wdh },
        { flags: warm ? ['aufwaermsatz'] : [] }));
    }
  }
  state.sessions.push(s);
  return s;
}

function tour(state, datum, akt, modul, mw) {
  const s = neueSession({ datum });
  s.modul = modul; s.abgeschlossen = true;
  addEintrag(addSegment(s, neuesSegment(akt.id)), neuerEintrag(mw));
  state.sessions.push(s);
  return s;
}

/** Ein Jahr wie Manuels: Juni bis Dezember, mit Krankheitspause im Oktober. */
function manuelsJahr() {
  const { state, a } = welt();
  kraft(state, '2025-11-10', [{ akt: a.bank, saetze: [[90, 5]] }]);              // Vorjahr
  kraft(state, '2026-06-02', [{ akt: a.bank, saetze: [[40, 10, true], [70, 8]] },
    { akt: a.curls, saetze: [[20, 10]] }, { akt: a.lauf, saetze: [[null, 1200]] }]);
  kraft(state, '2026-06-09', [{ akt: a.bank, saetze: [[72.5, 8]] }, { akt: a.curls, saetze: [[20, 11]] },
    { akt: a.latzug, saetze: [[50, 10]] }]);
  kraft(state, '2026-06-16', [{ akt: a.bank, alt: a.kh, saetze: [[30, 10]] }, { akt: a.curls, saetze: [[22.5, 8]] }]);
  kraft(state, '2026-06-23', [{ akt: a.bank, saetze: [[75, 6]] }, { akt: a.curls, saetze: [[25, 6]] }]);
  kraft(state, '2026-09-01', [{ akt: a.bank, saetze: [[92.5, 3]] }, { akt: a.latzug, saetze: [[55, 10]] }]);
  // Krank: 2026-09-02 … 2026-10-14. Danach Wiedereinstieg mit weniger.
  kraft(state, '2026-10-15', [{ akt: a.curls, saetze: [[12.5, 10]] }, { akt: a.latzug, saetze: [[45, 10]] }]);
  kraft(state, '2026-10-22', [{ akt: a.curls, saetze: [[15, 10]] }]);
  kraft(state, '2026-10-29', [{ akt: a.curls, saetze: [[15, 12]] }, { akt: a.bank, saetze: [[60, 10]] }]);
  // Zählen nicht: offen, übersprungen, nicht abgehakt.
  kraft(state, '2026-11-02', [{ akt: a.bank, saetze: [[200, 1]] }], { abgeschlossen: false });
  kraft(state, '2026-11-03', [{ akt: a.bank, saetze: [[200, 1]] }], { uebersprungen: true });
  kraft(state, '2026-11-04', [{ akt: a.bank, saetze: [[200, 1]], erledigt: false }, { akt: a.curls, saetze: [[15, 12]] }]);
  tour(state, '2026-07-04', a.rad, 'rad', { distanz: 42000 });
  tour(state, '2026-07-11', a.rad, 'rad', { distanz: 30500 });
  tour(state, '2026-08-01', a.schwimm, 'schwimmen', { bahnen: 40 });
  setzeMessung(state, '2026-06-01', { gewicht: 96.4 });
  setzeMessung(state, '2026-12-01', { gewicht: 93.1 });
  setzeMessung(state, '2025-12-01', { gewicht: 99 });                            // Vorjahr
  return { state, a };
}

// ------------------------------------------------------------
// Saison & automatisches Öffnen
// ------------------------------------------------------------

test('Rückblick: Saison ist Dezember (dieses Jahr) und Januar (letztes Jahr)', () => {
  assert.equal(rueckblickJahrFuer('2026-12-01'), 2026);
  assert.equal(rueckblickJahrFuer('2026-12-31'), 2026);
  assert.equal(rueckblickJahrFuer('2027-01-01'), 2026);
  assert.equal(rueckblickJahrFuer('2027-01-31'), 2026);
  for (const tag of ['2027-02-01', '2026-06-15', '2026-11-30']) assert.equal(rueckblickJahrFuer(tag), null, tag);
});

test('Rückblick: öffnet sich genau einmal von selbst — und nur mit Daten', () => {
  const { state } = manuelsJahr();
  assert.equal(sollRueckblickAutomatischOeffnen(state, '2026-12-03'), 2026);
  assert.equal(sollRueckblickAutomatischOeffnen(state, '2026-11-30'), null, 'außerhalb der Saison nie');
  merkeRueckblickGesehen(state, 2026);
  assert.equal(sollRueckblickAutomatischOeffnen(state, '2026-12-04'), null, 'gesehen → nicht nochmal');
  assert.equal(sollRueckblickAutomatischOeffnen(state, '2027-01-05'), null, 'auch nicht im Januar');
  merkeRueckblickGesehen(state, 2026);
  assert.deepEqual(state.einstellungen.rueckblickGesehen, [2026], 'kein doppelter Eintrag');

  const leer = leererZustand();
  assert.equal(hatRueckblickDaten(leer, 2026), false);
  assert.equal(sollRueckblickAutomatischOeffnen(leer, '2026-12-03'), null, 'nichts zu zeigen → nichts öffnen');
  leer.einstellungen.rueckblickGesehen = 'kaputt';
  assert.equal(sollRueckblickAutomatischOeffnen(leer, '2026-12-03'), null, 'Unsinn im Speicher stört nicht');
});

// ------------------------------------------------------------
// Dieselben Zahlen wie der Rest der App
// ------------------------------------------------------------

test('Rückblick: aktive Tage, Volumen und Touren wie im Dashboard', () => {
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  const u = zeitraumUebersicht(state, 'jahr', '2026-06-15');
  assert.equal(r.aktiveTage, u.aktiveTage);
  assert.equal(r.volumen, u.module.find(m => m.modul === 'kraft').kennzahlen.volumen);
  assert.equal(r.kraftEinheiten, 9, 'offene (02.11.) und übersprungene (03.11.) zählen nicht');
  assert.equal(r.aktiveTage, 12, '9 Krafttage + 3 Tourentage');
  assert.deepEqual(r.touren.map(t => [t.modul, t.anzahl, t.distanz, t.bahnen]),
    [['rad', 2, 72500, 0], ['schwimmen', 1, 0, 40]]);
  assert.equal(r.datenAb, '2026-06-02', 'Vorjahr zählt nicht');
});

test('Rückblick: Rekorde zählen wie 🏆 auf der Teilen-Karte', () => {
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  let gewicht = 0, wdh = 0;
  for (const s of state.sessions) {
    if (!s.abgeschlossen || s.uebersprungen || !s.datum.startsWith('2026')) continue;
    for (const h of sessionHighlights(state, s)) {
      if (h.art === 'pr-gewicht') gewicht++;
      if (h.art === 'pr-wdh') wdh++;
    }
  }
  assert.deepEqual([r.rekordeGewicht, r.rekordeWdh], [gewicht, wdh]);
  assert.equal(r.rekorde, gewicht + wdh);
  // Bank 92,5 ist KEIN Rekord: 90 kg aus dem Vorjahr zählen als Bestwert mit.
  assert.ok(r.rekordeGewicht > 0 && r.rekordeWdh > 0, 'beide Arten kommen vor');
});

test('Rückblick: Lieblingsübung zählt, was wirklich gemacht wurde', () => {
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  const n = Object.fromEntries(r.topUebungen.map(u => [u.name, u.anzahl]));
  assert.equal(r.topUebungen[0].name, 'Bizeps-Curls');
  assert.equal(n['Bizeps-Curls'], 8);
  assert.equal(n['Bankdrücken'], 5, 'am 16.06. auf KH-Bank ausgewichen, am 04.11. nicht abgehakt');
  assert.equal(n['KH-Bank'], 1);
  assert.equal(n['Laufband'], undefined, 'Cardio ist keine Lieblingsübung');
  assert.equal(n['Radtour'], undefined, 'Touren sind keine Übungen');
});

test('Rückblick: Zuwachs vergleicht mit dem BESTEN Gewicht, nicht dem letzten', () => {
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  // Bank: erstes Top 70 (Aufwärmsatz 40 zählt nicht), bestes 92,5 → +22,5.
  // Nach der Krankheit 60 kg — das darf den Fortschritt nicht auffressen.
  assert.deepEqual([r.zuwachs.name, r.zuwachs.von, r.zuwachs.bis, r.zuwachs.plus],
    ['Bankdrücken', 70, 92.5, 22.5]);
});

test('Rückblick: Monat, Serie, Pause, Körpergewicht', () => {
  const { state } = manuelsJahr();
  state.streak = { tage: 3, bis: '2026-12-30', laengste: { 2025: 99, 2026: 23 } };
  const r = jahresRueckblick(state, 2026, '2026-12-31');
  assert.equal(r.staerksterMonat.name, 'Juni');
  assert.equal(r.laengsteSerie, 23, 'die längste TÄGLICHE Streak des Jahres, nicht die des Vorjahrs');
  assert.match(karteInhalt(r, 'serie'), /23<span class="rb-einheit">Tage/);
  assert.ok(rueckblickTeilenDaten(r).zeilen.some(z => z.label === 'Längste Serie' && z.wert === '23 Tage'));
  assert.equal(r.laengstePause, 43, '02.09. → 15.10.');
  assert.deepEqual(r.koerper, { von: 96.4, bis: 93.1, diff: -3.3 });
  assert.equal(r.typ, 'comeback');
});

test('Rückblick: Trainings-Typ — feste Regeln, feste Reihenfolge', () => {
  const basis = { laengstePause: 0, aktiveTageNachPause: 0, rekorde: 0, wochenSerie: 0, aktiveModule: 1 };
  assert.equal(trainingsTyp(basis), 'eisen');
  assert.equal(trainingsTyp({ ...basis, aktiveModule: 2 }), 'allrounder');
  assert.equal(trainingsTyp({ ...basis, aktiveModule: 2, wochenSerie: 8 }), 'konstante');
  assert.equal(trainingsTyp({ ...basis, wochenSerie: 8, rekorde: 12 }), 'rekordjaeger');
  assert.equal(trainingsTyp({ ...basis, rekorde: 12, laengstePause: 21, aktiveTageNachPause: 3 }), 'comeback');
  assert.equal(trainingsTyp({ ...basis, laengstePause: 40, aktiveTageNachPause: 2 }), 'eisen',
    'Pause ohne Rückkehr ist kein Comeback');
});

// ------------------------------------------------------------
// Ansicht
// ------------------------------------------------------------

test('Rückblick-Ansicht: alle Karten bei vollem Jahr, nichts undefiniert', async () => {
  const { state } = manuelsJahr();
  state.streak = { tage: 3, bis: '2026-12-30', laengste: { 2026: 23 } };
  const r = jahresRueckblick(state, 2026, '2026-12-31');
  const karten = rueckblickKarten(r);
  assert.deepEqual(karten, ['intro', 'tage', 'volumen', 'quiz', 'zuwachs', 'rekorde', 'monat',
    'serie', 'touren', 'koerper', 'typ', 'outro']);

  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const klassen = new Set();
  karten.forEach((typ, i) => {
    for (const antwort of [null, 0, -1]) {
      const html = rueckblickHtml(r, i, { quizAntwort: antwort });
      assert.doesNotMatch(html, /undefined|NaN|\[object/, `${typ}: ${html}`);
      assert.match(html, new RegExp(`data-karte="${typ}"`));
      for (const t of html.matchAll(/class="([^"]*)"/g)) t[1].split(/\s+/).filter(Boolean).forEach(k => klassen.add(k));
    }
  });
  const ohneRegel = [...klassen].filter(k => !new RegExp(`\\.${k}(?![\\w-])`).test(css));
  assert.deepEqual(ohneRegel, [], 'Klassen ohne CSS-Regel');
  assert.match(karteInhalt(r, 'intro'), /beginnen im Juni/, 'ehrlich: erst seit Juni');
  assert.match(karteInhalt(r, 'touren'), /72,5 km/);
  assert.match(karteInhalt(r, 'touren'), /40 Bahnen/);
  assert.match(karteInhalt(r, 'typ'), /Das Comeback/);
});

test('Rückblick-Ansicht: ohne Daten nur das Nötigste, kein „0 km"', () => {
  const { state, a } = welt();
  tour(state, '2026-07-04', a.rad, 'rad', { distanz: 12000 });
  const r = jahresRueckblick(state, 2026);
  assert.deepEqual(rueckblickKarten(r), ['intro', 'tage', 'touren', 'typ', 'outro']);
  assert.doesNotMatch(rueckblickHtml(r, 4), /Rekord/, 'ohne Kraft keine Rekord-Zahl im Abschluss');
});

test('Rückblick-Quiz: Antworten alphabetisch, Auflösung richtig, Namen escaped', () => {
  const { state, a } = manuelsJahr();
  a.curls.name = '<b>Curls</b>';
  const r = jahresRueckblick(state, 2026);
  const optionen = quizOptionen(r);
  assert.equal(optionen.length, 3);
  const namen = optionen.map(u => u.name);
  assert.deepEqual(namen, [...namen].sort((x, y) => x.localeCompare(y, 'de')));

  const offen = karteInhalt(r, 'quiz', { quizAntwort: null });
  assert.equal((offen.match(/data-action="rb.quiz"/g) ?? []).length, 3);
  assert.doesNotMatch(offen, /<b>Curls/);
  assert.match(offen, /&lt;b&gt;Curls/);

  const iRichtig = optionen.findIndex(u => u.id === r.topUebungen[0].id);
  assert.match(karteInhalt(r, 'quiz', { quizAntwort: iRichtig }), /Richtig!/);
  const iFalsch = (iRichtig + 1) % 3;
  const falsch = karteInhalt(r, 'quiz', { quizAntwort: iFalsch });
  assert.doesNotMatch(falsch, /Richtig!/);
  assert.match(falsch, /rb-option falsch/);
  assert.match(falsch, /rb-option richtig/);
  assert.match(karteInhalt(r, 'quiz', { quizAntwort: -1 }), /8 Mal trainiert/, 'Auflösung ohne Tipp');
});

test('Rückblick: Teilen-Bild bekommt höchstens 4 Kacheln und 5 Zeilen', () => {
  const { state } = manuelsJahr();
  const d = rueckblickTeilenDaten(jahresRueckblick(state, 2026));
  assert.equal(d.jahr, 2026);
  assert.deepEqual(d.kacheln.map(k => k.label), ['aktive Tage', 'Krafteinheiten', 'bewegt', 'Rekorde']);
  assert.ok(d.zeilen.length <= 5);
  assert.equal(d.zeilen[0].wert, 'Bizeps-Curls');
  assert.deepEqual(d.typ, { emoji: '🔁', name: 'Das Comeback' });
});

test('Daten-Seite: Rückblick jederzeit öffnen — wenn es etwas gibt', () => {
  const { state } = manuelsJahr();
  assert.match(datenHtml(state, '2026-12-03'), /data-action="rb.oeffnen" data-jahr="2026"/);
  assert.match(datenHtml(state, '2027-01-10'), /data-jahr="2026"/, 'im Januar das Vorjahr');
  assert.match(datenHtml(state, '2026-08-01'), /data-jahr="2026"/, 'außerhalb der Saison: laufendes Jahr');
  assert.doesNotMatch(datenHtml(leererZustand(), '2026-12-03'), /rb.oeffnen/);
});

test('Rückblick: zwei Rekord-Sätze an einem Tag sind EIN Rekord', () => {
  // Wie auf der Teilen-Karte: pro Übung und Tag höchstens ein 🏆 —
  // sonst hätte jemand, der seinen Rekord dreimal wiederholt, drei Rekorde.
  const { state, a } = welt();
  kraft(state, '2026-03-02', [{ akt: a.bank, saetze: [[80, 8]] }]);
  kraft(state, '2026-03-09', [{ akt: a.bank, saetze: [[85, 5], [85, 5], [85, 4]] }]);
  kraft(state, '2026-03-16', [{ akt: a.bank, saetze: [[85, 6], [85, 7]] }]);
  const r = jahresRueckblick(state, 2026);
  assert.deepEqual([r.rekordeGewicht, r.rekordeWdh, r.rekorde], [1, 1, 2]);
});

test('Rekorde: dieselbe Übung zweimal in einer Einheit ist EIN Rekord — Rückblick und Teilen-Karte', () => {
  // Fund aus dem externen Review: „+ Übung hinzufügen" lässt eine Übung
  // doppelt zu. Bankdrücken 85 und 90 am selben Tag waren zwei Rekorde —
  // im Rückblick UND auf der Teilen-Karte („🏆 Bankdrücken" zweimal).
  const { state, a } = welt();
  kraft(state, '2026-03-02', [{ akt: a.bank, saetze: [[80, 8]] }]);
  const mi = kraft(state, '2026-03-04', [{ akt: a.bank, saetze: [[85, 5]] }, { akt: a.curls, saetze: [[20, 10]] },
    { akt: a.bank, saetze: [[90, 3]] }]);
  const r = jahresRueckblick(state, 2026);
  assert.deepEqual([r.rekordeGewicht, r.rekordeWdh], [1, 0]);
  assert.equal(r.topUebungen.find(u => u.name === 'Bankdrücken').anzahl, 2, 'zwei Tage, nicht drei Segmente');

  const hl = sessionHighlights(state, mi).filter(h => h.name === 'Bankdrücken');
  assert.deepEqual(hl.map(h => h.art), ['pr-gewicht'], 'Teilen-Karte: einmal Bankdrücken');
});

test('Rekorde: Gewicht schlägt Wdh, auch über zwei Segmente derselben Übung', () => {
  const { state, a } = welt();
  kraft(state, '2026-03-02', [{ akt: a.bank, saetze: [[80, 8]] }]);
  // Erstes Segment: Wdh-Rekord (80×9), zweites: Gewichts-Rekord (82,5×5).
  const mi = kraft(state, '2026-03-04', [{ akt: a.bank, saetze: [[80, 9]] }, { akt: a.bank, saetze: [[82.5, 5]] }]);
  const r = jahresRueckblick(state, 2026);
  assert.deepEqual([r.rekordeGewicht, r.rekordeWdh], [1, 0]);
  assert.deepEqual(sessionHighlights(state, mi).map(h => h.art), ['pr-gewicht']);
});

test('Rekorde: zwei Einheiten am selben Tag (alte Daten) zählen auch nur einmal', () => {
  // Die App lässt das heute nicht mehr zu (eine Kraft-Einheit pro Tag), aber
  // übernommene Daten aus der alten App könnten es enthalten.
  const { state, a } = welt();
  kraft(state, '2026-03-02', [{ akt: a.bank, saetze: [[80, 8]] }]);
  kraft(state, '2026-03-04', [{ akt: a.bank, saetze: [[85, 5]] }]);
  kraft(state, '2026-03-04', [{ akt: a.bank, saetze: [[87.5, 3]] }]);
  assert.equal(jahresRueckblick(state, 2026).rekordeGewicht, 1);
});

test('Trainings-Typ: wer nur Rad fährt, ist kein „Eisenbieger"', () => {
  // Fund aus dem externen Review.
  const { state, a } = welt();
  for (const tag of ['2026-06-06', '2026-07-04', '2026-08-01']) tour(state, tag, a.rad, 'rad', { distanz: 40000 });
  const r = jahresRueckblick(state, 2026);
  assert.equal(r.kraftEinheiten, 0);
  assert.equal(r.typ, 'ausdauer');
  assert.match(karteInhalt(r, 'typ'), /Der Ausdauernde/);
  assert.equal(trainingsTyp({ laengstePause: 0, aktiveTageNachPause: 0, rekorde: 0, wochenSerie: 0,
    aktiveModule: 1, kraftEinheiten: 0 }), 'ausdauer');
  // Der Allrounder verspricht keine Hantel mehr — er kann auch Rad + Schwimmen sein.
  assert.doesNotMatch(TRAININGS_TYPEN.allrounder.text, /Hantel/);
});

test('Quiz: bei Gleichstand ist jede gleich häufige Übung richtig', () => {
  // Fund aus dem externen Review: Latzug und Bankdrücken je 2×, alphabetisch
  // stand Bankdrücken vorn — wer Latzug tippte, bekam „falsch".
  const { state, a } = welt();
  kraft(state, '2026-03-02', [{ akt: a.latzug, saetze: [[50, 10]] }, { akt: a.bank, saetze: [[80, 8]] }]);
  kraft(state, '2026-03-04', [{ akt: a.latzug, saetze: [[50, 10]] }, { akt: a.bank, saetze: [[80, 8]] }, { akt: a.curls, saetze: [[15, 10]] }]);
  const r = jahresRueckblick(state, 2026);
  assert.deepEqual(lieblingsUebungen(r).map(u => u.name).sort(), ['Bankdrücken', 'Latzug']);
  const optionen = quizOptionen(r);
  for (const name of ['Bankdrücken', 'Latzug']) {
    const html = karteInhalt(r, 'quiz', { quizAntwort: optionen.findIndex(u => u.name === name) });
    assert.match(html, /Richtig!/, name);
    assert.equal((html.match(/rb-option richtig/g) ?? []).length, 2, 'beide markiert');
    assert.match(html, /Gleichstand/);
    assert.match(html, /je 2 Mal/);
  }
  const curls = karteInhalt(r, 'quiz', { quizAntwort: optionen.findIndex(u => u.name === 'Bizeps-Curls') });
  assert.doesNotMatch(curls, /Richtig!/);
  assert.match(curls, /rb-option falsch/);
  assert.match(karteInhalt(r, 'lieblingsuebung'), /Lieblingsübungen/);
  assert.deepEqual(rueckblickTeilenDaten(r).zeilen.find(z => z.label === 'Lieblingsübung'),
    { label: 'Lieblingsübung', wert: lieblingsUebungen(r)[0].name, zusatz: '+1' });
});

test('Quiz: ohne Gleichstand bleibt es bei einer richtigen Antwort', () => {
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  assert.equal(lieblingsUebungen(r).length, 1);
  assert.equal((karteInhalt(r, 'quiz', { quizAntwort: -1 }).match(/rb-option richtig/g) ?? []).length, 1);
});

test('Daten-Seite: jedes Jahr mit Daten bleibt erreichbar — auch nach der Saison', () => {
  // Fund aus dem externen Review: Ab Februar war das Vorjahr weg.
  const { state, a } = manuelsJahr();
  assert.deepEqual(rueckblickJahre(state), [2026, 2025]);
  const sommer = datenHtml(state, '2027-07-01');
  assert.match(sommer, /data-jahr="2026"/, 'im nächsten Sommer noch da');
  kraft(state, '2027-03-01', [{ akt: a.bank, saetze: [[80, 8]] }]);
  kraft(state, '2024-05-01', [{ akt: a.bank, saetze: [[50, 8]] }], { abgeschlossen: false });
  assert.deepEqual(rueckblickJahre(state), [2027, 2026, 2025], 'neuestes zuerst, nur wertbare Einheiten');
  const html = datenHtml(state, '2027-07-01');
  assert.deepEqual([...html.matchAll(/data-jahr="(\d+)"/g)].map(m => m[1]), ['2027', '2026', '2025']);
  assert.match(html, /Rückblick 2027 \(bis heute\)/, 'laufendes Jahr ist noch nicht vorbei');
  assert.doesNotMatch(datenHtml(state, '2027-12-03'), /bis heute/, 'im Dezember ist es „das Jahr"');
});

test('Teilen-Bild: passeText verkleinert erst, kürzt dann — nach gemessener Breite', () => {
  // Attrappe: jedes Zeichen ist 0,6 × Schriftgröße breit, „W" doppelt so breit.
  const x = { font: '', measureText(t) {
    const g = Number(this.font.match(/(\d+)px/)[1]);
    return { width: [...t].reduce((s, z) => s + (z === 'W' ? 1.2 : 0.6) * g, 0) };
  } };
  const opt = { gewicht: 600, groesse: 14, minGroesse: 11, familie: 'Sora' };
  assert.equal(passeText(x, 'Latzug', 100, opt), 'Latzug');
  assert.match(x.font, /14px/, 'passt: volle Größe');
  assert.equal(passeText(x, 'abcdefghijklm', 100, opt), 'abcdefghijklm', '13 Zeichen: 109px bei 14 → passt bei 12');
  assert.match(x.font, /12px/);
  const lang = passeText(x, 'Nackenheben mit gestreckten Armen', 100, opt);
  assert.match(x.font, /11px/, 'erst bis zur Mindestgröße verkleinert');
  assert.ok(lang.endsWith('…') && !/\s…$/.test(lang), lang);
  assert.ok(x.measureText(lang).width <= 100);
  assert.equal(passeText(x, 'abcdefghijklm uvwxyz', 100, opt), 'abcdefghijklm…', 'kein Leerzeichen vor …');
  // Ein geschütztes Ende bleibt stehen, gekürzt wird nur davor.
  const mitEnde = passeText(x, 'Nackenheben mit gestreckten Armen', 100, { ...opt, ende: ' +2' });
  assert.ok(mitEnde.endsWith('… +2'), mitEnde);
  assert.ok(x.measureText(mitEnde).width <= 100);
  assert.equal(passeText(x, 'Latzug', 100, { ...opt, ende: ' +2' }), 'Latzug +2');
  // Breite zählt, nicht Zeichen: gleich viele „W" passen schlechter als „i".
  assert.equal(passeText(x, 'iiiiiiiiiiiiii', 100, opt), 'iiiiiiiiiiiiii');
  assert.ok(passeText(x, 'WWWWWWWWWWWWWW', 100, opt).endsWith('…'));
});

test('Lieblingsübungen: Gleichstand mit mehr als drei — keine geht verloren', () => {
  // Fund aus dem zweiten Review: Die Liste hörte nach drei auf, auch auf
  // Karte und Teilen-Bild. Mit festem Plan sind fünf gleich häufige normal.
  const { state } = welt();
  const namen = ['Ruder', 'Dips', 'Kniebeuge', 'Klimmzug', 'Schulterdrücken'];
  const akt = namen.map(name => addAktivitaet(state, { name, kategorie: 'kraft', messwerte: ['gewicht', 'wdh'] }));
  for (const tag of ['2026-03-02', '2026-03-04']) kraft(state, tag, akt.map(a => ({ akt: a, saetze: [[40, 8]] })));
  const r = jahresRueckblick(state, 2026);
  assert.equal(lieblingsUebungen(r).length, 5, 'alle fünf');
  assert.equal(quizOptionen(r).length, 3, 'das Quiz bietet trotzdem drei an');
  const quiz = karteInhalt(r, 'quiz', { quizAntwort: 0 });
  assert.match(quiz, /Richtig!/);
  assert.equal((quiz.match(/rb-option richtig/g) ?? []).length, 3);
  assert.match(quiz, /und 2 weitere – je 2 Mal/);
  assert.match(karteInhalt(r, 'lieblingsuebung'), /und 2 weitere/);
  assert.equal(rueckblickTeilenDaten(r).zeilen.find(z => z.label === 'Lieblingsübung').zusatz, '+4');
});

test('Quiz: wertet über die ID aus — gleichnamige Übungen verwechselt es nicht', () => {
  // Fund aus dem zweiten Review: Die Bibliothek erzwingt keine eindeutigen
  // Namen. Ein zweites „Bankdrücken" (seltener gemacht) war „richtig".
  const { state, a } = welt();
  const zweite = addAktivitaet(state, { name: 'Bankdrücken', kategorie: 'kraft', messwerte: ['gewicht', 'wdh'] });
  for (const tag of ['2026-03-02', '2026-03-04', '2026-03-06']) kraft(state, tag, [{ akt: a.bank, saetze: [[80, 8]] }]);
  kraft(state, '2026-03-02', [{ akt: zweite, saetze: [[30, 8]] }, { akt: a.curls, saetze: [[15, 10]] }]);
  const r = jahresRueckblick(state, 2026);
  const optionen = quizOptionen(r);
  const iFalsch = optionen.findIndex(u => u.id === zweite.id);
  const iRichtig = optionen.findIndex(u => u.id === a.bank.id);
  assert.ok(iFalsch >= 0 && iRichtig >= 0 && iFalsch !== iRichtig);
  const html = karteInhalt(r, 'quiz', { quizAntwort: iFalsch });
  assert.doesNotMatch(html, /Richtig!/);
  assert.equal((html.match(/rb-option richtig/g) ?? []).length, 1, 'nur das echte Bankdrücken');
  assert.match(karteInhalt(r, 'quiz', { quizAntwort: iRichtig }), /Richtig!/);
});

test('Teilen-Bild: Zahlen hinter langen Namen sind geschützt (zusatz)', () => {
  // Ohne „zusatz" kürzte das Bild bei „Nackenheben mit gestreckten Armen +12,5 kg"
  // ausgerechnet die Zahl weg.
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  const z = rueckblickTeilenDaten(r).zeilen.find(zl => zl.label === 'Größter Zuwachs');
  assert.equal(z.wert, r.zuwachs.name);
  assert.match(z.zusatz, /^\+[\d,]+ kg$/);
});

test('Overlay blendet nur beim Öffnen ein, nicht bei jedem Blättern', async () => {
  // Gemeldet mit Bildschirmaufnahme: Bei jedem Tippen schien kurz das
  // Dashboard durch. Das Overlay wird pro Karte neu gebaut — hing die
  // Einblende-Animation am Overlay selbst, lief sie jedes Mal von 0 los.
  const { state } = manuelsJahr();
  const r = jahresRueckblick(state, 2026);
  assert.match(rueckblickHtml(r, 0, { einblenden: true }), /class="rb-overlay ein"/);
  assert.match(rueckblickHtml(r, 3, {}), /class="rb-overlay"/);
  assert.match(rueckblickHtml(r, 3, { quizAntwort: 1 }), /class="rb-overlay"/);

  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../css/style.css', import.meta.url), 'utf8');
  const basis = css.match(/\.rb-overlay\{[^}]*\}/)[0];
  assert.doesNotMatch(basis, /animation/, 'keine Animation an .rb-overlay selbst');
  assert.match(css, /\.rb-overlay\.ein\{[^}]*animation:rbEin/);
});

test('Active Rest: zählt als aktiver Tag, aber nicht als Krafteinheit — Laufband ist keine Lieblingsübung', () => {
  // Gemeldet mit dem echten Jahr: 169 aktive Tage = 169 Krafteinheiten, weil
  // 61 Active-Rest-Tage (nur Laufband/Fahrrad im Kraft-Modul) mitzählten.
  // Lieblingsübung war „Laufband" (145×) — das Aufwärmen.
  const { state, a } = welt();
  const rad = addAktivitaet(state, { name: 'Fahrrad', kategorie: 'sonstiges', messwerte: ['dauer'] });
  for (const tag of ['2026-03-02', '2026-03-04']) {
    kraft(state, tag, [{ akt: a.lauf, saetze: [[null, 600]] }, { akt: a.bank, saetze: [[80, 8]] }]);
  }
  for (const tag of ['2026-03-03', '2026-03-05', '2026-03-07']) {
    kraft(state, tag, [{ akt: a.lauf, saetze: [[null, 1800]] }, { akt: rad, saetze: [[null, 1200]] }]);
  }
  tour(state, '2026-03-07', a.rad, 'rad', { distanz: 30000 });
  const r = jahresRueckblick(state, 2026);
  assert.equal(r.aktiveTage, 5, 'Active Rest ist ein aktiver Tag');
  assert.equal(r.kraftEinheiten, 2);
  assert.equal(r.activeRest, 3);
  assert.deepEqual(r.topUebungen.map(u => u.name), ['Bankdrücken'], 'Laufband (5×) und Fahrrad zählen nicht');
  assert.match(karteInhalt(r, 'tage'), /2 Krafteinheiten, 3 Active-Rest-Tage und 1 Tour\./);
  assert.equal(rueckblickTeilenDaten(r).kacheln.find(k => k.label === 'Krafteinheiten').wert, '2');
  assert.notEqual(r.typ, 'ausdauer', 'wer Kraft macht, ist kein Ausdauer-Typ');

  // Nur Active Rest im ganzen Jahr: kein Eisenbieger, keine Rekord-Karte.
  const nur = welt();
  kraft(nur.state, '2026-03-03', [{ akt: nur.a.lauf, saetze: [[null, 1800]] }]);
  const r2 = jahresRueckblick(nur.state, 2026);
  assert.deepEqual([r2.kraftEinheiten, r2.activeRest, r2.typ], [0, 1, 'ausdauer']);
  assert.ok(!rueckblickKarten(r2).includes('rekorde'));
  assert.ok(!rueckblickKarten(r2).includes('quiz'));
});
