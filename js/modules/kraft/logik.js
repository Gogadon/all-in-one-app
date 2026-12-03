// ============================================================
// modules/kraft/logik.js — die Rechenregeln des Kraft-Trainings.
//
// Reine Funktionen über dem Zustand: Progression, persönliche Rekorde,
// Historie, Prefill, Zusammenfassungen, Wochenvolumen. Kein DOM, kein
// Oberflächen-Zustand — das Verhalten stammt 1:1 aus der alten Gym-App und
// ist der Teil, der sich am wenigsten ändern darf.
//
// Bewusst getrennt von der Darstellung: Diese Datei ist das, was in Node
// vollständig prüfbar ist, und sie soll auch dann noch stimmen, wenn die
// Oberfläche darüber umgebaut wird.
// ============================================================

import { formatWert, formatZahl } from '../../core/metrics.js';
import {
  heuteIso, neuerEintrag, hatFlag, loeseSegmentAuf,
} from '../../core/model.js';

export const MODUL = 'kraft';

/**
 * Wie das Modul seine Sessions nennt — „1 Einheit", „3 Einheiten".
 * Steht hier wie bei Rad/Wandern/Schwimmen im Modul selbst, damit die
 * Registry die Wörter abholen kann, statt sie ein zweites Mal zu führen.
 */
export const NOMEN = Object.freeze({ einzahl: 'Einheit', mehrzahl: 'Einheiten' });

// ============================================================
// 1) REINE LOGIK
// ============================================================

export const PROG_DEFAULTS = {
  double:   { saetze: 4, wdhMin: 8, wdhMax: 12, schritt: 2.5 },
  strength: { saetze: 4, wdh: 12, schritt: 2.5 },
  technik:  {},
};

/** Identität eines Segments für Historie: Alternative zählt eigenständig. */
export function identVon(segment) {
  return segment.altOf ?? segment.aktivitaetId;
}

/** Ist der Eintrag ein Arbeitssatz mit Gewicht? */
function istArbeitssatz(e) {
  return !hatFlag(e, 'aufwaermsatz') && typeof e.messwerte.gewicht === 'number';
}

// --- Einarmig (L/R) & Assistiert (negatives Gewicht) ---

/** Ist dieser Eintrag einarmig erfasst? (hat getrennte L/R-Wdh) */
export function istEinarmig(e) {
  return e?.messwerte?.wdh_l != null || e?.messwerte?.wdh_r != null;
}

/**
 * Die für Progression/PR maßgebliche Wdh eines Satzes.
 * Einarmig → die SCHWÄCHERE Seite (min L/R); normal → wdh.
 * (Deine Regel: erst steigern, wenn beide Seiten das Ziel schaffen.)
 */
export function effektiveWdh(e) {
  if (istEinarmig(e)) {
    const l = e.messwerte.wdh_l, r = e.messwerte.wdh_r;
    if (l == null) return r ?? null;
    if (r == null) return l;
    return Math.min(l, r);
  }
  return e.messwerte.wdh ?? null;
}

/** Gesamt-Wdh eines Satzes (einarmig: L+R, sonst wdh) — fürs Volumen-Zählen. */
function gesamtWdh(e) {
  if (istEinarmig(e)) return (e.messwerte.wdh_l ?? 0) + (e.messwerte.wdh_r ?? 0);
  return e.messwerte.wdh ?? 0;
}

/**
 * Volumenbeitrag eines Satzes in kg.
 * Assistiert (negatives Gewicht = Hilfe) trägt 0 bei — Hilfe ist kein bewegtes
 * Gewicht. Einarmig zählt beide Seiten (gleiche Last je Wdh).
 */
export function satzVolumen(e) {
  const kg = e.messwerte.gewicht;
  if (typeof kg !== 'number' || kg <= 0) return 0;
  return kg * gesamtWdh(e);
}

/** Hat der Eintrag irgendeinen Wert? */
export function eintragLeer(e) {
  return Object.keys(e.messwerte).length === 0;
}

/** Die Notiz zum Tag einer Session, getrimmt — null, wenn leer. */
export function notizVon(session) {
  const t = (session?.notiz ?? '').trim();
  return t || null;
}

