// ============================================================
// views/rueckblick-ansicht.js — der Jahresrückblick als Story.
//
// Vollbild-Karten wie bei Instagram/Spotify: Balken oben, rechts tippen =
// weiter, links = zurück. Reine Darstellung: bekommt den fertig gerechneten
// Rückblick (rueckblick.js) und baut HTML. Blättern, Quiz-Antwort und Teilen
// steuert app.js.
// ============================================================

import { esc } from '../ui/components.js';
import { formatZahl, formatWert } from '../core/metrics.js';
import { modulNach } from '../module-registry.js';
import { TRAININGS_TYPEN, MONATSNAMEN } from '../rueckblick.js';

const TOUR_EMOJI = { rad: '🚴', wandern: '🥾', schwimmen: '🏊' };

/** kg → „12,3" Tonnen (eine Nachkommastelle, deutsche Schreibweise). */
function tonnen(kg) { return formatZahl(Math.round(kg / 100) / 10, 1); }

function zaehl(n, eins, viele) { return `${formatZahl(n, 0)} ${n === 1 ? eins : viele}`; }

/**
 * Quiz-Antworten: die drei meistgemachten Übungen ({ id, name, anzahl }),
 * alphabetisch — sonst stünde die richtige immer oben. Ausgewertet wird über
 * die ID: Zwei Übungen dürfen gleich heißen.
 */
export function quizOptionen(r) {
  return r.topUebungen.slice(0, 3)
    .sort((a, b) => a.name.localeCompare(b.name, 'de') || String(a.id).localeCompare(String(b.id)));
}

/**
 * Die meistgemachten Übungen — bei Gleichstand ALLE gleich häufigen. Sonst
 * wäre im Quiz eine Antwort „falsch", die genauso oft trainiert wurde wie die
 * „richtige". Wie viele davon angezeigt werden, entscheidet die Anzeige.
 */
export function lieblingsUebungen(r) {
  const top = r.topUebungen[0];
  if (!top) return [];
  return r.topUebungen.filter(u => u.anzahl === top.anzahl);
}

