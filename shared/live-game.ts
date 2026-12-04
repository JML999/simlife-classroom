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
export const STEADY_BP = 200; // +2% every round, always

/**
 * Pulling money out of Steady to pay a bill costs a fee, the way breaking a CD
 * or an early retirement withdrawal does. Without it Safe would be pointless:
 * Steady would do everything Safe does and pay 2% for the privilege.
 */
export const STEADY_WITHDRAWAL_FEE_BP = 1000; // 10% of whatever is pulled out

/** Charged once if a bill cannot be covered even after selling everything. */
export const PENALTY_CENTS = 200; // 2.00 beans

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

export interface Expense { round: number; cents: number; label: string }

/**
 * Bills are shocks, not a drumbeat: most rounds have none, so the ones that do
 * land hard. The big one sits on the crash round on purpose — a student with
 * no Safe money has to sell Growth at the bottom to pay it, which is the
 * emergency-fund lesson happening to them rather than being told to them.
 */
export const DEFAULT_EXPENSES: Expense[] = [
  { round: 3, cents: 400, label: "Car repair" },
  { round: 6, cents: 800, label: "Medical bill" },
  { round: 9, cents: 500, label: "Laptop died" },
];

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
  // You cannot invest money you do not have. A student who was driven under
  // zero by a bill they could not cover sits frozen in the hole rather than
  // having their debt quietly shrink in a crash round, which is what
  // percentage growth on a negative number would otherwise do.
  if (openingCents <= 0) {
    return { savingsCents: 0, marketCents: 0, cashCents: openingCents, closingCents: openingCents };
  }
  const slice = (pct: number) => Math.round((openingCents * pct) / 100);
  const savingsCents = Math.round(slice(a.savings) * (1 + STEADY_BP / BP));
  const marketCents  = Math.round(slice(a.market)  * (1 + marketBp / BP));
  const cashCents    = slice(a.cash);
  return { savingsCents, marketCents, cashCents, closingCents: savingsCents + marketCents + cashCents };
}

/**
 * Pay a bill out of the three pots, in order: Safe first (free), then Steady
 * (with the withdrawal fee), then Growth sold at this round's price. If all
 * three are empty the balance goes negative by the shortfall plus a penalty.
 *
 * Returns where the money came from so the student can be shown it, because
 * "you had to sell stock to pay this" is the entire point of the mechanic.
 */
export function payExpense(
  pots: { savingsCents: number; marketCents: number; cashCents: number },
  expenseCents: number,
): {
  savingsCents: number; marketCents: number; cashCents: number; closingCents: number;
  paidFromCash: number; paidFromSavings: number; feeCents: number; soldFromMarket: number;
  shortfallCents: number; penaltyCents: number;
} {
  let { savingsCents, marketCents, cashCents } = pots;
  let owed = Math.max(0, Math.round(expenseCents));
  let paidFromCash = 0, paidFromSavings = 0, feeCents = 0, soldFromMarket = 0;

  const fromCash = Math.min(cashCents, owed);
  cashCents -= fromCash; owed -= fromCash; paidFromCash = fromCash;

  if (owed > 0 && savingsCents > 0) {
    // The fee is taken on top of what is withdrawn, so covering `owed` costs
    // owed * (1 + fee) out of Steady.
    // Integer maths on both sides: dividing by 1.1 in floating point turns
    // 110 into 99.999…, which silently shortchanged a student by a cent.
    const gross = BP + STEADY_WITHDRAWAL_FEE_BP;
    const wanted = Math.ceil((owed * gross) / BP);
    const taken = Math.min(savingsCents, wanted);
    const covered = Math.floor((taken * BP) / gross);
    savingsCents -= taken; owed -= covered;
    paidFromSavings = covered; feeCents = taken - covered;
  }

  if (owed > 0 && marketCents > 0) {
    const sold = Math.min(marketCents, owed);
    marketCents -= sold; owed -= sold; soldFromMarket = sold;
  }

  let penaltyCents = 0;
  const shortfallCents = owed;
  if (owed > 0) { penaltyCents = PENALTY_CENTS; }

  const closingCents = savingsCents + marketCents + cashCents - shortfallCents - penaltyCents;
  return { savingsCents, marketCents, cashCents, closingCents,
           paidFromCash, paidFromSavings, feeCents, soldFromMarket, shortfallCents, penaltyCents };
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
