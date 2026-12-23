// ============================================================
// streak.js — die tägliche Streak. Reine Rechnung, kein DOM.
//
// Wie viele Tage am Stück durchgehalten? Pro Kalendertag gilt die erste
// passende Regel:
//   'training'  mindestens eine wertbare Einheit, egal welches Modul   → +1
//   'pause'     Urlaub, Studioschließung, Trainingspause oder krank    → ±0
//   'rest'      Restday laut Kraft-Zyklus                              → +1
//               (hält eine Streak am Leben, startet aber keine neue)
//   'fehlt'     alles andere, auch „übersprungen"                      → 0
//
// ── Warum ein gespeicherter Stand statt reiner Ableitung? ──
// Verloren heißt verloren: Wer Tage später eine Pause oder Tour nachträgt,
// rettet damit nichts mehr. Deshalb wird jeder vergangene Tag genau einmal
// bewertet und dann abgeschlossen (`state.streak.bis`). Das schützt auch in
// die andere Richtung: Eine alte Pause zu löschen oder den Plan umzubauen
// kostet keine bereits abgeschlossenen Tage.
//
//   state.streak = { tage, bis, laengste: { '2026': 41 } }  |  null
//
// `bis` ist der letzte abgeschlossene Tag, `laengste` der höchste Stand je
// Kalenderjahr (für den Jahresrückblick). null = noch nie gerechnet.
// ============================================================

import {
  heuteIso, istWertbareTour, istIsoDatum, naechsterTag, vorigerTag, tageZwischen,
  pauseAmTag, ausfallAmTag,
} from './model.js';
import { planFuer, zyklusEinheiten, berechnePositionHeute, einheitIstRuhetag } from './plan.js';

const KRAFT = 'kraft';
const istKraft = s => (s.modul ?? KRAFT) === KRAFT;

/** War `iso` laut Kraft-Zyklus ein Restday? */
function istRestday(state, iso) {
  const plan = planFuer(state, KRAFT);
  const zyklus = zyklusEinheiten(state, KRAFT);
  if (!plan || zyklus.length === 0) return false;
  const ruhe = e => einheitIstRuhetag(state, e);

  const anker = plan.anker;
  if (anker?.iso && Number.isInteger(anker.index) && iso >= anker.iso) {
    const pos = berechnePositionHeute(state, KRAFT, anker, iso, ruhe);
    return ruhe(plan.einheiten.find(e => e.id === plan.zyklus[pos]));
  }

  // Vor dem Anker ist die damalige Zyklus-Position nicht überliefert. Näherung:
  // Nach der letzten Einheit sind so viele Tage frei, wie im heutigen Zyklus
  // Ruhetage auf sie folgen (kommt sie mehrfach vor, zählt die längste Folge).
  let letzte = null;
  for (const s of state.sessions ?? []) {
    if (!istKraft(s) || !s.ausPlan || s.datum >= iso) continue;
    if (!istWertbareTour(s) && !s.uebersprungen) continue;
    if (!letzte || s.datum >= letzte.datum) letzte = s;
  }
  if (!letzte) return false;
  let frei = 0;
  zyklus.forEach((e, i) => {
    if (e.id !== letzte.ausPlan) return;
    let n = 0;
    while (n < zyklus.length && ruhe(zyklus[(i + 1 + n) % zyklus.length])) n++;
    frei = Math.max(frei, n);
  });
  return tageZwischen(letzte.datum, iso) <= frei;
}

/** Was bedeutet dieser Tag für die Streak? 'training' | 'pause' | 'rest' | 'fehlt' */
export function tagesWirkung(state, iso) {
  const amTag = (state.sessions ?? []).filter(s => s.datum === iso);
  if (amTag.some(istWertbareTour)) return 'training';
  if (pauseAmTag(state, iso) || ausfallAmTag(state, iso)) return 'pause';
  if (amTag.some(s => istKraft(s) && s.uebersprungen)) return 'fehlt';
  return istRestday(state, iso) ? 'rest' : 'fehlt';
}