/** „A", „A und B", „A, B und C", „A, B, C und 2 weitere" */
function aufzaehlung(namen, max = 3) {
  if (namen.length > max) {
    const rest = namen.length - max;
    return `${namen.slice(0, max).join(', ')} und ${rest} weitere`;
  }
  return namen.length < 2 ? (namen[0] ?? '') : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`;
}

/**
 * Welche Karten der Rückblick zeigt, in Reihenfolge. Karten ohne Daten
 * fallen weg: kein Rad gefahren → keine Touren-Karte, statt „0 km".
 */
export function rueckblickKarten(r) {
  const k = ['intro', 'tage'];
  if (r.volumen > 0) k.push('volumen');
  if (r.topUebungen.length >= 3) k.push('quiz');
  else if (r.topUebungen.length) k.push('lieblingsuebung');
  if (r.zuwachs) k.push('zuwachs');
  if (r.kraftEinheiten > 0) k.push('rekorde');
  if (r.staerksterMonat) k.push('monat');
  if (r.laengsteSerie >= 2) k.push('serie');
  if (r.touren.length) k.push('touren');
  if (r.koerper) k.push('koerper');
  k.push('typ', 'outro');
  return k;
}

/** Erst ab Februar erwähnenswert: „Seit Juni in der App". */
function seitText(r) {
  if (!r.datenAb || r.datenAb.slice(5, 7) === '01') return '';
  return ` Deine Einträge beginnen im ${MONATSNAMEN[Number(r.datenAb.slice(5, 7)) - 1]}.`;
}

function tourZeile(t) {
  const m = modulNach(t.modul);
  const nomen = m?.nomen ?? { einzahl: 'Tour', mehrzahl: 'Touren' };
  const menge = t.modul === 'schwimmen'
    ? zaehl(t.bahnen, 'Bahn', 'Bahnen')
    : formatWert('distanz', t.distanz);
  return `<div class="rb-zeile"><span>${TOUR_EMOJI[t.modul] ?? '•'} ${esc(m?.label ?? t.modul)}</span>
    <span><b>${esc(menge)}</b> <span class="rb-dim">· ${esc(zaehl(t.anzahl, nomen.einzahl, nomen.mehrzahl))}</span></span></div>`;
}

/** Inhalt einer Karte. `quizAntwort`: null = noch offen, -1 = aufgelöst ohne Tipp, sonst Index. */
export function karteInhalt(r, typ, { quizAntwort = null } = {}) {
  switch (typ) {
    case 'intro':
      return `<div class="rb-kicker">Dein Trainingsjahr</div>
        <div class="rb-zahl">${r.jahr}</div>
        <div class="rb-sub">Lass uns zurückblicken, was du dieses Jahr bewegt hast 💪${esc(seitText(r))}</div>`;
    case 'tage': {
      const teile = [];
      if (r.kraftEinheiten) teile.push(zaehl(r.kraftEinheiten, 'Krafteinheit', 'Krafteinheiten'));
      if (r.activeRest) teile.push(zaehl(r.activeRest, 'Active-Rest-Tag', 'Active-Rest-Tage'));
      const touren = r.touren.reduce((n, t) => n + t.anzahl, 0);
      if (touren) teile.push(zaehl(touren, 'Tour', 'Touren'));
      return `<div class="rb-kicker">Du warst aktiv an</div>
        <div class="rb-zahl">${formatZahl(r.aktiveTage, 0)}<span class="rb-einheit">${r.aktiveTage === 1 ? 'Tag' : 'Tagen'}</span></div>
        <div class="rb-sub">${teile.length ? esc(aufzaehlung(teile)) + '.' : ''} Jede einzelne hat sich gelohnt.</div>`;
    }
    case 'volumen':
      return `<div class="rb-kicker">Gesamtgewicht bewegt</div>
        <div class="rb-zahl">${tonnen(r.volumen)}<span class="rb-einheit">t</span></div>
        <div class="rb-sub">${formatZahl(r.volumen, 0)} kg insgesamt – das ist eine echte Hausnummer.</div>`;
    case 'quiz': {
      const optionen = quizOptionen(r);
      const sieger = lieblingsUebungen(r);
      const richtig = new Set(sieger.map(u => u.id));
      const offen = quizAntwort == null;
      const knoepfe = optionen.map((u, i) => {
        const klasse = offen ? '' : richtig.has(u.id) ? 'richtig' : i === quizAntwort ? 'falsch' : 'aus';
        return `<button class="rb-option ${klasse}" ${offen ? `data-action="rb.quiz" data-i="${i}"` : 'disabled'}>${esc(u.name)}</button>`;
      }).join('');
      const aufloesung = offen ? ''
        : `<div class="rb-sub">${quizAntwort >= 0 && richtig.has(optionen[quizAntwort]?.id) ? 'Richtig! ' : ''}${sieger.length > 1
          ? `Gleichstand: ${aufzaehlung(sieger.map(u => `<b class="rb-hl">${esc(u.name)}</b>`))} – je ${esc(zaehl(sieger[0].anzahl, 'Mal', 'Mal'))} trainiert.`
          : `<b class="rb-hl">${esc(sieger[0].name)}</b> – ${esc(zaehl(sieger[0].anzahl, 'Mal', 'Mal'))} trainiert. Die hast du wirklich ins Herz geschlossen.`}</div>`;
      return `<div class="rb-kicker">Quiz</div>
        <div class="rb-frage">Welche Übung hast du am häufigsten gemacht?</div>
        <div class="rb-optionen">${knoepfe}</div>${aufloesung}`;
    }
    case 'lieblingsuebung': {
      const sieger = lieblingsUebungen(r);
      return `<div class="rb-kicker">${sieger.length > 1 ? 'Deine Lieblingsübungen' : 'Deine Lieblingsübung'}</div>
        <div class="rb-text">${aufzaehlung(sieger.map(u => esc(u.name)))}</div>
        <div class="rb-sub">${sieger.length > 1 ? 'je ' : ''}${esc(zaehl(sieger[0].anzahl, 'Mal', 'Mal'))} trainiert.</div>`;
    }
    case 'zuwachs': {
      const z = r.zuwachs;
      return `<div class="rb-kicker">Größter Kraftzuwachs</div>
        <div class="rb-text">${esc(z.name)}</div>
        <div class="rb-sub">${formatZahl(z.von)} kg → ${formatZahl(z.bis)} kg · <b class="rb-hl">+${formatZahl(z.plus)} kg</b>${z.assistiert ? ' weniger Hilfe' : ''} dieses Jahr.</div>`;
    }
    case 'rekorde': {
      const teile = [];
      if (r.rekordeGewicht) teile.push(zaehl(r.rekordeGewicht, 'neues Top-Gewicht', 'neue Top-Gewichte'));
      if (r.rekordeWdh) teile.push(zaehl(r.rekordeWdh, 'Wdh-Rekord', 'Wdh-Rekorde'));
      return `<div class="rb-kicker">Neue persönliche Rekorde</div>
        <div class="rb-zahl">${formatZahl(r.rekorde, 0)}<span class="rb-einheit">🏆</span></div>
        <div class="rb-sub">${r.rekorde ? esc(teile.join(' · ')) + '. Stark!' : 'Dieses Jahr noch keiner – die kommen!'}</div>`;
    }
    case 'monat':
      return `<div class="rb-kicker">Dein stärkster Monat</div>
        <div class="rb-text">${esc(r.staerksterMonat.name)}</div>
        <div class="rb-sub">${tonnen(r.staerksterMonat.volumen)} t bewegt – da warst du nicht zu bremsen.</div>`;
    case 'serie':
      return `<div class="rb-kicker">Deine längste Serie</div>
        <div class="rb-zahl">${r.laengsteSerie}<span class="rb-einheit">Tage</span></div>
        <div class="rb-sub">am Stück durchgehalten. Restdays zählen mit, Urlaub und Krankheit unterbrechen nicht.</div>`;
    case 'touren':
      return `<div class="rb-kicker">Unterwegs</div>
        <div class="rb-liste">${r.touren.map(tourZeile).join('')}</div>`;
    case 'koerper': {
      const k = r.koerper;
      const diff = k.diff > 0 ? `+${formatZahl(k.diff, 1)} kg` : k.diff < 0 ? `${formatZahl(k.diff, 1)} kg` : 'stabil';
      return `<div class="rb-kicker">Dein Körpergewicht</div>
        <div class="rb-zahl">${formatZahl(k.bis, 1)}<span class="rb-einheit">kg</span></div>
        <div class="rb-sub">Von ${formatZahl(k.von, 1)} kg auf ${formatZahl(k.bis, 1)} kg · <b class="rb-hl">${esc(diff)}</b> übers Jahr.</div>`;
    }
    case 'typ': {
      const t = TRAININGS_TYPEN[r.typ];
      return `<div class="rb-kicker">Dein Trainings-Typ</div>
        <div class="rb-emoji">${t.emoji}</div>
        <div class="rb-text">${esc(t.name)}</div>
        <div class="rb-sub">${esc(t.text)}</div>`;
    }
    case 'outro': {
      const teile = [zaehl(r.aktiveTage, 'aktiver Tag', 'aktive Tage')];
      if (r.volumen > 0) teile.push(`${tonnen(r.volumen)} t`);
      if (r.kraftEinheiten > 0) teile.push(zaehl(r.rekorde, 'Rekord', 'Rekorde'));
      return `<div class="rb-kicker">Das war ${r.jahr}</div>
        <div class="rb-text">Weiter so! 🔥</div>
        <div class="rb-sub">${esc(teile.join(', '))}. Auf ein noch stärkeres Jahr.</div>
        <div class="rb-knoepfe">
          <button class="knopf primaer gross" data-action="rb.teilen">Als Bild teilen</button>
          <button class="knopf" data-action="rb.schliessen">Fertig</button>
        </div>`;
    }
    default:
      return '';
  }
}

/** Die ganze Story-Ansicht für Karte `index`. */
export function rueckblickHtml(r, index, optionen = {}) {
  const karten = rueckblickKarten(r);
  const i = Math.max(0, Math.min(index, karten.length - 1));
  const typ = karten[i];
  const balken = karten.map((_, n) =>
    `<span class="rb-seg ${n < i ? 'fertig' : n === i ? 'aktiv' : ''}"></span>`).join('');
  // `einblenden` nur beim Öffnen: Beim Blättern wird das Overlay neu gebaut —
  // liefe die Einblende-Animation dann jedes Mal, schiene kurz das Dashboard durch.
  return `<div class="rb-overlay${optionen.einblenden ? ' ein' : ''}" data-karte="${typ}" role="dialog" aria-label="Jahresrückblick ${r.jahr}">
    <div class="rb-segs">${balken}</div>
    <button class="rb-x" data-action="rb.schliessen" aria-label="Rückblick schließen">✕</button>
    <button class="rb-zone links" data-action="rb.zurueck" aria-label="Zurück"></button>
    <button class="rb-zone rechts" data-action="rb.weiter" aria-label="Weiter"></button>
    <div class="rb-karte">${karteInhalt(r, typ, optionen)}</div>
    <div class="rb-hinweis">${i === 0 ? 'Rechts tippen zum Weiterblättern' : ''}</div>
  </div>`;
}

/**
 * Daten fürs Teilen-Bild (Hochformat, WhatsApp-Status): die vier großen
 * Zahlen, Lieblingsübung, Rekord-Monat, Trainings-Typ. Nur was es gibt.
 */
export function rueckblickTeilenDaten(r) {
  const kacheln = [{ wert: formatZahl(r.aktiveTage, 0), label: 'aktive Tage' }];
  if (r.kraftEinheiten) kacheln.push({ wert: formatZahl(r.kraftEinheiten, 0), label: 'Krafteinheiten' });
  if (r.volumen > 0) kacheln.push({ wert: `${tonnen(r.volumen)} t`, label: 'bewegt' });
  if (r.kraftEinheiten) kacheln.push({ wert: formatZahl(r.rekorde, 0), label: 'Rekorde' });
  const zeilen = [];
  if (r.topUebungen[0]) {
    // Auf dem Bild ist eine Zeile knapp: bei Gleichstand nur die erste plus Zahl.
    const sieger = lieblingsUebungen(r);
    // `zusatz` kürzt das Bild nie weg, nur den Namen davor.
    zeilen.push({ label: 'Lieblingsübung', wert: sieger[0].name, ...(sieger.length > 1 ? { zusatz: `+${sieger.length - 1}` } : {}) });
  }
  if (r.zuwachs) zeilen.push({ label: 'Größter Zuwachs', wert: r.zuwachs.name, zusatz: `+${formatZahl(r.zuwachs.plus)} kg` });
  if (r.staerksterMonat) zeilen.push({ label: 'Stärkster Monat', wert: r.staerksterMonat.name });
  if (r.laengsteSerie >= 2) zeilen.push({ label: 'Längste Serie', wert: `${r.laengsteSerie} Tage` });
  for (const t of r.touren) {
    zeilen.push({ label: modulNach(t.modul)?.label ?? t.modul,
      wert: t.modul === 'schwimmen' ? zaehl(t.bahnen, 'Bahn', 'Bahnen') : formatWert('distanz', t.distanz) });
  }
  const typ = TRAININGS_TYPEN[r.typ];
  return { jahr: r.jahr, kacheln: kacheln.slice(0, 4), zeilen: zeilen.slice(0, 5),
    typ: { emoji: typ.emoji, name: typ.name } };
}
