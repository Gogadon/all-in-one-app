// tests/streak.test.js — die tägliche Streak: zählen, einfrieren, verlieren.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { neueSession, speicherePause, entfernePause, markiereAusfall, entferneAusfall, vorigerTag,
  naechsterTag } = await import('../js/core/model.js');
const { leererZustand, exportBackup, importBackup } = await import('../js/core/storage.js');
const { addAktivitaet } = await import('../js/core/library.js');
const { addEinheit, addAktivitaetZuEinheit, addZuZyklus, setzeRuhetag, setzeAnker } = await import('../js/core/plan.js');
const { schliesseTageAb, aktuelleStreak, laengsteStreakImJahr, tagesWirkung } = await import('../js/core/streak.js');

function einheit(state, datum, { modul = 'kraft', ausPlan = null, ...rest } = {}) {
  const s = Object.assign(neueSession({ datum, ausPlan }), { modul, abgeschlossen: true }, rest);
  state.sessions.push(s);
  return s;
}

/** Stand `tage`, alles bis einschließlich `bis` abgeschlossen. Ohne Plan. */
function mitStreak(tage, bis) {
  const s = leererZustand();
  s.streak = { tage, bis, laengste: {} };
  return s;
}

/** Zyklus Push → Pull → Rest, verankert: an `iso` ist Push dran. */
function mitPlan(state, iso) {
  const akt = addAktivitaet(state, { name: 'Bank', kategorie: 'kraft', messwerte: ['gewicht', 'wdh'] });
  const [push, pull, rest] = ['Push', 'Pull', 'Rest'].map(name => addEinheit(state, 'kraft', { name }));
  for (const e of [push, pull]) addAktivitaetZuEinheit(state, 'kraft', e.id, akt.id);
  setzeRuhetag(state, 'kraft', rest.id, true);
  for (const e of [push, pull, rest]) addZuZyklus(state, 'kraft', e.id);
  if (iso) setzeAnker(state, 'kraft', 0, iso);
  return { push, pull, rest };
}

/** Einen Tag erleben: App morgens öffnen (abschließen), dann evtl. handeln. */
function tag(state, iso, tun = () => {}) {
  schliesseTageAb(state, iso);
  tun(iso);
  return aktuelleStreak(state, iso);
}

test('Beispiel aus der Anforderung: 25, zwei Tage geschlossen, dann 26', () => {
  const s = mitStreak(25, '2026-12-23');
  speicherePause(s, { von: '2026-12-24', bis: '2026-12-25', typ: 'studio' });
  assert.deepEqual(tag(s, '2026-12-24'), { tage: 25, heute: 'pause' });
  assert.deepEqual(tag(s, '2026-12-25'), { tage: 25, heute: 'pause' });
  assert.deepEqual(tag(s, '2026-12-26'), { tage: 25, heute: 'offen' });
  assert.deepEqual(tag(s, '2026-12-26', d => einheit(s, d)), { tage: 26, heute: 'training' });
  assert.equal(tag(s, '2026-12-27').tage, 26);
});

test('Mehrwöchige Pause über den Jahreswechsel, App zwischendurch nie geöffnet', () => {
  for (const typ of ['urlaub', 'studio', 'pause']) {
    const s = mitStreak(25, '2026-12-20');
    speicherePause(s, { von: '2026-12-21', bis: '2027-01-10', typ });
    assert.equal(tag(s, '2027-01-11').tage, 25, typ);
    assert.equal(tag(s, '2027-01-11', d => einheit(s, d)).tage, 26);
    assert.equal(s.streak.bis, '2027-01-10');
    assert.equal(laengsteStreakImJahr(s, 2027, '2027-01-11'), 26, 'voller Stand zählt im neuen Jahr');
    assert.equal(laengsteStreakImJahr(s, 2026, '2027-01-11'), 0, 'eingefrorene Tage sind kein neuer Bestwert');
  }
});

test('Jahreswechsel ohne Pause: Silvester und Neujahr trainiert', () => {
  const s = mitStreak(10, '2026-12-30');
  tag(s, '2026-12-31', d => einheit(s, d));
  assert.equal(tag(s, '2027-01-01', d => einheit(s, d)).tage, 12);
  assert.equal(laengsteStreakImJahr(s, 2026, '2027-01-01'), 11);
});