/**
 * Die Notiz vom letzten Mal DIESER Einheit — für die Prio-Rotation
 * („letztes Mal Trizeps-Prio, heute Schulter").
 *
 * Gemeint ist die letzte frühere Session derselben Plan-Einheit, nicht die
 * letzte Notiz überhaupt: Hatte das letzte Mal keine Notiz, gibt es nichts
 * zu zeigen (null), statt eine ältere hervorzukramen, die nicht mehr stimmt.
 * Übersprungene Tage zählen nicht als „letztes Mal".
 *
 * @param vor   ISO-Tag; nur Sessions davor zählen (Standard: heute)
 * @param ohne  Session-ID, die nicht zählt (die gerade laufende)
 * @returns {{ datum, notiz }} | null
 */
export function letzteNotizDerEinheit(state, einheitId, { vor = heuteIso(), ohne = null } = {}) {
  if (!einheitId) return null;
  const letzte = (state.sessions ?? [])
    .filter(s => s.ausPlan === einheitId && !s.uebersprungen && s.id !== ohne && s.datum < vor)
    .sort((a, b) => b.datum.localeCompare(a.datum))[0];
  const notiz = notizVon(letzte);
  return notiz ? { datum: letzte.datum, notiz } : null;
}

/**
 * Erledigte Segmente einer Identität, VOR einem Stichtag, neueste zuerst.
 * (Zählregel aus der Gym-App: nur explizit abgehakte Übungen zählen.)
 */
function segmenteVor(state, identId, vorIso) {
  const out = [];
  const sessions = [...state.sessions]
    .filter(s => s.datum < vorIso)
    .sort((a, b) => b.datum.localeCompare(a.datum));
  for (const s of sessions) {
    for (const seg of s.segmente) {
      if (seg.erledigt === true && identVon(seg) === identId && seg.eintraege.length) {
        out.push({ datum: s.datum, segment: seg, notiz: notizVon(s) });
      }
    }
  }
  return out;
}

/** Letzte Session dieser Identität (nur Arbeitssätze). null wenn keine. */
export function letzteSaetze(state, identId, vorIso = heuteIso()) {
  for (const { datum, segment } of segmenteVor(state, identId, vorIso)) {
    const arbeit = segment.eintraege.filter(istArbeitssatz);
    if (arbeit.length) return { datum, eintraege: arbeit };
  }
  return null;
}

/** Letzte n erledigte Segmente (für „Verlauf ⌄"), neueste zuerst. */
export function verlaufLetzte(state, identId, n = 4, vorIso = heuteIso()) {
  return segmenteVor(state, identId, vorIso).slice(0, n);
}

/**
 * Bestwert vor einem Tag: „bestes" Gewicht + zugehörige (effektive) Wdh.
 * Bei assistierten Übungen (negatives Gewicht) ist WENIGER Hilfe besser —
 * also gilt das größere (näher an 0 / positivere) Gewicht als Rekord.
 * Da −12,5 > −15, funktioniert der normale >-Vergleich hier von selbst.
 */
export function bestVorTag(state, identId, tagIso) {
  let maxKg = null, wdhBeiMax = null;
  for (const { segment } of segmenteVor(state, identId, tagIso)) {
    for (const e of segment.eintraege) {
      if (!istArbeitssatz(e)) continue;
      const kg = e.messwerte.gewicht, w = effektiveWdh(e);
      if (maxKg == null || kg > maxKg) { maxKg = kg; wdhBeiMax = w; }
      else if (kg === maxKg && w != null && (wdhBeiMax == null || w > wdhBeiMax)) { wdhBeiMax = w; }
    }
  }
  return { maxKg, wdhBeiMax };
}

/** Neuer Rekord? → null | 'gewicht' | 'wdh'. Erste Session zählt nicht. */
export function eintragPR(state, identId, eintrag, tagIso = heuteIso()) {
  if (hatFlag(eintrag, 'aufwaermsatz')) return null;
  const kg = eintrag.messwerte.gewicht, w = effektiveWdh(eintrag);
  if (typeof kg !== 'number' || typeof w !== 'number') return null;
  const { maxKg, wdhBeiMax } = bestVorTag(state, identId, tagIso);
  if (maxKg == null) return null;
  if (kg > maxKg) return 'gewicht';                       // mehr Last bzw. weniger Hilfe
  if (kg === maxKg && wdhBeiMax != null && w > wdhBeiMax) return 'wdh';
  return null;
}

/**
 * Progressions-Vorschlag — Verhalten exakt wie die Gym-App:
 * nur die Sätze beim HÖCHSTEN Gewicht der letzten Session zählen.
 * prog steckt in einstellungen.prog der Aktivität ODER Alternative.
 */
