// ============================================================
// rueckblick.js — der Jahresrückblick („Wrapped").
//
// Reine Rechnung, kein DOM, Node-getestet. Liegt wie dashboard.js über den
// Modulen: Er fasst Kraft, Touren und Körperwerte eines Jahres zusammen.
//
// Herkunft: Die alte Trainings-App hatte ein „Gym Wrapped" (Story-Karten im
// Dezember/Januar). Übernommen sind Ablauf und Kennzahlen, NICHT die
// Rechenwege: Die Zahlen kommen aus denselben Funktionen wie der Rest der
// App, damit der Rückblick nie etwas anderes behauptet als Dashboard oder
// Teilen-Karte:
//   • aktive Tage, Kraft-Volumen, Touren-km/-Bahnen → zeitraumUebersicht()
//   • Rekorde → eintragPR(), dieselbe Regel wie 🏆 auf der Teilen-Karte
//   • „trainiert" → identVon(): Wer auf die Alternative ausgewichen ist, hat
//     die Alternative trainiert (wie bei „Alle Übungen").
// Neu gegenüber damals (nach Spotify Wrapped 2025): ein Quiz vor der
// Lieblingsübung und ein Trainings-Typ.
// ============================================================

import {
  heuteIso, istWertbareTour, wochenStart, tageZwischen, findeAktivitaet, hatFlag,
} from './core/model.js';
import { verlauf as koerperVerlauf } from './core/koerper.js';
import { uebungenDerSession, eintragPR, sessionVolumenErledigt } from './modules/kraft.js';
import { laengsteStreakImJahr } from './core/streak.js';
import { zeitraumUebersicht } from './dashboard.js';

export const MONATSNAMEN = Object.freeze(['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']);

/**
 * Welches Jahr ist gerade „Rückblick-Saison"? Dezember → das laufende Jahr,
 * Januar → das gerade vergangene, sonst keins (null). Wie in der alten App.
 */
export function rueckblickJahrFuer(heute) {
  const [j, m] = String(heute).split('-').map(Number);
  if (m === 12) return j;
  if (m === 1) return j - 1;
  return null;
}

/**
 * Soll sich der Rückblick beim Öffnen der App von selbst zeigen?
 * Nur in der Saison, nur einmal pro Jahr und nur, wenn es etwas zu zeigen
 * gibt. „Einmal" heißt: sobald er geöffnet wurde (merkeRueckblickGesehen),
 * nicht erst, wenn er bis zum Ende durchgetippt ist. Wer ihn wegtippt, will
 * ihn nicht bei jedem Start wieder vor der Nase haben.
 */
export function sollRueckblickAutomatischOeffnen(state, heute) {
  const jahr = rueckblickJahrFuer(heute);
  if (jahr == null) return null;
  const gesehen = state?.einstellungen?.rueckblickGesehen;
  if (Array.isArray(gesehen) && gesehen.includes(jahr)) return null;
  return hatRueckblickDaten(state, jahr) ? jahr : null;
}

export function merkeRueckblickGesehen(state, jahr) {
  state.einstellungen ??= {};
  const bisher = Array.isArray(state.einstellungen.rueckblickGesehen)
    ? state.einstellungen.rueckblickGesehen : [];
  if (!bisher.includes(jahr)) state.einstellungen.rueckblickGesehen = [...bisher, jahr];
}

/** Gibt es in diesem Jahr überhaupt eine wertbare Aktivität? */
export function hatRueckblickDaten(state, jahr) {
  const von = `${jahr}-01-01`, bis = `${jahr + 1}-01-01`;
  return (state?.sessions ?? []).some(s => istWertbareTour(s) && s.datum >= von && s.datum < bis);
}

/** Alle Jahre mit wertbaren Einheiten, neuestes zuerst — für „Daten & Backup". */
export function rueckblickJahre(state) {
  const jahre = new Set();
  for (const s of state?.sessions ?? []) {
    if (istWertbareTour(s) && /^\d{4}-/.test(s.datum ?? '')) jahre.add(Number(s.datum.slice(0, 4)));
  }
  return [...jahre].sort((a, b) => b - a);
}

// ------------------------------------------------------------
// Trainings-Typ (nach Spotifys „Clubs"): ein augenzwinkerndes Etikett.
// Feste Regeln in fester Reihenfolge — die erste, die passt, gewinnt.
// ------------------------------------------------------------

