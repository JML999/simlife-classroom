/**
 * Bean Market — the live in-class game engine.
 *
 * Design notes that matter (full version in LIVE_GAME_PLAN.md):
 *
 * - NO SERVER TIMER. `round_ends_at` is a timestamp; the round resolves on the
 *   first request after it passes, or when the teacher advances. Render's free
 *   instance sleeps and restarts, so an in-process timer would die exactly
 *   when a class depends on it. A timestamp survives restarts, late joins and
 *   locked phones.
 * - ONE OUTCOME PER ROUND, shared by the whole class, decided when the game is
 *   created. Identical market, different results, because of allocation.
 * - NO SUBMISSION = 100% CASH. They keep their beans and stay on the board.
 *   Dropping someone for being slow punishes a Chromebook, not a decision.
 * - This game never touches real SimLife balances.
 */
import { q, one, run, withTx, ensureColumn, newId, nowIso, type Tx } from "./db.js";
import {
  DEFAULT_OUTCOMES, DEFAULT_EXPENSES, DEFAULT_ROUNDS, DEFAULT_SECONDS_PER_ROUND, DEFAULT_STARTING_CENTS,
  ALL_CASH, allocationError, resolveRound, payExpense, type Allocation, type Expense,
} from "../shared/live-game.js";

/**
 * Columns added to tables that already existed before expenses shipped.
 *
 * `CREATE TABLE IF NOT EXISTS` is a no-op against a table that is already
 * there, so putting these in the schema body only works for a database built
 * from scratch. Any database that had already run a game — which is every
 * real one — needs the ALTER. Without it createGame fails on INSERT and every
 * round resolution throws "no such column: expense_cents".
 *
 * Called from boot() alongside the other column migrations, and covered by a
 * test that builds the pre-expenses tables and upgrades them.
 */
