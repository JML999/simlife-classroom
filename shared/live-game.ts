/**
 * Bean Market — shared constants and pure helpers (client + server).
 * See LIVE_GAME_PLAN.md.
 */

/** Beans are integer hundredths, the same discipline as cents elsewhere. */
export const BEAN = 100;
export const DEFAULT_STARTING_CENTS = 20 * BEAN;
export const DEFAULT_ROUNDS = 10;
export const DEFAULT_SECONDS_PER_ROUND = 90;

/** Basis points: 10,000 bp = 100%. */
export const BP = 10_000;

/** Savings grows the same amount every round, always. */
export const SAVINGS_BP = 200; // +2%

/**
 * The default market deck, in basis points, in teaching order: a couple of
 * ordinary years first so the shape is learnable, the crash at round 6 so the
 * debrief has something to point at, and a recovery after it so nobody leaves
 * believing a crash is permanent.
 */
export const DEFAULT_OUTCOMES: number[] = [
  1200,  // 1  +12%  average year
   500,  // 2   +5%  slow year
  2000,  // 3  +20%  good year
  -500,  // 4   -5%  dip
  3500,  // 5  +35%  boom
 -4000,  // 6  -40%  CRASH
  1500,  // 7  +15%  recovery begins
 -1500,  // 8  -15%  bad year
  2500,  // 9  +25%  strong year
   800,  // 10  +8%  ordinary year
];

export interface Allocation { savings: number; market: number; cash: number }

/** Percents must be three non-negative whole numbers totalling 100. */
export function allocationError(a: Allocation): string | null {
  for (const [k, v] of Object.entries(a)) {
    if (!Number.isInteger(v) || v < 0 || v > 100) return `${k} must be a whole number between 0 and 100.`;
  }
  if (a.savings + a.market + a.cash !== 100) return "The three choices must add up to 100%.";
  return null;
}

/**
 * Resolve one round for one student.
 *
 * Each bucket is rounded once, then summed, so the three numbers a student
 * sees always add up to the total that gets stored. Rounding the total
 * instead would leave the displayed parts disagreeing with the whole.
 */
export function resolveRound(openingCents: number, a: Allocation, marketBp: number): {
  savingsCents: number; marketCents: number; cashCents: number; closingCents: number;
} {
  const slice = (pct: number) => Math.round((openingCents * pct) / 100);
  const savingsCents = Math.round(slice(a.savings) * (1 + SAVINGS_BP / BP));
  const marketCents  = Math.round(slice(a.market)  * (1 + marketBp / BP));
  const cashCents    = slice(a.cash);
  return { savingsCents, marketCents, cashCents, closingCents: savingsCents + marketCents + cashCents };
}

/** A student who submitted nothing sits the round out in cash. */
export const ALL_CASH: Allocation = { savings: 0, market: 0, cash: 100 };

export function formatBeans(cents: number): string {
  return (cents / BEAN).toFixed(2);
}

export function formatBp(bp: number): string {
  return `${bp >= 0 ? "+" : "−"}${(Math.abs(bp) / 100).toFixed(0)}%`;
}

/** Short label for the projector. */
export function outcomeLabel(bp: number): string {
  if (bp <= -3000) return "CRASH";
  if (bp < 0) return "Down year";
  if (bp === 0) return "Flat";
  if (bp >= 3000) return "Boom";
  if (bp >= 1500) return "Strong year";
  return "Ordinary year";
}