export const TRAININGS_TYPEN = Object.freeze({
  comeback: Object.freeze({ emoji: '🔁', name: 'Das Comeback',
    text: 'Eine lange Pause – und trotzdem zurückgekommen. Das ist die schwerste Disziplin von allen.' }),
  rekordjaeger: Object.freeze({ emoji: '🏆', name: 'Der Rekordjäger',
    text: 'Wo andere Gewichte heben, sammelst du Bestmarken.' }),
  konstante: Object.freeze({ emoji: '📅', name: 'Die Konstante',
    text: 'Woche für Woche da. Konstanz schlägt alles.' }),
  allrounder: Object.freeze({ emoji: '🧭', name: 'Der Allrounder',
    text: 'Mal so, mal so – du legst dich nicht fest.' }),
  ausdauer: Object.freeze({ emoji: '🚴', name: 'Der Ausdauernde',
    text: 'Kilometer statt Kilos.' }),
  eisen: Object.freeze({ emoji: '🏋️', name: 'Der Eisenbieger',
    text: 'Dein Zuhause hat Hantelscheiben.' }),
});

/** Ab wann eine Pause „lang" ist und wie viel danach kommen muss. */
const COMEBACK_PAUSE_TAGE = 21;
const COMEBACK_DANACH_TAGE = 3;
const REKORDJAEGER_AB = 12;
const KONSTANTE_AB_WOCHEN = 8;

export function trainingsTyp({ laengstePause, aktiveTageNachPause, rekorde, wochenSerie, aktiveModule, kraftEinheiten = 1 }) {
  if (laengstePause >= COMEBACK_PAUSE_TAGE && aktiveTageNachPause >= COMEBACK_DANACH_TAGE) return 'comeback';
  if (rekorde >= REKORDJAEGER_AB) return 'rekordjaeger';
  if (wochenSerie >= KONSTANTE_AB_WOCHEN) return 'konstante';
  if (aktiveModule >= 2) return 'allrounder';
  // „Eisenbieger" nur, wer überhaupt Gewichte bewegt hat.
  return kraftEinheiten > 0 ? 'eisen' : 'ausdauer';
}

// ------------------------------------------------------------
// Der Rückblick
// ------------------------------------------------------------

/** Längste Folge aufeinanderfolgender Kalenderwochen mit mindestens einem Training. */
function laengsteWochenSerie(tage) {
  const wochen = [...new Set(tage.map(t => wochenStart(t)))].sort();
  let best = 0, lauf = 0, vorher = null;
  for (const w of wochen) {
    lauf = vorher && tageZwischen(vorher, w) === 7 ? lauf + 1 : 1;
    best = Math.max(best, lauf);
    vorher = w;
  }
  return best;
}

/** Längste Lücke zwischen zwei aktiven Tagen — und wie viele Tage danach kamen. */
function laengstePauseVon(tage) {
  let pause = 0, nachPause = 0;
  for (let i = 1; i < tage.length; i++) {
    const luecke = tageZwischen(tage[i - 1], tage[i]) - 1;
    if (luecke > pause) { pause = luecke; nachPause = tage.length - i; }
  }
  return { pause, nachPause };
}

/**
 * Alles, was der Rückblick eines Jahres zeigt.
 * Felder, für die es keine Daten gibt, sind null (bzw. leer) — die Ansicht
 * lässt die zugehörige Karte dann einfach weg.
 */