export function berechneVorschlag(state, identId, prog, vorIso = heuteIso()) {
  if (!prog || !prog.art || prog.art === 'off') return null;
  if (prog.art === 'technik') {
    return { text: 'Gewicht halten · saubere Ausführung priorisieren', art: 'technik' };
  }
  const last = letzteSaetze(state, identId, vorIso);
  if (!last) return null;
  const topKg = Math.max(...last.eintraege.map(e => e.messwerte.gewicht));
  const topSaetze = last.eintraege.filter(e => e.messwerte.gewicht === topKg);

  if (prog.art === 'double') {
    const p = { ...PROG_DEFAULTS.double, ...prog };
    return naechsterSchritt(topKg, topSaetze, p.saetze, p.wdhMax, p.schritt,
      `Ziel ${p.wdhMin}×${p.saetze}`);
  }
  if (prog.art === 'strength') {
    const p = { ...PROG_DEFAULTS.strength, ...prog };
    return naechsterSchritt(topKg, topSaetze, p.saetze, p.wdh, p.schritt,
      `Ziel ${p.wdh} Wdh`);
  }
  return null;
}

/**
 * Steigern oder halten?
 *
 * Gesteigert wird erst, wenn die Zielwiederholungen in ALLEN Sätzen stehen —
 * und zwar sauber. Ein als „nicht sauber" markierter Satz zählt nicht als
 * erreicht: Doppelprogression vergleicht diese Woche mit der letzten, und das
 * geht nur, solange eine Wiederholung jedes Mal dasselbe bedeutet. Eine mit
 * Schwung erzwungene zwölfte Wiederholung verschiebt den Maßstab, statt
 * Fortschritt zu zeigen.
 *
 * Wichtig: Der Satz zählt weiterhin voll fürs Volumen — die Arbeit war ja da.
 * Nur als Beleg für „Ziel erreicht" taugt er nicht.
 */
function naechsterSchritt(topKg, topSaetze, zielSaetze, zielWdh, schritt, zielText) {
  const genugSaetze = topSaetze.length >= zielSaetze;
  const wdhErreicht = genugSaetze && topSaetze.every(e => (effektiveWdh(e) ?? -1) >= zielWdh);
  const unsaubere = topSaetze.filter(e => hatFlag(e, 'unsauber')).length;

  if (wdhErreicht && unsaubere === 0) {
    const next = Math.round((topKg + schritt) * 100) / 100;
    return { text: `↗ Auf ${formatZahl(next)} kg steigern · ${zielText}`, art: 'steigern', nextKg: next };
  }
  // Zahlen stimmen, Ausführung nicht: das sagen wir auch, statt wortlos
  // dasselbe Gewicht vorzuschlagen und rätseln zu lassen, warum.
  if (wdhErreicht) {
    const wieViele = unsaubere === 1 ? 'ein Satz war' : `${unsaubere} Sätze waren`;
    return {
      text: `${formatZahl(topKg)} kg halten · ${zielWdh} erreicht, aber ${wieViele} nicht sauber`,
      art: 'halten', zielWdh, grund: 'unsauber',
    };
  }
  return { text: `${formatZahl(topKg)} kg halten · Ziel ${zielWdh} Wdh in allen Sätzen`, art: 'halten', zielWdh };
}

/** Prefill beim Abhaken: erster Arbeitssatz der letzten Session als Startwert. */
export function prefillEintrag(state, identId, vorIso = heuteIso()) {
  const last = letzteSaetze(state, identId, vorIso);
  if (!last) return null;
  const e = last.eintraege[0];
  const mw = {};
  if (e.messwerte.gewicht != null) mw.gewicht = e.messwerte.gewicht;
  if (istEinarmig(e)) {
    if (e.messwerte.wdh_l != null) mw.wdh_l = e.messwerte.wdh_l;
    if (e.messwerte.wdh_r != null) mw.wdh_r = e.messwerte.wdh_r;
  } else if (e.messwerte.wdh != null) {
    mw.wdh = e.messwerte.wdh;
  }
  return Object.keys(mw).length ? neuerEintrag(mw, { quelle: 'prefill' }) : null;
}

/**
 * Sind alle Sätze eines Segments noch unberührte Vorschläge?
 * Nur dann darf ein Wechsel der Übung sie ersetzen — getippte Werte
 * gehören dem Nutzer und bleiben in jedem Fall stehen.
 */
