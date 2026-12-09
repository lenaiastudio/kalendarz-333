// Długość etapów dla konkretnego psa.
// Reguła: wyciszenie dni 1–3, rytm domu dni 4–21, zaufanie dni 22–90.
// Opiekun może etapy wydłużyć (nie skrócić). Karty są wtedy rozciągane:
// dzień psa przeliczamy na dzień reguły, więc żadna karta nie przepada.

import { cardForDay } from './cards.js';

export const BASE = [3, 18, 69];
export const MAX = [14, 60, 160];
const RULE = [[1, 3], [4, 21], [22, 90]];

export function lengths(p) {
  const l = (p && Array.isArray(p.stageLens)) ? p.stageLens : [];
  return BASE.map((b, i) => {
    const v = Number.isInteger(l[i]) ? l[i] : b;
    return Math.min(MAX[i], Math.max(b, v));
  });
}

export function makePlan(p, cards) {
  const L = lengths(p);
  const ends = [L[0], L[0] + L[1], L[0] + L[1] + L[2]];
  const starts = [1, ends[0] + 1, ends[1] + 1];
  const last = ends[2];

  const stageOf = d => (d <= ends[0] ? 1 : d <= ends[1] ? 2 : 3);

  // Dzień psa -> dzień reguły (1–90).
  const ruleDay = d => {
    if (d < 1) return 1;
    if (d > last) return 90;
    const i = stageOf(d) - 1;
    const [bf, bt] = RULE[i];
    const len = ends[i] - starts[i] + 1;
    const blen = bt - bf + 1;
    const k = Math.ceil(((d - starts[i] + 1) * blen) / len);
    return bf - 1 + Math.min(blen, Math.max(1, k));
  };

  const card = d => cardForDay(cards, ruleDay(d));

  // Zakres dni psa, w których obowiązuje ta sama karta.
  const span = d => {
    const c = card(d);
    let a = d, b = d;
    while (a > 1 && card(a - 1) === c) a--;
    while (b < last && card(b + 1) === c) b++;
    return [a, b];
  };

  return {
    L, ends, starts, last, stageOf, ruleDay, card, span,
    adjusted: L.some((x, i) => x !== BASE[i]),
  };
}