test('Unentschuldigt verpasst: erst am nächsten Tag weg, dann ab 1', () => {
  const s = mitStreak(25, '2026-06-01');
  assert.deepEqual(tag(s, '2026-06-02'), { tage: 25, heute: 'offen' });
  assert.equal(tag(s, '2026-06-03').tage, 0);
  assert.equal(tag(s, '2026-06-03', d => einheit(s, d)).tage, 1);
});

test('Nach der Pause verpasst: die Pause schützt nur ihre eigenen Tage', () => {
  const s = mitStreak(25, '2026-06-01');
  speicherePause(s, { von: '2026-06-02', typ: 'urlaub' });
  assert.equal(tag(s, '2026-06-04').tage, 0);
});

test('Nicht rettbar: Pause, Krankmeldung und Tour kommen am Folgetag zu spät', () => {
  const nachtraege = [
    s => speicherePause(s, { von: '2026-06-02', bis: '2026-06-02', typ: 'urlaub' }),
    s => markiereAusfall(s, '2026-06-02'),
    s => einheit(s, '2026-06-02', { modul: 'rad' }),
  ];
  for (const nachtragen of nachtraege) {
    const s = mitStreak(25, '2026-06-01');
    assert.equal(tag(s, '2026-06-03', () => nachtragen(s)).tage, 0);
    assert.equal(tag(importBackup(exportBackup(s)), '2026-06-03').tage, 0, 'auch nicht über Export und Import');
  }
});

test('Abgeschlossene Tage bleiben: alte Pause löschen oder kürzen kostet nichts', () => {
  const s = mitStreak(25, '2026-06-01');
  const p = speicherePause(s, { von: '2026-06-02', bis: '2026-06-10', typ: 'urlaub' });
  markiereAusfall(s, '2026-06-02');
  tag(s, '2026-06-05');
  entferneAusfall(s, '2026-06-02');
  entfernePause(s, p.id);
  assert.deepEqual(aktuelleStreak(s, '2026-06-05'), { tage: 25, heute: 'offen' });
  assert.equal(tag(s, '2026-06-06').tage, 0, 'ab dem Löschen gilt wieder die normale Regel');
});

test('Laufende Pause verlängern wirkt ab heute', () => {
  const s = mitStreak(25, '2026-06-01');
  const p = speicherePause(s, { von: '2026-06-02', bis: '2026-06-03', typ: 'urlaub' });
  tag(s, '2026-06-03', () => speicherePause(s, { ...p, bis: '2026-06-05' }));
  assert.equal(tag(s, '2026-06-06').tage, 25);
});

test('Krankheit friert ein; Training trotz Pause zählt, aber nur einmal am Tag', () => {
  const s = mitStreak(5, '2026-06-01');
  assert.deepEqual(tag(s, '2026-06-02', d => markiereAusfall(s, d)), { tage: 5, heute: 'pause' });
  speicherePause(s, { von: '2026-06-03', typ: 'urlaub' });
  tag(s, '2026-06-03', d => { einheit(s, d, { modul: 'wandern' }); einheit(s, d, { modul: 'schwimmen' }); });
  assert.equal(tag(s, '2026-06-04').tage, 6);
});

test('Plan: Restday zählt +1, startet aber nichts und zählt in der Pause nicht', () => {
  const s = mitStreak(25, '2026-06-01');
  const { push, pull } = mitPlan(s, '2026-06-02');
  tag(s, '2026-06-02', d => einheit(s, d, { ausPlan: push.id }));
  tag(s, '2026-06-03', d => einheit(s, d, { ausPlan: pull.id }));
  assert.deepEqual(tag(s, '2026-06-04'), { tage: 28, heute: 'rest' });
  assert.deepEqual(tag(s, '2026-06-05'), { tage: 28, heute: 'offen' });

  const p = structuredClone(s);
  p.streak = { tage: 27, bis: '2026-06-03', laengste: {} };
  speicherePause(p, { von: '2026-06-04', typ: 'studio' });
  assert.deepEqual(tag(p, '2026-06-04'), { tage: 27, heute: 'pause' });

  const n = structuredClone(s);
  n.streak = { tage: 0, bis: '2026-06-03', laengste: {} };
  assert.deepEqual(tag(n, '2026-06-04'), { tage: 0, heute: 'rest' });
});