export function nurVorschlaege(segment) {
  const eintraege = segment?.eintraege ?? [];
  return eintraege.length > 0 && eintraege.every(e => e.quelle === 'prefill');
}

/** Der Nutzer hat den Satz angefasst — ab jetzt ist er kein Vorschlag mehr. */
export function beruehrt(eintrag) {
  if (eintrag) eintrag.quelle = 'manuell';
}

/**
 * Die Kraft-Session eines Tages — null, wenn es keine gibt.
 * Übersprungene zählen nicht: die sind ja gerade das Gegenteil einer Einheit.
 */
export function kraftSessionAmTag(state, datum) {
  return (state.sessions ?? []).find(s =>
    s.datum === datum && (s.modul ?? 'kraft') === 'kraft' && !s.uebersprungen) ?? null;
}

/**
 * Darf für diesen Tag eine Kraft-Session angelegt werden?
 *
 * REGEL: höchstens EINE pro Kalendertag. Zwei volle Einheiten an einem Tag
 * (morgens Pull, abends Push) sind nichts, was der Körper leistet — und der
 * Zyklus rechnet ohnehin in Kalendertagen. Wer abends noch etwas nachträgt,
 * ergänzt die bestehende Einheit; sie bleibt den ganzen Tag bearbeitbar.
 *
 * Bewusst hier im Kern und nicht nur als ausgeblendeter Knopf: sonst kann
 * jede spätere UI-Änderung die Regel versehentlich aushebeln.
 */
export function kannKraftSessionStarten(state, datum) {
  return kraftSessionAmTag(state, datum) == null;
}

/** Kraft-Zusammenfassung: "3 Sätze · 1 Aufw. · 60–80 kg" (wie Gym-App). */
export function segmentZusammenfassungKraft(segment) {
  const n = segment.eintraege.length;
  if (!n) return 'noch keine Sätze';
  const aufw = segment.eintraege.filter(e => hatFlag(e, 'aufwaermsatz')).length;
  const arbeitKgs = segment.eintraege.filter(e => !hatFlag(e, 'aufwaermsatz'))
    .map(e => e.messwerte.gewicht).filter(v => typeof v === 'number');
  const alleKgs = segment.eintraege.map(e => e.messwerte.gewicht).filter(v => typeof v === 'number');
  const kgs = arbeitKgs.length ? arbeitKgs : alleKgs;
  const teile = [`${n} ${n > 1 ? 'Sätze' : 'Satz'}`];
  if (aufw) teile.push(`${aufw} Aufw.`);
  if (kgs.length) {
    const min = Math.min(...kgs), max = Math.max(...kgs);
    teile.push(min === max ? `${formatZahl(min)} kg` : `${formatZahl(min)}–${formatZahl(max)} kg`);
  }
  return teile.join(' · ');
}

/** Cardio-/Sonstiges-Zusammenfassung: formatierte Messwerte des einen Eintrags. */
export function segmentZusammenfassungWerte(aktivitaet, segment) {
  const e = segment.eintraege[0];
  if (!e || eintragLeer(e)) return 'noch keine Werte';
  const teile = [];
  for (const typ of aktivitaet.messwerte) {
    const w = e.messwerte[typ];
    if (w == null) continue;
    const txt = formatWert(typ, w, { kategorie: aktivitaet.kategorie });
    teile.push(typ === 'puls_avg' ? `Ø ${txt}` : typ === 'puls_max' ? `max ${txt}` : txt);
  }
  return teile.length ? teile.join(' · ') : 'noch keine Werte';
}

/** Volumen einer Session — zählt NUR erledigte Segmente (Gym-App-Regel). */
export function sessionVolumenErledigt(session) {
  return session.segmente
    .filter(s => s.erledigt === true)
    .flatMap(s => s.eintraege)
    .filter(e => !hatFlag(e, 'aufwaermsatz'))
    .reduce((sum, e) => sum + satzVolumen(e), 0);
}

