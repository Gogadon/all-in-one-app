// tests/pausen.test.js — Urlaub, Studioschließung, Trainingspause:
// anlegen, bearbeiten, löschen, im Kalender zeigen, im Backup mitnehmen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installiereBrowserAttrappe } from './helpers/umgebung.js';

installiereBrowserAttrappe();

const { speicherePause, entfernePause, pauseAmTag, pausenImZeitraum, markiereAusfall, heuteIso,
  vorigerTag, naechsterTag } = await import('../js/core/model.js');
const { leererZustand, migriere, exportBackup, pruefeBackup } = await import('../js/core/storage.js');
const { monatsGitter, wochenStreifen, tagDetail } = await import('../js/kalender.js');
const { wochenUebersicht } = await import('../js/dashboard.js');
const { tagSheetHtml, kalenderMonatHtml, kalenderStreifenHtml, pausenZeitraum } = await import('../js/views/kalender-ansicht.js');

const WEIHNACHTEN = { von: '2026-12-21', bis: '2027-01-10', typ: 'urlaub', notiz: 'Skifahren' };

test('Pause: Einzeltag und Zeitraum, Grenzen inklusive, über den Jahreswechsel', () => {
  const s = leererZustand();
  speicherePause(s, { von: '2026-11-11', typ: 'pause' });
  assert.equal(pauseAmTag(s, '2026-11-11').typ, 'pause');
  assert.equal(pauseAmTag(s, '2026-11-12'), null);
  speicherePause(s, WEIHNACHTEN);
  for (const t of ['2026-12-21', '2026-12-31', '2027-01-01', '2027-01-10']) assert.equal(pauseAmTag(s, t)?.typ, 'urlaub', t);
  for (const t of ['2026-12-20', '2027-01-11']) assert.equal(pauseAmTag(s, t), null, t);
  assert.equal(pausenImZeitraum(s, '2027-01-01', '2027-02-01').length, 1, 'taucht auch im Januar auf');
});

test('Pause: vertauschte Grenzen drehen, Unsinn und Überschneidung ablehnen', () => {
  const s = leererZustand();
  const p = speicherePause(s, { von: '2026-08-10', bis: '2026-08-01', typ: 'studio' });
  assert.deepEqual([p.von, p.bis], ['2026-08-01', '2026-08-10']);
  assert.throws(() => speicherePause(s, { von: '2026-08-10', bis: '2026-08-12', typ: 'urlaub' }), /andere Pause/);
  assert.throws(() => speicherePause(s, { von: '', bis: '2026-08-12', typ: 'urlaub' }), /gültiges/);
  assert.throws(() => speicherePause(s, { von: '2026-02-30', typ: 'urlaub' }), /gültiges/);
  assert.throws(() => speicherePause(s, { von: '2026-09-01', bis: '2062-09-02', typ: 'urlaub' }), /Jahreszahl/);
  assert.throws(() => speicherePause(s, { von: '2026-09-01', typ: 'quatsch' }), /Unbekannte/);
  assert.equal(s.pausen.length, 1);
  speicherePause(s, { von: '2026-08-11', bis: '2026-08-12', typ: 'urlaub' });   // direkt anschließend geht
});

test('Pause: bearbeiten behält die ID, löschen entfernt den ganzen Zeitraum', () => {
  const s = leererZustand();
  const { id } = speicherePause(s, WEIHNACHTEN);
  speicherePause(s, { id, von: '2026-12-24', bis: '2026-12-25', typ: 'studio', notiz: '' });
  assert.equal(s.pausen.length, 1);
  assert.equal(s.pausen[0].id, id);
  assert.equal(pauseAmTag(s, '2026-12-23'), null);
  assert.equal(pauseAmTag(s, '2026-12-24').typ, 'studio');
  assert.equal(entfernePause(s, id), true);
  assert.equal(entfernePause(s, id), false);
  assert.throws(() => speicherePause(s, { id, ...WEIHNACHTEN }), /nicht mehr/);
});

