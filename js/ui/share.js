// ============================================================
// share.js — eine Session als hübsche Bildkarte teilen.
// Reines Canvas (keine externe Lib). Web Share API mit
// Download-Fallback. Modul-unabhängig: bekommt fertige Daten.
// ============================================================

const FARBE = {
  bg: '#0C0D0E', karte: '#15171A', linie: 'rgba(255,255,255,0.10)',
  text: '#F2F5F3', dim: '#868D88', akzent: '#CDFD34',
};

/** Modul-Akzentfarben — die Karte übernimmt die Farbe des jeweiligen Moduls. */
const AKZENT = {
  kraft: '#CDFD34', rad: '#37D7F4', wandern: '#FCB44B',
  schwimmen: '#A78BFA', challenge: '#FF6B9D',
};

/** Hexagon-Signet (das App-Icon) als Wasserzeichen unten in der Ecke. */
function zeichneSignet(x, cx, cy, r, farbe) {
  const ecken = [];
  for (let i = 0; i < 6; i++) {
    const a = (-90 + i * 60) * Math.PI / 180;
    ecken.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  x.strokeStyle = farbe;
  x.lineWidth = Math.max(1.5, r * 0.17);
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(ecken[0][0], ecken[0][1]);
  for (let i = 1; i < 6; i++) x.lineTo(ecken[i][0], ecken[i][1]);
  x.closePath();
  x.stroke();
  x.fillStyle = farbe;
  x.beginPath();
  x.arc(cx, cy, r * 0.23, 0, Math.PI * 2);
  x.fill();
}

/**
 * Highlights in zwei Bereiche aufteilen: echte Rekorde (pr) und
 * Steigerungen zum letzten Mal. Leere Bereiche fallen weg.
 *
 * Vorher standen beide gemischt unter „HIGHLIGHTS", nur am 🏆/↑ zu
 * unterscheiden. Nach einer Pause (krank, Urlaub) war dann jede Rückkehr
 * Richtung altes Gewicht ein Highlight — 12,5 → 15 kg sah aus wie ein
 * Erfolg derselben Klasse wie ein neues Top-Gewicht.
 */
export function highlightBereiche(highlights) {
  const liste = highlights ?? [];
  return [
    { titel: 'REKORDE', betont: true, eintraege: liste.filter(h => h.pr) },
    { titel: 'STEIGERUNGEN ZUM LETZTEN MAL', betont: false, eintraege: liste.filter(h => !h.pr) },
  ].filter(b => b.eintraege.length);
}

/**
 * Zeichnet eine Session-Karte auf ein Canvas und gibt es zurück.
 * daten: {
 *   titel, datum, volumenText,
 *   zeilen: [{ name, detail }],            // Übungen mit Sätzen
 *   highlights: [{ name, text, pr }],      // optional
 *   notiz,                                 // optional
 * }
 */
export function zeichneKarte(daten) {
  const B = 3;                     // Skalierung für Schärfe (Retina)
  const breite = 500;
  const pad = 28;
  // Akzentfarbe nach Modul (Standard: Kraft-Lime)
  const akzent = AKZENT[daten.modul] ?? FARBE.akzent;
  const akzentRgb = hexZuRgb(akzent);
  // Höhe dynamisch grob schätzen (+38 für die Signet-Zeile unten)
  let h = 200 + daten.zeilen.length * 46
    + highlightBereiche(daten.highlights).reduce((h, b) => h + 30 + b.eintraege.length * 26, 0)
    + (daten.rueckblick?.length ? 30 + daten.rueckblick.length * 26 : 0)
    + (daten.notiz ? 60 : 0) + 60 + 38;
  const hoehe = h;

  const c = document.createElement('canvas');
  c.width = breite * B; c.height = hoehe * B;
  const x = c.getContext('2d');
  x.scale(B, B);

  // Hintergrund
  x.fillStyle = FARBE.bg; x.fillRect(0, 0, breite, hoehe);
  // Karte
  rundRect(x, 12, 12, breite - 24, hoehe - 24, 22);
  x.fillStyle = FARBE.karte; x.fill();
  // Akzent-Schimmer oben rechts — auf die runde Kartenform geclippt,
  // damit er der Rundung folgt und nicht als hartes Rechteck übersteht.
  x.save();
  rundRect(x, 12, 12, breite - 24, hoehe - 24, 22);
  x.clip();
  const grad = x.createRadialGradient(breite - 60, 10, 10, breite - 60, 10, 260);
  grad.addColorStop(0, `rgba(${akzentRgb},0.16)`); grad.addColorStop(1, `rgba(${akzentRgb},0)`);
  x.fillStyle = grad; x.fillRect(12, 12, breite - 24, 260);
  x.restore();

  let y = pad + 22;
  // Eyebrow links + Datum rechts auf einer Zeile (wie Gym-App)
  x.fillStyle = akzent;
  x.font = '600 12px Sora, sans-serif';
  x.fillText(daten.eyebrow ?? 'TRAINING', pad + 6, y);
  x.textAlign = 'right';
  x.fillStyle = FARBE.dim; x.font = '400 13px Sora, sans-serif';
  x.fillText(daten.datum, breite - pad - 6, y);
  x.textAlign = 'left';
  y += 32;
  // Titel — passt sich an: erst Schrift verkleinern (30→20px), dann als
  // Notbremse mit … kürzen. So bleibt ein langer Tourname in einer Zeile,
  // ohne aus der Karte zu laufen oder umzubrechen.
  x.fillStyle = FARBE.text;
  x.textAlign = 'left';
  const maxTitelBreite = breite - 2 * pad - 8;
  const titel = passeText(x, daten.titel, maxTitelBreite, { gewicht: 800, groesse: 30, minGroesse: 20, familie: '"Bricolage Grotesque", sans-serif' });
  x.fillText(titel, pad + 4, y);
  y += 30;
  // Trainingsvolumen als eigene Zeile: Label + Wert nebeneinander
  x.fillStyle = FARBE.text; x.font = '600 13px Sora, sans-serif';
  x.globalAlpha = 0.7;
  x.fillText(daten.volumenLabel ?? 'TRAININGSVOLUMEN', pad + 6, y);
  x.globalAlpha = 1;
  x.textAlign = 'right';
  x.fillStyle = akzent; x.font = '800 24px "Bricolage Grotesque", sans-serif';
  x.fillText(daten.volumenText, breite - pad - 6, y + 2);
  x.textAlign = 'left';
  y += 24;

  // Optionale zweite Kennzahl direkt unter dem Hero (z.B. Höhenmeter beim
  // Wandern): prominenter als die normale Zeilenliste, aber unter dem Hero.
  if (daten.heroSub) {
    x.fillStyle = FARBE.dim; x.font = '600 12px Sora, sans-serif';
    x.globalAlpha = 0.7;
    x.fillText(daten.heroSub.label, pad + 6, y);
    x.globalAlpha = 1;
    x.textAlign = 'right';
    x.fillStyle = FARBE.text; x.font = '700 15px "Bricolage Grotesque", sans-serif';
    x.fillText(daten.heroSub.wert, breite - pad - 6, y);
    x.textAlign = 'left';
    y += 22;
  }

  // Trennlinie
  linie(x, pad, y, breite - pad, y); y += 24;

  // Übungen
  x.font = '400 15px Sora, sans-serif';
  for (const z of daten.zeilen) {
    x.fillStyle = FARBE.text; x.font = '600 15px Sora, sans-serif';
    x.fillText(kurz(z.name, 34), pad + 4, y);
    y += 20;
    x.fillStyle = FARBE.dim; x.font = '400 13px Sora, sans-serif';
    x.fillText(kurz(z.detail, 46), pad + 4, y);
    y += 26;
  }

  // Highlights: Rekorde in der Akzentfarbe, Steigerungen ruhiger darunter.
  for (const bereich of highlightBereiche(daten.highlights)) {
    y += 6; linie(x, pad, y, breite - pad, y); y += 24;
    x.fillStyle = bereich.betont ? akzent : FARBE.dim;
    x.font = '600 12px Sora, sans-serif';
    x.fillText(bereich.titel, pad + 4, y); y += 24;
    for (const hl of bereich.eintraege) {
      x.font = '15px Sora, sans-serif';
      x.fillStyle = FARBE.text;
      const icon = bereich.betont ? '🏆 ' : '↑ ';
      x.fillText(kurz(icon + hl.name, 30), pad + 4, y);
      x.fillStyle = bereich.betont ? akzent : FARBE.text;
      x.textAlign = 'right';
      x.font = bereich.betont ? '600 14px Sora, sans-serif' : '500 14px Sora, sans-serif';
      x.fillText(hl.text, breite - pad - 6, y);
      x.textAlign = 'left';
      y += 26;
    }
  }

  // Tagesrückblick (gebündelte Kennzahlen)
  if (daten.rueckblick?.length) {
    y += 6; linie(x, pad, y, breite - pad, y); y += 24;
    x.fillStyle = akzent; x.font = '600 12px Sora, sans-serif';
    x.fillText('TAGESRÜCKBLICK', pad + 4, y); y += 24;
    for (const r of daten.rueckblick) {
      x.fillStyle = FARBE.text; x.font = '15px Sora, sans-serif';
      x.fillText(kurz(`${r.icon}  ${r.text}`, 40), pad + 4, y);
      y += 26;
    }
  }

  // Notiz
  if (daten.notiz) {
    y += 6; linie(x, pad, y, breite - pad, y); y += 22;
    x.fillStyle = FARBE.dim; x.font = 'italic 13px Sora, sans-serif';
    for (const zeile of umbrechen(daten.notiz, 52).slice(0, 2)) {
      x.fillText(zeile, pad + 4, y); y += 20;
    }
  }

  // Wasserzeichen unten links: Hexagon-Signet + App-Name.
  // Sitzt am unteren Kartenrand, nicht am Textfluss — dadurch immer an
  // derselben Stelle, egal wie lang die Karte wird.
  const wzY = hoehe - 34;
  zeichneSignet(x, pad + 14, wzY, 10, akzent);
  x.globalAlpha = 0.55;
  x.fillStyle = FARBE.dim;
  x.font = '600 11px Sora, sans-serif';
  x.textAlign = 'left';
  x.fillText('ALL-IN-ONE', pad + 32, wzY + 4);
  x.globalAlpha = 1;

  return c;
}

/** Karte teilen (Web Share API) oder als PNG herunterladen. */
export async function teileKarte(daten, dateiname = 'training.png') {
  return teileBild(zeichneKarte(daten), dateiname, daten.titel);
}

/**
 * Jahresrückblick als Story-Bild (Hochformat 9:16, passt in den
 * WhatsApp-/Instagram-Status). Bekommt fertige Anzeige-Daten aus
 * rueckblickTeilenDaten(): { jahr, kacheln:[{wert,label}], zeilen:[{label,wert}], typ:{emoji,name} }.
 */
export function zeichneRueckblickKarte(d) {
  const B = 3, breite = 360, hoehe = 640, pad = 26;
  const akzent = FARBE.akzent, akzentRgb = hexZuRgb(akzent);
  const c = document.createElement('canvas');
  c.width = breite * B; c.height = hoehe * B;
  const x = c.getContext('2d');
  x.scale(B, B);

  x.fillStyle = FARBE.bg; x.fillRect(0, 0, breite, hoehe);
  rundRect(x, 10, 10, breite - 20, hoehe - 20, 24);
  x.fillStyle = FARBE.karte; x.fill();
  x.save();
  rundRect(x, 10, 10, breite - 20, hoehe - 20, 24);
  x.clip();
  const grad = x.createRadialGradient(breite - 40, 20, 10, breite - 40, 20, 320);
  grad.addColorStop(0, `rgba(${akzentRgb},0.20)`); grad.addColorStop(1, `rgba(${akzentRgb},0)`);
  x.fillStyle = grad; x.fillRect(10, 10, breite - 20, 340);
  x.restore();

  let y = pad + 26;
  x.fillStyle = akzent; x.font = '600 12px Sora, sans-serif';
  x.fillText('MEIN TRAININGSJAHR', pad + 4, y);
  y += 54;
  x.fillStyle = FARBE.text; x.font = '800 58px "Bricolage Grotesque", sans-serif';
  x.fillText(String(d.jahr), pad + 2, y);
  y += 26;

  // Kacheln: 2 × 2 große Zahlen
  const spalte = (breite - 2 * pad - 10) / 2;
  d.kacheln.forEach((k, i) => {
    const kx = pad + (i % 2) * (spalte + 10);
    const ky = y + Math.floor(i / 2) * 84;
    rundRect(x, kx, ky, spalte, 74, 14);
    x.fillStyle = 'rgba(255,255,255,0.05)'; x.fill();
    x.fillStyle = akzent;
    x.fillText(passeText(x, k.wert, spalte - 28, { gewicht: 800, groesse: 28, minGroesse: 18, familie: '"Bricolage Grotesque", sans-serif' }), kx + 14, ky + 38);
    x.fillStyle = FARBE.dim;
    x.fillText(passeText(x, k.label, spalte - 28, { gewicht: 500, groesse: 12, minGroesse: 10, familie: 'Sora, sans-serif' }), kx + 14, ky + 58);
  });
  y += Math.ceil(d.kacheln.length / 2) * 84 + 14;

  // Zeilen: Label links, Wert rechts
  for (const z of d.zeilen) {
    linie(x, pad, y, breite - pad, y); y += 24;
    x.fillStyle = FARBE.dim; x.font = '500 12px Sora, sans-serif';
    const label = z.label.toUpperCase();
    x.fillText(label, pad + 4, y);
    // Platz für den Wert = Zeile minus Label minus Abstand
    const platz = breite - 2 * pad - 8 - x.measureText(label).width - 14;
    x.textAlign = 'right'; x.fillStyle = FARBE.text;
    x.fillText(passeText(x, z.wert, platz, { gewicht: 600, groesse: 14, minGroesse: 11, familie: 'Sora, sans-serif',
      ende: z.zusatz ? ` ${z.zusatz}` : '' }), breite - pad - 4, y);
    x.textAlign = 'left';
    y += 14;
  }

  // Trainings-Typ unten, groß
  const typY = hoehe - 110;
  linie(x, pad, typY - 26, breite - pad, typY - 26);
  x.fillStyle = FARBE.dim; x.font = '600 11px Sora, sans-serif';
  x.fillText('MEIN TRAININGS-TYP', pad + 4, typY - 4);
  x.fillStyle = FARBE.text;
  x.fillText(passeText(x, `${d.typ.emoji} ${d.typ.name}`, breite - 2 * pad - 6, { gewicht: 800, groesse: 24, minGroesse: 18, familie: '"Bricolage Grotesque", sans-serif' }), pad + 2, typY + 26);

  const wzY = hoehe - 36;
  zeichneSignet(x, pad + 14, wzY, 10, akzent);
  x.globalAlpha = 0.55; x.fillStyle = FARBE.dim; x.font = '600 11px Sora, sans-serif';
  x.fillText('ALL-IN-ONE', pad + 32, wzY + 4);
  x.globalAlpha = 1;
  return c;
}

/** Ein fertiges Canvas teilen (Web Share API) oder als PNG herunterladen. */
export async function teileBild(canvas, dateiname, titel) {
  const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Bild konnte nicht erzeugt werden.');
  const file = new File([blob], dateiname, { type: 'image/png' });

  // Erst Web Share (Handy: WhatsApp, Mail, …)
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: titel });
      return 'geteilt';
    } catch (err) {
      if (err.name === 'AbortError') return 'abgebrochen';
      // sonst: Fallback Download
    }
  }
  // Fallback: Download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = dateiname; a.click();
  URL.revokeObjectURL(url);
  return 'heruntergeladen';
}