/** Ein Satz als Kurztext: "80×8" bzw. einarmig "80×12/11" · Aufwärmen mit A. */
export function fmtSatz(e) {
  const kg = e.messwerte.gewicht;
  const kgTxt = kg != null ? formatZahl(kg) : '?';
  let wTxt;
  if (istEinarmig(e)) {
    const l = e.messwerte.wdh_l, r = e.messwerte.wdh_r;
    wTxt = `${l != null ? formatZahl(l, 0) : '?'}/${r != null ? formatZahl(r, 0) : '?'}`;
  } else {
    const w = e.messwerte.wdh;
    wTxt = w != null ? formatZahl(w, 0) : '?';
  }
  const kern = `${kgTxt}×${wTxt}`;
  const mitWarm = hatFlag(e, 'aufwaermsatz') ? `A ${kern}` : kern;
  return hatFlag(e, 'unsauber') ? `${mitWarm}~` : mitWarm;
}

// --- Fortschritt (für den Progress-Bereich) ---

/** Bestwerte eines erledigten Segments: Top-Gewicht, Wdh dabei, Volumen, Ø-Gewicht. */
function segmentBestwerte(segment) {
  let topKg = null, wdhBeiTop = null, vol = 0;
  let gewichtWdhSumme = 0, wdhSumme = 0;   // für Ø-Gewicht (nach Wdh gewichtet)
  for (const e of segment.eintraege) {
    if (!istArbeitssatz(e)) continue;
    vol += satzVolumen(e);
    const kg = e.messwerte.gewicht, w = effektiveWdh(e);
    if (topKg == null || kg > topKg) { topKg = kg; wdhBeiTop = w; }
    else if (kg === topKg && w != null && (wdhBeiTop == null || w > wdhBeiTop)) { wdhBeiTop = w; }
    // Ø-Gewicht: jeder Arbeitssatz mit seinen (Gesamt-)Wdh gewichtet
    const gw = gesamtWdh(e);
    if (gw > 0) { gewichtWdhSumme += kg * gw; wdhSumme += gw; }
  }
  const avgKg = wdhSumme > 0 ? Math.round((gewichtWdhSumme / wdhSumme) * 100) / 100 : topKg;
  return { topKg, wdhBeiTop, vol, avgKg };
}

/**
 * Zeitreihe einer Übung (chronologisch, älteste zuerst) für den Fortschritt.
 * Liefert je erledigter Session: { datum, topKg, wdhBeiTop, vol }.
 */
export function fortschrittsSerie(state, identId, { limit = 12 } = {}) {
  const punkte = [];
  const sessions = [...state.sessions]
    .filter(s => s.segmente.some(seg => seg.erledigt === true && identVon(seg) === identId && seg.eintraege.length))
    .sort((a, b) => a.datum.localeCompare(b.datum));
  for (const s of sessions) {
    for (const seg of s.segmente) {
      if (seg.erledigt === true && identVon(seg) === identId && seg.eintraege.length) {
        const b = segmentBestwerte(seg);
        if (b.topKg != null || b.vol > 0) {
          punkte.push({ datum: s.datum, ...b, saetze: seg.eintraege.map(fmtSatz), notiz: notizVon(s) });
        }
      }
    }
  }
  return limit ? punkte.slice(-limit) : punkte;
}

/**
 * Highlights einer Session für die Teilen-Karte:
 * PRs (Gewicht/Wdh) und Steigerungen ggü. der letzten Session derselben Übung.
 * Gibt Liste von { name, art:'pr-gewicht'|'pr-wdh'|'up', text } zurück.
 */
/**
 * Die abgehakten Übungen einer Session — jede Übung EINMAL, mit allen ihren
 * Sätzen. Steht dieselbe Übung zweimal in der Einheit (über „+ Übung
 * hinzufügen" geht das), werden ihre Segmente zusammengefasst.
 *
 * Ohne das zählten Teilen-Karte und Jahresrückblick einen Rekord doppelt:
 * Bankdrücken 85 und 90 am selben Tag waren zwei „neue Top-Gewichte",
 * obwohl die Regel „höchstens einer pro Übung und Tag" lautet.
 *
 * Gezählt wird die wirklich gemachte Übung (identVon).
 * @returns [{ ident, aktivitaet, anzeigeName, eintraege }] in Reihenfolge des ersten Auftretens
 */
export function uebungenDerSession(state, session) {
  const nachIdent = new Map();
  for (const seg of session.segmente ?? []) {
    if (seg.erledigt !== true) continue;
    const { aktivitaet, anzeigeName } = loeseSegmentAuf(state, seg);
    if (!aktivitaet) continue;
    const ident = identVon(seg);
    const bisher = nachIdent.get(ident);
    if (bisher) bisher.eintraege.push(...(seg.eintraege ?? []));
    else nachIdent.set(ident, { ident, aktivitaet, anzeigeName, eintraege: [...(seg.eintraege ?? [])] });
  }
  return [...nachIdent.values()];
}