export async function ensureGameColumns(): Promise<void> {
  await ensureColumn("game_sessions", "expenses", "TEXT NOT NULL DEFAULT '[]'");
  await ensureColumn("game_actions", "expense_cents", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("game_actions", "expense_detail", "TEXT");
}

export class GameError extends Error {
  code: "NOT_FOUND" | "INVALID_INPUT" | "CLOSED" | "ALREADY_RUNNING";
  constructor(code: GameError["code"], msg: string) { super(msg); this.code = code; }
}
// A function DECLARATION (not a const arrow) so TypeScript treats a call as
// never-returning and narrows the code after it.
function fail(code: GameError["code"], msg: string): never { throw new GameError(code, msg); }

export interface GameSession {
  id: string; classId: string; status: "running" | "ended";
  roundCount: number; secondsPerRound: number; startingCents: number;
  currentRound: number; roundEndsAt: string | null; outcomes: number[]; expenses: Expense[];
  createdAt: string; endedAt: string | null;
}

function toSession(r: any): GameSession {
  return {
    id: r.id, classId: r.class_id, status: r.status,
    roundCount: r.round_count, secondsPerRound: r.seconds_per_round,
    startingCents: r.starting_cents, currentRound: r.current_round,
    roundEndsAt: r.round_ends_at, outcomes: JSON.parse(r.outcomes), expenses: JSON.parse(r.expenses || "[]"),
    createdAt: r.created_at, endedAt: r.ended_at,
  };
}

// ---------------------------------------------------------------------------
// Creating
// ---------------------------------------------------------------------------

export async function createGame(opts: {
  classId: string; createdBy?: string | null;
  roundCount?: number; secondsPerRound?: number; startingCents?: number;
  outcomes?: number[]; expenses?: Expense[];
}): Promise<GameSession> {
  const roundCount = opts.roundCount ?? DEFAULT_ROUNDS;
  const secondsPerRound = opts.secondsPerRound ?? DEFAULT_SECONDS_PER_ROUND;
  const startingCents = opts.startingCents ?? DEFAULT_STARTING_CENTS;
  if (!Number.isInteger(roundCount) || roundCount < 1 || roundCount > 30) fail("INVALID_INPUT", "Between 1 and 30 rounds.");
  if (!Number.isInteger(secondsPerRound) || secondsPerRound < 10 || secondsPerRound > 1800) fail("INVALID_INPUT", "Between 10 and 1800 seconds per round.");
  if (!Number.isInteger(startingCents) || startingCents <= 0) fail("INVALID_INPUT", "Starting beans must be positive.");

  const outcomes = (opts.outcomes && opts.outcomes.length ? opts.outcomes : DEFAULT_OUTCOMES).slice();
  if (!outcomes.every((n) => Number.isInteger(n) && n > -10_000 && n <= 100_000)) {
    fail("INVALID_INPUT", "Each market outcome must be a whole number of basis points above -100%.");
  }
  // Repeat the deck if the game runs longer than it; a 15-round game should
  // not stop having a market on round 11.
  while (outcomes.length < roundCount) outcomes.push(...(opts.outcomes?.length ? opts.outcomes : DEFAULT_OUTCOMES));
  outcomes.length = roundCount;

  // One live game per class. A second would split the room in half.
  const live = await one<any>(`SELECT id FROM game_sessions WHERE class_id = ? AND status = 'running'`, [opts.classId]);
  if (live) fail("ALREADY_RUNNING", "This class already has a game running. End it first.");

  // Bills are fixed at creation too, so the teacher sees the whole game -- the
  // market AND the shocks -- before any of it happens.
  const expenses = (opts.expenses ?? DEFAULT_EXPENSES)
    .filter((e) => Number.isInteger(e.round) && e.round >= 1 && e.round <= roundCount
                && Number.isInteger(e.cents) && e.cents > 0);

  const id = newId("game");
  const endsAt = new Date(Date.now() + secondsPerRound * 1000).toISOString();
  await run(
    `INSERT INTO game_sessions (id, class_id, status, round_count, seconds_per_round, starting_cents,
       current_round, round_ends_at, outcomes, expenses, created_by, created_at)
     VALUES (?, ?, 'running', ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    [id, opts.classId, roundCount, secondsPerRound, startingCents, endsAt,
     JSON.stringify(outcomes), JSON.stringify(expenses), opts.createdBy ?? null, nowIso()],
  );
  return (await getGame(id))!;
}

export async function getGame(id: string): Promise<GameSession | null> {
  const r = await one<any>(`SELECT * FROM game_sessions WHERE id = ?`, [id]);
  return r ? toSession(r) : null;
}

export async function liveGameFor(classId: string): Promise<GameSession | null> {
  const r = await one<any>(
    `SELECT * FROM game_sessions WHERE class_id = ? AND status = 'running' ORDER BY created_at DESC LIMIT 1`,
    [classId]);
  return r ? toSession(r) : null;
}

// ---------------------------------------------------------------------------
// Balances
// ---------------------------------------------------------------------------

/** Newest resolved closing balance, or the starting stake. */
export async function balanceFor(session: GameSession, userId: string): Promise<number> {
  const r = await one<{ closing_cents: number }>(
    `SELECT closing_cents FROM game_actions
      WHERE session_id = ? AND user_id = ? AND closing_cents IS NOT NULL
      ORDER BY round_no DESC LIMIT 1`,
    [session.id, userId]);
  return r?.closing_cents ?? session.startingCents;
}

async function rosterOf(classId: string): Promise<{ id: string; name: string }[]> {
  return q<{ id: string; name: string }>(
    `SELECT id, name FROM users WHERE role = 'student' AND class_id = ? ORDER BY name`, [classId]);
}

// ---------------------------------------------------------------------------
// Allocating
// ---------------------------------------------------------------------------

export async function allocate(opts: {
  sessionId: string; userId: string; allocation: Allocation;
  /** The round the student believes they are answering. */
  forRound?: number;
}): Promise<void> {
  const session = await getGame(opts.sessionId);
  if (!session || session.status !== "running") fail("NOT_FOUND", "No game is running.");
  const err = allocationError(opts.allocation);
  if (err) fail("INVALID_INPUT", err);
  // Resolve first: if the deadline has passed, this submission is late.
  await settleDue(session.id);
  const fresh = (await getGame(opts.sessionId))!;
  if (fresh.status !== "running") fail("CLOSED", "The game has ended.");
  if (fresh.roundEndsAt && Date.parse(fresh.roundEndsAt) <= Date.now()) fail("CLOSED", "That round has closed.");
  // A submission that arrives a moment after the buzzer must NOT be applied to
  // the round that just opened. Settling above may have advanced the round, and
  // without this the student's answer for round N silently becomes their answer
  // for round N+1 -- chosen before they ever saw round N's result.
  if (opts.forRound != null && opts.forRound !== fresh.currentRound) {
    fail("CLOSED", "That round closed before your answer arrived. Your beans sat in cash for it.");
  }

  const opening = await balanceFor(fresh, opts.userId);
  const a = opts.allocation;
  const existing = await one<{ id: string }>(
    `SELECT id FROM game_actions WHERE session_id = ? AND round_no = ? AND user_id = ?`,
    [fresh.id, fresh.currentRound, opts.userId]);
  if (existing) {
    // Changing your mind before the buzzer is allowed and is not a new row.
    await run(
      `UPDATE game_actions SET savings_pct = ?, market_pct = ?, cash_pct = ?, opening_cents = ?, submitted_at = ?
        WHERE id = ? AND resolved_at IS NULL`,
      [a.savings, a.market, a.cash, opening, nowIso(), existing.id]);
    return;
  }
  await run(
    `INSERT INTO game_actions (id, session_id, round_no, user_id, savings_pct, market_pct, cash_pct,
       opening_cents, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId("gact"), fresh.id, fresh.currentRound, opts.userId, a.savings, a.market, a.cash, opening, nowIso()]);
}

// ---------------------------------------------------------------------------
// Resolving
// ---------------------------------------------------------------------------

/**
 * Resolve the current round for every student in the class and move on.
 * Idempotent: a round already carrying resolved rows is not resolved twice,
 * which matters because several polling clients can trigger this at once.
 */
export async function resolveCurrentRound(sessionId: string, opts: { advance?: boolean } = {}): Promise<GameSession> {
  return withTx(async (t: Tx) => {
    const r = await t.one<any>(`SELECT * FROM game_sessions WHERE id = ?`, [sessionId]);
    if (!r) fail("NOT_FOUND", "No such game.");
    const session = toSession(r);
    if (session.status !== "running") return session;

    const round = session.currentRound;
    const marketBp = session.outcomes[round - 1] ?? 0;
    const bill = session.expenses.find((e) => e.round === round);
    const expenseCents = bill?.cents ?? 0;
    const expenseLabel = bill?.label ?? "";
    const already = await t.one<{ n: number }>(
      `SELECT COUNT(*) AS n FROM game_actions WHERE session_id = ? AND round_no = ? AND resolved_at IS NOT NULL`,
      [session.id, round]);

    if (Number(already?.n ?? 0) === 0) {
      const roster = await t.q<{ id: string; name: string }>(
        `SELECT id, name FROM users WHERE role = 'student' AND class_id = ? ORDER BY name`, [session.classId]);
      const submitted = await t.q<any>(
        `SELECT * FROM game_actions WHERE session_id = ? AND round_no = ?`, [session.id, round]);
      const byUser = new Map(submitted.map((s: any) => [s.user_id, s]));
      const when = nowIso();

      for (const student of roster) {
        const row = byUser.get(student.id);
        const prior = await t.one<{ closing_cents: number }>(
          `SELECT closing_cents FROM game_actions WHERE session_id = ? AND user_id = ? AND closing_cents IS NOT NULL
            ORDER BY round_no DESC LIMIT 1`, [session.id, student.id]);
        const opening = row ? row.opening_cents : (prior?.closing_cents ?? session.startingCents);
        const alloc: Allocation = row
          ? { savings: row.savings_pct, market: row.market_pct, cash: row.cash_pct }
          : ALL_CASH;
        // The market moves first, THEN the bill lands. That ordering is the
        // lesson: a student with no Safe money pays for the crash round by
        // selling Growth at the bottom.
        const grown = resolveRound(opening, alloc, marketBp);
        let closingCents = grown.closingCents;
        let detail: any = null;
        if (expenseCents > 0) {
          const paid = payExpense(grown, expenseCents);
          closingCents = paid.closingCents;
          detail = {
            label: expenseLabel, cents: expenseCents,
            fromCash: paid.paidFromCash, fromSteady: paid.paidFromSavings,
            fee: paid.feeCents, soldGrowth: paid.soldFromMarket,
            shortfall: paid.shortfallCents, penalty: paid.penaltyCents,
          };
        }

        if (row) {
          await t.run(
            `UPDATE game_actions SET opening_cents = ?, closing_cents = ?, expense_cents = ?, expense_detail = ?, resolved_at = ? WHERE id = ?`,
            [opening, closingCents, expenseCents, detail ? JSON.stringify(detail) : null, when, row.id]);
        } else {
          // A row is written even for a student who did nothing, so the
          // leaderboard and the debrief both show the whole class.
          await t.run(
            `INSERT INTO game_actions (id, session_id, round_no, user_id, savings_pct, market_pct, cash_pct,
               opening_cents, closing_cents, expense_cents, expense_detail, submitted_at, resolved_at)
             VALUES (?, ?, ?, ?, 0, 0, 100, ?, ?, ?, ?, NULL, ?)`,
            [newId("gact"), session.id, round, student.id, opening, closingCents,
             expenseCents, detail ? JSON.stringify(detail) : null, when]);
        }
      }
    }

    if (!opts.advance) return (await t.one<any>(`SELECT * FROM game_sessions WHERE id = ?`, [sessionId]).then(toSession));

    if (round >= session.roundCount) {
      await t.run(`UPDATE game_sessions SET status = 'ended', round_ends_at = NULL, ended_at = ? WHERE id = ?`,
        [nowIso(), session.id]);
    } else {
      const endsAt = new Date(Date.now() + session.secondsPerRound * 1000).toISOString();
      await t.run(`UPDATE game_sessions SET current_round = ?, round_ends_at = ? WHERE id = ?`,
        [round + 1, endsAt, session.id]);
    }
    return toSession(await t.one<any>(`SELECT * FROM game_sessions WHERE id = ?`, [sessionId]));
  });
}

/**
 * If the deadline has passed, resolve and open the next round. Called at the
 * top of every read, which is what makes a timed game work with no timer.
 */
export async function settleDue(sessionId: string): Promise<GameSession | null> {
  const session = await getGame(sessionId);
  if (!session || session.status !== "running") return session;
  if (!session.roundEndsAt || Date.parse(session.roundEndsAt) > Date.now()) return session;
  return resolveCurrentRound(sessionId, { advance: true });
}

export async function advance(sessionId: string): Promise<GameSession> {
  return resolveCurrentRound(sessionId, { advance: true });
}

/** Re-open the current round and throw away what was submitted for it. */
export async function reopenRound(sessionId: string): Promise<GameSession> {
  const session = await getGame(sessionId);
  if (!session) fail("NOT_FOUND", "No such game.");
  if (session.status !== "running") fail("CLOSED", "That game has ended.");
  await run(`DELETE FROM game_actions WHERE session_id = ? AND round_no = ?`, [session.id, session.currentRound]);
  const endsAt = new Date(Date.now() + session.secondsPerRound * 1000).toISOString();
  await run(`UPDATE game_sessions SET round_ends_at = ? WHERE id = ?`, [endsAt, session.id]);
  return (await getGame(session.id))!;
}

export async function endGame(sessionId: string): Promise<GameSession> {
  await resolveCurrentRound(sessionId, { advance: false });
  await run(`UPDATE game_sessions SET status = 'ended', round_ends_at = NULL, ended_at = ? WHERE id = ?`,
    [nowIso(), sessionId]);
  return (await getGame(sessionId))!;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

function secondsRemaining(session: GameSession): number {
  if (session.status !== "running" || !session.roundEndsAt) return 0;
  return Math.max(0, Math.round((Date.parse(session.roundEndsAt) - Date.now()) / 1000));
}

/** What one student's device shows. Never includes anyone else's numbers. */
export async function studentView(classId: string, userId: string) {
  let session = await liveGameFor(classId);
  if (session) session = (await settleDue(session.id)) ?? session;
  if (!session) {
    const last = await one<any>(
      `SELECT * FROM game_sessions WHERE class_id = ? ORDER BY created_at DESC LIMIT 1`, [classId]);
    if (!last) return { game: null };
    session = toSession(last);
  }
  const balance = await balanceFor(session, userId);
  const mine = await one<any>(
    `SELECT savings_pct, market_pct, cash_pct, submitted_at FROM game_actions
      WHERE session_id = ? AND round_no = ? AND user_id = ?`,
    [session.id, session.currentRound, userId]);
  const history = await q<any>(
    `SELECT round_no, savings_pct, market_pct, cash_pct, opening_cents, closing_cents,
            expense_cents, expense_detail
       FROM game_actions WHERE session_id = ? AND user_id = ? AND resolved_at IS NOT NULL
      ORDER BY round_no`, [session.id, userId]);
  return {
    game: {
      id: session.id, status: session.status,
      round: session.currentRound, roundCount: session.roundCount,
      secondsRemaining: secondsRemaining(session),
      balanceCents: balance,
      startingCents: session.startingCents,
      // The current round's outcome is NOT sent while the round is open.
      lastOutcomeBp: session.currentRound > 1 ? session.outcomes[session.currentRound - 2] ?? null : null,
      // Bills are a shock: a student is never told one is coming, only that
      // one landed.
      lastExpense: history.length ? (history[history.length - 1]!.expense_detail
        ? JSON.parse(history[history.length - 1]!.expense_detail) : null) : null,
      finalOutcomeBp: session.status === "ended" ? session.outcomes[session.roundCount - 1] ?? null : null,
      submitted: !!mine?.submitted_at,
      allocation: mine ? { savings: mine.savings_pct, market: mine.market_pct, cash: mine.cash_pct } : null,
      history,
    },
  };
}

export interface LeaderRow {
  userId: string; name: string; balanceCents: number; submitted: boolean; changeCents: number;
}

/** The smart board: leaderboard, controls state, and who still has not answered. */
export async function teacherView(classId: string) {
  let session = await liveGameFor(classId);
  if (session) session = (await settleDue(session.id)) ?? session;
  if (!session) {
    const last = await one<any>(
      `SELECT * FROM game_sessions WHERE class_id = ? ORDER BY created_at DESC LIMIT 1`, [classId]);
    // Always the same shape, so the dashboard never has to branch on it.
    if (!last) return { game: null, leaderboard: [] as LeaderRow[] };
    session = toSession(last);
  }
  const roster = await rosterOf(classId);
  const rows: LeaderRow[] = [];
  for (const s of roster) {
    const balance = await balanceFor(session, s.id);
    const cur = await one<any>(
      `SELECT submitted_at FROM game_actions WHERE session_id = ? AND round_no = ? AND user_id = ?`,
      [session.id, session.currentRound, s.id]);
    rows.push({
      userId: s.id, name: s.name, balanceCents: balance,
      submitted: !!cur?.submitted_at,
      changeCents: balance - session.startingCents,
    });
  }
  rows.sort((a, b) => b.balanceCents - a.balanceCents || a.name.localeCompare(b.name));
  return {
    game: {
      id: session.id, status: session.status,
      round: session.currentRound, roundCount: session.roundCount,
      secondsRemaining: secondsRemaining(session),
      startingCents: session.startingCents,
      secondsPerRound: session.secondsPerRound,
      thisRoundOutcomeBp: session.outcomes[session.currentRound - 1] ?? null,
      thisRoundExpense: session.expenses.find((e) => e.round === session.currentRound) ?? null,
      expenses: session.expenses,
      lastOutcomeBp: session.currentRound > 1 ? session.outcomes[session.currentRound - 2] ?? null : null,
      // The bill that just landed, for the reveal. Distinct from
      // thisRoundExpense, which is the one still coming and must stay off the
      // projector — the teacher's board is facing the class.
      lastExpense: session.currentRound > 1
        ? session.expenses.find((e) => e.round === session.currentRound - 1) ?? null : null,
      outcomes: session.outcomes,
      submittedCount: rows.filter((r) => r.submitted).length,
      playerCount: rows.length,
    },
    leaderboard: rows,
  };
}