test('Pause: Kalender kennt sie, Krankheit bleibt daneben bestehen, Statistik unberührt', () => {
  const s = leererZustand();
  speicherePause(s, WEIHNACHTEN);
  markiereAusfall(s, '2026-12-31');
  const zelle = monatsGitter(s, '2027-01-15', '2026-12-23').wochen.flat().find(z => z.iso === '2026-12-31');
  assert.deepEqual([zelle.pause, zelle.ausfall], ['urlaub', 'krank']);
  assert.ok(wochenStreifen(s, '2026-12-23', '2026-12-23').tage.every(z => z.pause === 'urlaub'));
  assert.equal(tagDetail(s, '2027-01-01').pause.notiz, 'Skifahren');
  assert.equal(wochenUebersicht(s, '2026-12-23').aktiveTage, 0);
});

test('Pause-Ansicht: Kalender, Liste, Formular; Notizen werden escaped', () => {
  const s = leererZustand();
  const heute = heuteIso();
  assert.match(tagSheetHtml(s, naechsterTag(heute)), /data-action="pause.neu"/, 'auch in der Zukunft planbar');
  const gestern = tagSheetHtml(s, vorigerTag(heute));
  assert.match(gestern, /schon abgeschlossen/);
  assert.doesNotMatch(tagSheetHtml(s, heute), /schon abgeschlossen/);

  const p = speicherePause(s, { ...WEIHNACHTEN, notiz: '<b>x</b>' });
  const monat = kalenderMonatHtml(s, '2026-12-01');
  assert.match(monat, /kal-zelle[^"]*pause urlaub"[^>]*aria-label="24\., Urlaub"/);
  assert.match(monat, /21\.12\.2026 – 10\.01\.2027/);
  assert.match(monat, new RegExp(`pause\\.bearbeiten" data-id="${p.id}"`));
  assert.doesNotMatch(monat, /<b>x<\/b>/);
  assert.match(tagSheetHtml(s, '2026-12-24'), /data-action="pause.weg"/);
  const form = tagSheetHtml(s, '2026-12-24', { pauseForm: { id: p.id, von: '2026-12-21', bis: '2027-01-10', typ: 'studio', notiz: '"' } });
  assert.match(form, /value="2027-01-10"/);
  assert.match(form, /chip aktiv"\s+data-action="pause.typ" data-typ="studio"/);
  assert.match(form, /&quot;/);
  assert.match(kalenderStreifenHtml(s), /Streak/);
  assert.equal(pausenZeitraum({ von: '2026-12-24', bis: '2026-12-25' }), '24.12. – 25.12.');
});

test('Backup: Pausen und Streak überstehen Export und Import unverändert', () => {
  const s = leererZustand();
  speicherePause(s, WEIHNACHTEN);
  s.streak = { tage: 25, bis: '2026-12-22', laengste: { 2026: 25 } };
  s.sessions.push({ id: 's1', datum: '2026-12-22', modul: 'kraft', abgeschlossen: true, segmente: [] });
  const r = pruefeBackup(exportBackup(s));
  assert.deepEqual(r.state, s);
  assert.equal(r.pausenVerworfen, 0);
});

test('Backup: ältere Stände ohne Pausen und Streak bleiben lesbar', () => {
  const sessions = [{ id: 's1', datum: '2026-01-01', segmente: [] }];
  for (const schema of [1, 2]) {
    const alt = { schema, bibliothek: [], sessions: structuredClone(sessions), ausfallTage: [{ id: 'a', datum: '2026-01-02', typ: 'krank' }] };
    const { state, ersetzt } = pruefeBackup(JSON.stringify({ daten: alt }));
    assert.deepEqual([state.pausen, state.streak, ersetzt], [[], null, []]);
    assert.deepEqual(state.sessions, sessions);
    assert.equal(state.ausfallTage.length, 1);
  }
  assert.deepEqual(migriere({ schema: 2, bibliothek: [], sessions: [] }).pausen, []);
});

test('Backup: kaputte Pausen fliegen raus und werden gemeldet', () => {
  const gut = { id: 'ok', von: '2026-12-24', bis: '2026-12-25', typ: 'studio', notiz: '' };
  const daten = { schema: 2, bibliothek: [], sessions: [], pausen: [gut, null, { ...gut, von: 'x' },
    { ...gut, von: '2026-12-31' }, { ...gut, typ: 'toString' }, { ...gut, id: undefined }] };
  const r = pruefeBackup(JSON.stringify(daten));
  assert.deepEqual(r.state.pausen, [gut]);
  assert.equal(r.pausenVerworfen, 5);
  assert.deepEqual(pruefeBackup(JSON.stringify({ ...daten, pausen: 'kaputt' })).state.pausen, []);
});