export function jahresRueckblick(state, jahr, heute = heuteIso()) {
  const u = zeitraumUebersicht(state, 'jahr', `${jahr}-06-15`);
  const { von, bis } = u;

  const imJahr = (state.sessions ?? [])
    .filter(s => istWertbareTour(s) && s.datum >= von && s.datum < bis)
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const kraft = imJahr.filter(s => (s.modul ?? 'kraft') === 'kraft');
  const tage = [...new Set(imJahr.map(s => s.datum))].sort();

  // ---- Übungen: wie oft, erstes/bestes Top-Gewicht, Rekorde ----
  const anzahl = new Map(), erstesTop = new Map(), bestesTop = new Map();
  const volumenProMonat = new Array(12).fill(0);

  // Rekorde: höchstens einer pro Übung und KALENDERTAG — auch wenn die Übung
  // zweimal in der Einheit steht oder (alte Daten) zwei Einheiten an einem
  // Tag liegen. Ein Gewichts-Rekord schlägt einen Wdh-Rekord.
  const rekordProTag = new Map();   // 'datum|id' → 'gewicht' | 'wdh'

  // Krafteinheit = mindestens eine echte Kraftübung. Einheiten im Kraft-Modul
  // nur mit Laufband, Fahrrad & Co. sind Active Rest und zählen extra —
  // sonst hieße jeder Laufband-Tag „Krafteinheit".
  let kraftEinheiten = 0, activeRest = 0;

  for (const s of kraft) {
    volumenProMonat[Number(s.datum.slice(5, 7)) - 1] += sessionVolumenErledigt(s);
    // uebungenDerSession: jede Übung einmal, mit allen Sätzen des Tages.
    const uebungen = uebungenDerSession(state, s).filter(u => u.eintraege.length);
    if (uebungen.some(u => u.aktivitaet.kategorie === 'kraft')) kraftEinheiten++;
    else if (uebungen.length) activeRest++;
    for (const { ident: id, aktivitaet: akt, eintraege } of uebungen) {
      // Lieblingsübung und Quiz: nur Kraftübungen. Das Laufband zum Aufwärmen
      // wäre sonst jedes Jahr die „Lieblingsübung".
      if (akt.kategorie !== 'kraft') continue;
      anzahl.set(id, (anzahl.get(id) ?? 0) + 1);

      const arbeit = eintraege.filter(e =>
        !hatFlag(e, 'aufwaermsatz') && typeof e.messwerte?.gewicht === 'number');
      if (arbeit.length) {
        const top = Math.max(...arbeit.map(e => e.messwerte.gewicht));
        if (!erstesTop.has(id)) erstesTop.set(id, top);
        bestesTop.set(id, Math.max(bestesTop.get(id) ?? -Infinity, top));
      }
      const schluessel = `${s.datum}|${id}`;
      for (const e of eintraege) {
        const pr = eintragPR(state, id, e, s.datum);
        if (pr === 'gewicht') { rekordProTag.set(schluessel, 'gewicht'); break; }
        if (pr === 'wdh' && !rekordProTag.has(schluessel)) rekordProTag.set(schluessel, 'wdh');
      }
    }
  }
  const rekordeGewicht = [...rekordProTag.values()].filter(a => a === 'gewicht').length;
  const rekordeWdh = [...rekordProTag.values()].filter(a => a === 'wdh').length;

  const name = (id) => findeAktivitaet(state, id)?.name ?? 'Übung';
  const topUebungen = [...anzahl.entries()]
    .map(([id, n]) => ({ id, name: name(id), anzahl: n }))
    .sort((a, b) => b.anzahl - a.anzahl || a.name.localeCompare(b.name, 'de'));

  // Größter Zuwachs: erstes Top-Gewicht des Jahres gegen das beste.
  // Gegen das BESTE, nicht das letzte — sonst frisst eine Krankheitspause im
  // Herbst den Fortschritt vom Frühjahr auf.
  let zuwachs = null;
  for (const [id, erst] of erstesTop) {
    const best = bestesTop.get(id);
    const plus = Math.round((best - erst) * 100) / 100;
    if (plus > 0 && (!zuwachs || plus > zuwachs.plus)) {
      zuwachs = { id, name: name(id), von: erst, bis: best, plus, assistiert: erst < 0 };
    }
  }

  const besterMonatIndex = volumenProMonat.reduce((best, v, i) => (v > volumenProMonat[best] ? i : best), 0);
  const staerksterMonat = volumenProMonat[besterMonatIndex] > 0
    ? { monat: besterMonatIndex + 1, name: MONATSNAMEN[besterMonatIndex], volumen: volumenProMonat[besterMonatIndex] }
    : null;

  const touren = u.module
    .filter(m => m.modul !== 'kraft' && m.anzahl > 0)
    .map(m => ({ modul: m.modul, anzahl: m.anzahl,
      distanz: m.kennzahlen.distanz ?? 0, bahnen: m.kennzahlen.bahnen ?? 0 }));

  const gewichte = koerperVerlauf(state, 'gewicht', { ab: von }).filter(p => p.datum < bis);
  const koerper = gewichte.length >= 2
    ? { von: gewichte[0].wert, bis: gewichte.at(-1).wert,
      diff: Math.round((gewichte.at(-1).wert - gewichte[0].wert) * 10) / 10 }
    : null;

  const kraftModul = u.module.find(m => m.modul === 'kraft');
  const laengsteSerie = laengsteStreakImJahr(state, jahr, heute);   // Tage
  const { pause, nachPause } = laengstePauseVon(tage);
  const rekorde = rekordeGewicht + rekordeWdh;
  const aktiveModule = u.module.filter(m => m.anzahl >= 3).length;

  return {
    jahr, von, bis,
    datenAb: tage[0] ?? null,
    aktiveTage: u.aktiveTage,
    aktivitaeten: u.aktivitaeten,
    kraftEinheiten,
    activeRest,
    volumen: kraftModul?.kennzahlen.volumen ?? 0,
    topUebungen,
    zuwachs,
    rekorde, rekordeGewicht, rekordeWdh,
    staerksterMonat,
    laengsteSerie,
    laengstePause: pause,
    touren,
    koerper,
    typ: trainingsTyp({ laengstePause: pause, aktiveTageNachPause: nachPause,
      rekorde, wochenSerie: laengsteWochenSerie(tage), aktiveModule, kraftEinheiten }),
  };
}