export function sessionHighlights(state, session) {
  const out = [];
  for (const uebung of uebungenDerSession(state, session)) {
    const { aktivitaet, anzeigeName, ident } = uebung;
    if (aktivitaet.kategorie !== 'kraft') continue;
    const seg = uebung;   // alle Sätze dieser Übung an diesem Tag

    // PR prüfen: bester Arbeitssatz dieser Session vs. Historie davor
    let prArt = null;
    for (const e of seg.eintraege) {
      const pr = eintragPR(state, ident, e, session.datum);
      if (pr === 'gewicht') { prArt = 'gewicht'; break; }
      if (pr === 'wdh' && !prArt) prArt = 'wdh';
    }
    if (prArt) {
      out.push({ name: anzeigeName, art: 'pr-' + prArt,
        text: prArt === 'gewicht' ? 'Neues Top-Gewicht' : 'Wdh-Rekord' });
      continue; // PR schlägt Steigerung — nicht doppelt melden
    }

    // Steigerung ggü. der LETZTEN Session (Top-Gewicht bzw. dessen Wdh)
    const jetzt = (() => {
      let topKg = null, wdh = null;
      for (const e of seg.eintraege) {
        if (hatFlag(e, 'aufwaermsatz') || typeof e.messwerte.gewicht !== 'number') continue;
        const kg = e.messwerte.gewicht, w = effektiveWdh(e);
        if (topKg == null || kg > topKg) { topKg = kg; wdh = w; }
        else if (kg === topKg && w != null && (wdh == null || w > wdh)) wdh = w;
      }
      return { topKg, wdh };
    })();
    const last = letzteSaetze(state, ident, session.datum);
    if (jetzt.topKg != null && last) {
      let vorKg = null, vorWdh = null;
      for (const e of last.eintraege) {
        const kg = e.messwerte.gewicht, w = effektiveWdh(e);
        if (vorKg == null || kg > vorKg) { vorKg = kg; vorWdh = w; }
        else if (kg === vorKg && w != null && (vorWdh == null || w > vorWdh)) vorWdh = w;
      }
      if (vorKg != null) {
        if (jetzt.topKg > vorKg) {
          out.push({ name: anzeigeName, art: 'up', text: `+${formatZahl(jetzt.topKg - vorKg)} kg` });
        } else if (jetzt.topKg === vorKg && jetzt.wdh != null && vorWdh != null && jetzt.wdh > vorWdh) {
          out.push({ name: anzeigeName, art: 'up', text: `+${jetzt.wdh - vorWdh} Wdh` });
        }
      }
    }
  }
  return out;
}

/** ISO-Wochenschlüssel "YYYY-Www" für Wochenvolumen-Gruppierung. */
function isoWoche(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const tag = (dt.getUTCDay() + 6) % 7;          // Mo=0
  dt.setUTCDate(dt.getUTCDate() - tag + 3);        // Donnerstag der Woche
  const ersterDo = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4));
  const wo = 1 + Math.round(((dt - ersterDo) / 86400000 - 3 + ((ersterDo.getUTCDay() + 6) % 7)) / 7);
  return `${dt.getUTCFullYear()}-W${String(wo).padStart(2, '0')}`;
}

/**
 * Wochenvolumen der letzten n Wochen (gesamt über alle Kraft-Sessions).
 * Liefert { wochen:[schluessel…], werte:[kg…] } chronologisch.
 */
export function wochenVolumen(state, { wochen = 6, modul = MODUL } = {}) {
  const proWoche = new Map();
  for (const s of state.sessions) {
    if ((s.modul ?? MODUL) !== modul) continue;
    const vol = s.segmente.filter(seg => seg.erledigt === true)
      .flatMap(seg => seg.eintraege)
      .filter(e => !hatFlag(e, 'aufwaermsatz'))
      .reduce((sum, e) => sum + satzVolumen(e), 0);
    if (vol <= 0) continue;
    const wk = isoWoche(s.datum);
    proWoche.set(wk, (proWoche.get(wk) ?? 0) + vol);
  }
  const sortiert = [...proWoche.keys()].sort();
  const letzte = sortiert.slice(-wochen);
  return { wochen: letzte, werte: letzte.map(w => Math.round(proWoche.get(w))) };
}