/** Der Stand nach einem Tag mit dieser Wirkung. */
function zaehle(tage, wirkung) {
  if (wirkung === 'training') return tage + 1;
  if (wirkung === 'pause') return tage;
  if (wirkung === 'rest') return tage > 0 ? tage + 1 : 0;
  return 0;
}

/** Brauchbarer gespeicherter Stand? Ein `bis` in der Zukunft ist keiner —
 *  außer um einen Tag: Das passiert beim Flug nach Westen. */
function istGueltig(streak, heute) {
  return !!streak && typeof streak === 'object'
    && Number.isInteger(streak.tage) && streak.tage >= 0
    && istIsoDatum(streak.bis) && tageZwischen(heute, streak.bis) <= 1
    && !!streak.laengste && typeof streak.laengste === 'object' && !Array.isArray(streak.laengste);
}

/** Stand mit allen Tagen vor `heute` abgeschlossen. Verändert nichts. */
function abgeschlossenerStand(state, heute) {
  const gestern = vorigerTag(heute);
  let tage = 0, bis, laengste = {};
  if (istGueltig(state.streak, heute)) {
    ({ tage, bis } = state.streak);
    laengste = { ...state.streak.laengste };
  } else {
    // Erstes Mal: ab der ersten wertbaren Einheit durch den ganzen Verlauf.
    const erste = (state.sessions ?? [])
      .filter(s => istWertbareTour(s) && istIsoDatum(s.datum) && s.datum < heute)
      .reduce((min, s) => (min == null || s.datum < min ? s.datum : min), null);
    bis = erste ? vorigerTag(erste) : gestern;
  }
  while (bis < gestern) {
    bis = naechsterTag(bis);
    const vorher = tage;
    tage = zaehle(tage, tagesWirkung(state, bis));
    const jahr = bis.slice(0, 4);
    if (tage > vorher) laengste[jahr] = Math.max(laengste[jahr] ?? 0, tage);
  }
  return { tage, bis, laengste };
}

/**
 * Vergangene Tage endgültig bewerten. Muss laufen, BEVOR sich am Zustand etwas
 * ändert — sonst könnte der erste Handgriff am Morgen noch das Gestern retten.
 * @returns true, wenn dabei Tage abgeschlossen wurden (→ speichern).
 */
export function schliesseTageAb(state, heute = heuteIso()) {
  if (istGueltig(state.streak, heute) && state.streak.bis >= vorigerTag(heute)) return false;
  state.streak = abgeschlossenerStand(state, heute);
  return true;
}

/** Ist dieser Tag für die Streak schon entschieden? */
export function istTagAbgeschlossen(state, iso, heute = heuteIso()) {
  return iso < heute || (istIsoDatum(state.streak?.bis) && iso <= state.streak.bis);
}

/**
 * Der Stand von heute. Heute ist noch offen: Training und Restday zählen
 * sofort, ein fehlendes Training kostet erst, wenn der Tag vorbei ist.
 * @returns {{ tage: number, heute: 'training'|'pause'|'rest'|'offen' }}
 */
export function aktuelleStreak(state, heute = heuteIso()) {
  const { tage, bis } = abgeschlossenerStand(state, heute);
  const wirkung = tagesWirkung(state, heute);
  if (wirkung === 'fehlt') return { tage, heute: 'offen' };
  return { tage: bis >= heute ? tage : zaehle(tage, wirkung), heute: wirkung };
}

/** Höchster Stand der Streak in einem Kalenderjahr, der heutige Tag inklusive. */
export function laengsteStreakImJahr(state, jahr, heute = heuteIso()) {
  const best = abgeschlossenerStand(state, heute).laengste[jahr] ?? 0;
  if (heute.slice(0, 4) !== String(jahr)) return best;
  const jetzt = aktuelleStreak(state, heute);
  return jetzt.heute === 'training' || jetzt.heute === 'rest' ? Math.max(best, jetzt.tage) : best;
}