test('Plan: Radtour rettet den Krafttag, Überspringen nicht', () => {
  const s = mitStreak(25, '2026-06-01');
  mitPlan(s, '2026-06-02');
  tag(s, '2026-06-02', d => einheit(s, d, { modul: 'rad' }));
  assert.equal(tag(s, '2026-06-03').tage, 26);
  // Zwei Skips landen auf dem Restday — der Tag bleibt trotzdem verpasst.
  tag(s, '2026-06-03', d => { einheit(s, d, { uebersprungen: true }); einheit(s, d, { uebersprungen: true }); });
  assert.equal(tagesWirkung(s, '2026-06-03'), 'fehlt');
  assert.equal(tag(s, '2026-06-04').tage, 0);
});

test('Offene Einheit zählt erst nach dem Abschließen', () => {
  const s = mitStreak(3, '2026-06-01');
  const e = einheit(s, '2026-06-02', { abgeschlossen: false });
  assert.deepEqual(tag(s, '2026-06-02'), { tage: 3, heute: 'offen' });
  e.abgeschlossen = true;
  assert.equal(tag(s, '2026-06-02').tage, 4);
});

test('Erstberechnung aus dem Verlauf: Restdays vor dem Anker, Krankheit, Bestwert', () => {
  const s = leererZustand();
  const { push, pull } = mitPlan(s, null);       // kein Anker: alte Position unbekannt
  einheit(s, '2026-06-01', { ausPlan: push.id });
  einheit(s, '2026-06-02', { ausPlan: pull.id });  // 03.06. = Restday
  einheit(s, '2026-06-04', { ausPlan: push.id });
  markiereAusfall(s, '2026-06-05');
  einheit(s, '2026-06-06', { ausPlan: pull.id });  // 07.06. = Restday, 08.06. verpasst
  einheit(s, '2026-06-09', { ausPlan: push.id });
  const vorher = structuredClone([s.sessions, s.plaene]);
  assert.equal(aktuelleStreak(s, '2026-06-10').tage, 1);
  assert.equal(s.streak, null, 'Abfragen schreibt nichts');
  assert.equal(schliesseTageAb(s, '2026-06-10'), true);
  assert.deepEqual(s.streak, { tage: 1, bis: '2026-06-09', laengste: { 2026: 6 } });
  assert.equal(schliesseTageAb(s, '2026-06-10'), false, 'zweimal am Tag passiert nichts');
  assert.deepEqual([s.sessions, s.plaene], vorher, 'Verlauf und Plan bleiben unberührt');
});

test('Leerer Zustand, kaputter Stand und zurückgestellte Uhr', () => {
  const leer = leererZustand();
  assert.deepEqual(tag(leer, '2026-06-02'), { tage: 0, heute: 'offen' });
  for (const kaputt of [{}, 'x', { tage: -1, bis: '2026-06-01', laengste: {} },
    { tage: 5, bis: '2099-01-01', laengste: {} }, { tage: 5, bis: '2026-06-01', laengste: null }]) {
    const s = leererZustand();
    s.streak = kaputt;
    einheit(s, '2026-06-01');
    assert.equal(tag(s, '2026-06-02').tage, 1);
  }
  const west = mitStreak(5, '2026-06-02');       // Flug nach Westen: heute ist schon abgeschlossen
  einheit(west, '2026-06-02');
  assert.equal(tag(west, '2026-06-02').tage, 5, 'nicht doppelt zählen');
});

test('Datums-Helfer: vorigerTag ist die Umkehrung von naechsterTag', () => {
  for (const t of ['2027-01-01', '2028-03-01', '2026-03-30', '2026-10-26']) assert.equal(naechsterTag(vorigerTag(t)), t);
});