// ============================================================
// Übungs-Übersicht („Alle Übungen" im Plan-Tab)
// ============================================================

/**
 * Alle Kraft- und Cardio-Übungen der Bibliothek mit dem, was man zum
 * Aufräumen wissen will: Wo steckt sie, wie oft wurde sie trainiert?
 *
 * Dieselbe Auswahl wie „Übung hinzufügen" (kraft + sonstiges). Rad, Wandern
 * und Schwimmen legen intern auch Bibliotheks-Einträge an — das sind keine
 * Übungen, die man hier verwalten will.
 *
 * „Trainiert" zählt nach derselben Regel wie Verlauf und Vorschläge: Segment
 * abgehakt, mit Sätzen, und gezählt wird die Übung, die WIRKLICH gemacht
 * wurde (identVon). Wer auf die Alternative ausgewichen ist, hat die
 * Alternative trainiert, nicht die Hauptübung. Pro Session höchstens einmal,
 * übersprungene Sessions zählen nicht.
 *
 * @returns [{ aktivitaet, einheiten, istAlternative, trainiert, archiviert }]
 *   nach Name sortiert (deutsch: „Ä" bei „A", nicht hinter „Z").
 */
export function uebungsUebersicht(state) {
  const trainiert = new Map();
  for (const s of state.sessions ?? []) {
    if (s.uebersprungen) continue;
    const inDieser = new Set();
    for (const seg of s.segmente ?? []) {
      if (seg.erledigt === true && seg.eintraege?.length) inDieser.add(identVon(seg));
    }
    for (const id of inDieser) trainiert.set(id, (trainiert.get(id) ?? 0) + 1);
  }

  const einheiten = new Map();
  for (const plan of Object.values(state.plaene ?? {})) {
    for (const e of plan?.einheiten ?? []) {
      // Eine Einheit zählt einmal, auch wenn die Übung zweimal darin steht.
      for (const id of new Set((e.segmente ?? []).map(v => v.aktivitaetId))) {
        einheiten.set(id, (einheiten.get(id) ?? 0) + 1);
      }
    }
  }

  const alsAlternative = new Set();
  for (const a of state.bibliothek ?? []) {
    for (const id of a.alternativen ?? []) alsAlternative.add(id);
  }

  return (state.bibliothek ?? [])
    .filter(a => a.kategorie === 'kraft' || a.kategorie === 'sonstiges')
    .map(a => ({
      aktivitaet: a,
      einheiten: einheiten.get(a.id) ?? 0,
      istAlternative: alsAlternative.has(a.id),
      trainiert: trainiert.get(a.id) ?? 0,
      archiviert: a.archiviert === true,
    }))
    .sort((x, y) => x.aktivitaet.name.localeCompare(y.aktivitaet.name, 'de'));
}

/**
 * Zeilen für den Tagesrückblick der Teilen-Karte.
 *
 * Rekorde werden nach Art getrennt gezählt: Vorher hieß jeder Rekord
 * „neues Top-Gewicht", auch ein Wiederholungs-Rekord — direkt unter dem
 * Rekorde-Block, der es richtig sagte („Wdh-Rekord").
 *
 * @param highlights  Ergebnis von sessionHighlights()
 * @returns [{ icon, text }]
 */
export function rueckblickZeilen({ highlights = [], kraftSaetze = 0, cardioMin = 0 } = {}) {
  const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const gewicht = highlights.filter(h => h.art === 'pr-gewicht').length;
  const wdh = highlights.filter(h => h.art === 'pr-wdh').length;
  const verbessert = highlights.filter(h => h.art === 'up').length;

  const rekorde = [
    gewicht ? zahl(gewicht, 'neues Top-Gewicht', 'neue Top-Gewichte') : null,
    wdh ? zahl(wdh, 'Wdh-Rekord', 'Wdh-Rekorde') : null,
  ].filter(Boolean);

  const zeilen = [];
  if (rekorde.length) zeilen.push({ icon: '🏆', text: rekorde.join(' · ') });
  if (verbessert) zeilen.push({ icon: '💪', text: `${zahl(verbessert, 'Übung', 'Übungen')} verbessert` });
  if (kraftSaetze) zeilen.push({ icon: '🏋️', text: zahl(kraftSaetze, 'Satz', 'Sätze') });
  if (cardioMin) zeilen.push({ icon: '🔥', text: `${cardioMin} Min Cardio` });
  return zeilen;
}
