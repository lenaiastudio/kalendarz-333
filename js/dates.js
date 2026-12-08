// Daty liczone w lokalnym czasie urządzenia. Dzień adopcji to dzień 1.

export const LAST_DAY = 90;

export function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function todayISO() {
  return toISODate(new Date());
}

export function addDays(d, n) {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return r;
}

// Numer dnia dla podanej daty (domyślnie dziś). Może być <= 0 przed przyjazdem.
export function dayNumber(adoptedISO, onISO = todayISO()) {
  const a = parseISODate(adoptedISO);
  const t = parseISODate(onISO);
  return Math.round((t - a) / 86400000) + 1;
}

export function dateOfDay(adoptedISO, day) {
  return addDays(parseISODate(adoptedISO), day - 1);
}

export function stageOf(day) {
  if (day <= 3) return 1;
  if (day <= 21) return 2;
  return 3;
}

const fmt = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });

export function formatDate(d) { return fmt.format(d); }
export function formatDateShort(d) { return fmtShort.format(d); }

// "1 dzień", "2 dni", "5 dni"
export function pluralDni(n) {
  return n === 1 ? '1 dzień' : `${n} dni`;
}