// --- Helfer ---
/** '#CDFD34' → '205,253,52' (für rgba()-Strings) */
function hexZuRgb(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

function rundRect(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}
function linie(x, x1, y1, x2, y2) {
  x.strokeStyle = FARBE.linie; x.lineWidth = 1;
  x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke();
}
/**
 * Text in `maxBreite` einpassen: erst die Schrift schrittweise bis `minGroesse`
 * verkleinern, reicht das nicht, mit … kürzen. Setzt `x.font` passend und
 * gibt den zu zeichnenden Text zurück. Misst echte Breiten statt Zeichen zu
 * zählen — „WWW" ist breiter als „iii".
 */
export function passeText(x, text, maxBreite, { gewicht, groesse, minGroesse, familie, ende = '' }) {
  // `ende` wird nie gekürzt (z. B. „ +2" hinter einem langen Namen).
  let t = String(text ?? '');
  const setze = (g) => { x.font = `${gewicht} ${g}px ${familie}`; };
  let g = groesse; setze(g);
  while (x.measureText(t + ende).width > maxBreite && g > minGroesse) setze(--g);
  if (x.measureText(t + ende).width > maxBreite) {
    while (t.length > 1 && x.measureText(t + '…' + ende).width > maxBreite) t = t.slice(0, -1);
    t = t.replace(/\s+$/, '') + '…';
  }
  return t + ende;
}

function kurz(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function umbrechen(s, n) {
  const worte = String(s).split(/\s+/); const zeilen = []; let z = '';
  for (const w of worte) {
    if ((z + ' ' + w).trim().length > n) { if (z) zeilen.push(z); z = w; }
    else z = (z + ' ' + w).trim();
  }
  if (z) zeilen.push(z);
  return zeilen;
}
