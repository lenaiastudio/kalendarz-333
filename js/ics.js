// Plik .ics z codziennym przypomnieniem do dnia 90.
// Osobne wydarzenie na każdy dzień, żeby w kalendarzu było widać numer dnia.

import { LAST_DAY as LAST, dateOfDay, dayNumber, todayISO, toISODate } from './dates.js';
import { cardForDay as cardFor } from './cards.js';

function esc(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

// Zawijanie linii do 75 bajtów (RFC 5545), bez dzielenia znaków UTF-8.
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (curLen + l > limit) { out.push(cur); cur = ''; curLen = 0; }
    cur += ch; curLen += l;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function stamp(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

function local(date, hhmm) {
  const [h, m] = hhmm.split(':');
  return toISODate(date).replace(/-/g, '') + 'T' + h.padStart(2, '0') + m.padStart(2, '0') + '00';
}

export function buildICS({ profile, cards, appUrl, plan }) {
  const LAST_DAY = plan ? plan.last : LAST;
  const cardForDay = plan ? (_c, d) => plan.card(d) : cardFor;
  const remindAt = profile.remindAt || '09:00';
  const first = Math.max(1, dayNumber(profile.adopted, todayISO()));
  const now = stamp(new Date());
  const uidBase = profile.adopted.replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 8);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kalendarz 3-3-3//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + esc('Kalendarz 3-3-3: ' + profile.name),
  ];

  for (let day = first; day <= LAST_DAY; day++) {
    const card = cardForDay(cards, day);
    const date = dateOfDay(profile.adopted, day);
    const [h, m] = remindAt.split(':').map(Number);
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m + 10);
    const lead = card.lead.join(' ');
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + uidBase + '-d' + day + '@kalendarz-333',
      'DTSTAMP:' + now,
      'DTSTART:' + local(date, remindAt),
      'DTEND:' + local(end, `${end.getHours()}:${end.getMinutes()}`),
      'SUMMARY:' + esc(`${profile.name} · dzień ${day} z ${LAST_DAY}`),
      'DESCRIPTION:' + esc(`${lead}\n\nKarta dnia: ${appUrl}`),
      'URL:' + appUrl,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + esc(`${profile.name} · dzień ${day}. Zajrzyj do karty dnia.`),
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
