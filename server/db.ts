/**
 * Database layer: Postgres (Supabase) when SIMLIFE_DATABASE_URL is set,
 * otherwise a local file-backed SQLite database via node:sqlite.
 *
 * All SQL is written with `?` placeholders; the pg path rewrites them to
 * $1..$n. The DDL avoids dialect-specific types (TEXT ids, INTEGER money,
 * ISO-8601 TEXT timestamps) so both backends behave identically.
 *
 * Env is read lazily (first use) so tests can point at a temp file.
 */
import crypto from "node:crypto";
import path from "node:path";
import { ROOT } from "./env.js";

export type Dialect = "pg" | "sqlite";

export interface Tx {
  dialect: Dialect;
  q: <T = Record<string, any>>(text: string, params?: unknown[]) => Promise<T[]>;
  one: <T = Record<string, any>>(text: string, params?: unknown[]) => Promise<T | undefined>;
  run: (text: string, params?: unknown[]) => Promise<number>;
}

interface Backend {
  dialect: Dialect;
  q: Tx["q"];
  one: Tx["one"];
  run: Tx["run"];
  tx: <T>(fn: (t: Tx) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

let backend: Backend | null = null;

function placeholders(text: string): string {
  let i = 0;
  return text.replace(/\?/g, () => `$${++i}`);
}

async function makePg(url: string): Promise<Backend> {
  const { Pool, types } = await import("pg");
  // NUMERIC (SUM(amount_cents), SUM(qty_micro)) and BIGINT (COUNT(*)) arrive
  // as strings by default. All ledger math is integer cents/micro-shares at
  // classroom scale — parse as numbers, or string values silently break
  // Number.isInteger checks and === comparisons. (SQLite returns numbers,
  // which is why the test suite never caught this.)
  types.setTypeParser(1700, (v: string) => Number(v));
  types.setTypeParser(types.builtins.INT8, (v: string) => Number(v));
  const pool = new Pool({
    connectionString: url,
    ssl: /supabase\.(co|com)/.test(url) ? { rejectUnauthorized: false } : undefined,
    max: 5,
    // Cycle idle clients quickly: Supabase's pooler kills idle connections, and
    // handing a dead client to a classroom request means a failed load.
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    query_timeout: 10_000,
  });
  pool.on("error", (err) => console.error("[simlife pg] idle client error:", err));
  const q: Tx["q"] = async (text, params = []) => {
    const r = await pool.query(placeholders(text), params as any[]);
    return r.rows;
  };
  const one: Tx["one"] = async (text, params = []) => (await q(text, params))[0] as any;
  const run: Tx["run"] = async (text, params = []) => {
    const r = await pool.query(placeholders(text), params as any[]);
    return r.rowCount ?? 0;
  };
  const tx = async <T>(fn: (t: Tx) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const t: Tx = {
        dialect: "pg",
        q: async (text, params = []) => (await client.query(placeholders(text), params as any[])).rows,
        one: async (text, params = []) =>
          (await client.query(placeholders(text), params as any[])).rows[0] as any,
        run: async (text, params = []) =>
          (await client.query(placeholders(text), params as any[])).rowCount ?? 0,
      };
      const out = await fn(t);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  };
  return { dialect: "pg", q, one, run, tx, close: async () => { await pool.end(); } };
}

async function makeSqlite(file: string): Promise<Backend> {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const q: Tx["q"] = async (text, params = []) => {
    const stmt = db.prepare(text);
    return stmt.all(...(params as any[])) as any[];
  };
  const one: Tx["one"] = async (text, params = []) => {
    const rows: any[] = await q(text, params);
    return rows[0] as any;
  };
  const run: Tx["run"] = async (text, params = []) => {
    const stmt = db.prepare(text);
    const res = stmt.run(...(params as any[]));
    return Number(res.changes ?? 0);
  };
  // Single connection: BEGIN IMMEDIATE serializes writers, which gives us
  // the same atomicity the pg path gets from row locks. A JS-side mutex
  // additionally serializes concurrent tx() calls (e.g. a double-clicked
  // submit arriving twice), which one shared connection cannot run in
  // parallel. Postgres handles that natively; this matches its semantics.
  let tail: Promise<unknown> = Promise.resolve();
  const tx = async <T>(fn: (t: Tx) => Promise<T>): Promise<T> => {
    const slot = tail.then(async () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const t: Tx = { dialect: "sqlite", q, one, run };
        const out = await fn(t);
        db.exec("COMMIT");
        return out;
      } catch (err) {
        try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
        throw err;
      }
    });
    tail = slot.catch(() => {});
    return slot;
  };
  return { dialect: "sqlite", q, one, run, tx, close: async () => { db.close(); } };
}

/** Current backend dialect (for dialect-specific DDL). */
export async function dialect(): Promise<Dialect> {
  return (await db()).dialect;
}

/** Additively ensure a column exists (IF NOT EXISTS on pg; catch-and-ignore on SQLite). */
export async function ensureColumn(table: string, column: string, type: string): Promise<void> {
  const b = await db();
  if (b.dialect === "pg") {
    await b.run(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`);
    return;
  }
  try {
    await b.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch (err: any) {
    if (!/duplicate column/i.test(String(err?.message))) throw err;
  }
}

export async function db(): Promise<Backend> {
  if (!backend) {
    const url = process.env["SIMLIFE_DATABASE_URL"] || "";
    backend =
      url ? await makePg(url)
        : await makeSqlite(process.env["SIMLIFE_DB_PATH"] || path.join(ROOT, "data", "simlife.db"));
  }
  return backend;
}

/** Test/dev helper: drop the cached backend (close first in real use). */
export async function resetDbForTests(): Promise<void> {
  if (backend) { await backend.close().catch(() => {}); backend = null; }
}

export async function q<T = Record<string, any>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db()).q<T>(text, params);
}
export async function one<T = Record<string, any>>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await db()).one<T>(text, params);
}
export async function run(text: string, params: unknown[] = []): Promise<number> {
  return (await db()).run(text, params);
}
export async function withTx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  return (await db()).tx(fn);
}
/** SELECT suffix that locks the row on Postgres; no-op on SQLite (writer lock covers it). */
export async function forUpdate(): Promise<string> {
  return (await db()).dialect === "pg" ? " FOR UPDATE" : "";
}

export async function initSchema(): Promise<void> {
  const b = await db();
  // One statement at a time (SQLite exec handles multiples, pg does not).
  const stmts = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      google_sub TEXT,
      class_id TEXT,
      job_title TEXT,
      job_pay_cents INTEGER,
      job_updated_at TEXT,
      car_payment_cents INTEGER,
      rent_cents INTEGER,
      created_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_users_email ON users(email) WHERE email IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS teacher_student_views (
      teacher_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS user_aliases (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT,
      google_sub TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_user_aliases_email ON user_aliases(email) WHERE email IS NOT NULL`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_user_aliases_google_sub ON user_aliases(google_sub) WHERE google_sub IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      join_code TEXT NOT NULL,
      trading_frozen INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_classes_join_code ON classes(join_code)`,
    `CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      cash_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ledger (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      ticker TEXT,
      qty_micro INTEGER,
      price_cents INTEGER,
      reason TEXT,
      actor_id TEXT,
      idempotency_key TEXT UNIQUE,
      reverses_id TEXT,
      quote_ts TEXT,
      quote_source TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_ledger_account ON ledger(account_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_ledger_idem ON ledger(idempotency_key)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_users_class ON users(class_id)`,
    // ---- Banking subsystem (experiment/simlife-banking). Separate from the
    // brokerage accounts/ledger above: bank money and brokerage money never
    // share rows. Transfers touch both sides atomically (see server/bank.ts).
    `CREATE TABLE IF NOT EXISTS bank_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      checking_cents INTEGER NOT NULL DEFAULT 0,
      savings_cents INTEGER NOT NULL DEFAULT 0,
      interest_residual_micros INTEGER NOT NULL DEFAULT 0,
      interest_accrued_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS simulated_bank_details (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      routing_number TEXT NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    // Append-only bank journal. Each row carries signed checking + savings
    // legs (a checking→savings transfer is one row: -x checking, +x savings).
    // Invariant per user: checking == SUM(checking_leg), savings == SUM(savings_leg).
    `CREATE TABLE IF NOT EXISTS bank_journal (
      id TEXT PRIMARY KEY,
      bank_account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      checking_leg INTEGER NOT NULL DEFAULT 0,
      savings_leg INTEGER NOT NULL DEFAULT 0,
      memo TEXT,
      actor_id TEXT,
      idempotency_key TEXT UNIQUE,
      related_id TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bank_journal_acct ON bank_journal(bank_account_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bank_journal_idem ON bank_journal(idempotency_key)`,
    `CREATE TABLE IF NOT EXISTS bill_templates (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL,
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      late_fee_cents INTEGER NOT NULL DEFAULT 0,
      description TEXT,
      sender TEXT,
      document_title TEXT,
      document_body TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      template_id TEXT,
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      late_fee_cents INTEGER NOT NULL DEFAULT 0,
      issued_at TEXT NOT NULL,
      due_at TEXT NOT NULL,
      paid_at TEXT,
      payment_journal_id TEXT,
      paid_cents INTEGER NOT NULL DEFAULT 0,
      sender TEXT,
      document_title TEXT,
      document_body TEXT,
      idempotency_key TEXT UNIQUE,
      issued_by TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bills_user ON bills(user_id, due_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bills_idem ON bills(idempotency_key)`,
    `CREATE TABLE IF NOT EXISTS bill_drafts (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      late_fee_cents INTEGER NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL,
      sender TEXT,
      document_title TEXT,
      document_body TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      source_key TEXT UNIQUE,
      bill_id TEXT REFERENCES bills(id) ON DELETE SET NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sent_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bill_drafts_class ON bill_drafts(class_id, status, created_at)`,
    `CREATE TABLE IF NOT EXISTS bill_payments (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL,
      journal_id TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bill_payments_bill ON bill_payments(bill_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS bill_disputes (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT,
      resolved_at TEXT,
      resolved_by TEXT,
      resolve_key TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_bill_disputes_bill ON bill_disputes(bill_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS income_postings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      posted_at TEXT NOT NULL,
      posted_by TEXT,
      batch_id TEXT,
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_income_user ON income_postings(user_id, posted_at)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_income_idem ON income_postings(idempotency_key)`,
    `CREATE TABLE IF NOT EXISTS roster_imports (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL,
      source_label TEXT NOT NULL,
      import_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS roster_profiles (
      id TEXT PRIMARY KEY,
      import_id TEXT NOT NULL REFERENCES roster_imports(id) ON DELETE CASCADE,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      external_ref TEXT,
      full_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      job_title TEXT,
      job_pay_cents INTEGER,
      checking_cents INTEGER,
      savings_cents INTEGER,
      brokerage_cents INTEGER,
      car_payment_cents INTEGER,
      rent_cents INTEGER,
      status TEXT NOT NULL DEFAULT 'unclaimed',
      claimed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      proposed_json TEXT,
      claimed_at TEXT,
      reviewed_by TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_roster_profiles_match ON roster_profiles(class_id, normalized_name, status)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_roster_profiles_claimed_by ON roster_profiles(class_id, claimed_by) WHERE claimed_by IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS student_account_merges (
      id TEXT PRIMARY KEY,
      target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_user_id TEXT NOT NULL,
      source_email TEXT,
      source_name TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_student_merges_target ON student_account_merges(target_user_id, created_at)`,

    // ---- Leaderboard (see LEADERBOARD_PLAN.md) -----------------------------
    // One row per student per school day. Percent return is TIME-WEIGHTED, so a
    // teacher cash adjustment changes how much money a student has and never
    // their percentage. twr_bp is CUMULATIVE since the account opened, in basis
    // points (1234 = +12.34%); a competition's return is the ratio of two of
    // them, which is why the cumulative figure is what gets stored.
    //
    // These CANNOT be backfilled: historical portfolio value needs historical
    // prices, and only current quotes exist. The row written today is the only
    // record of today that will ever exist.
    `CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id TEXT,
      as_of_date TEXT NOT NULL,
      value_cents INTEGER NOT NULL,
      cash_cents INTEGER NOT NULL,
      holdings_value_cents INTEGER NOT NULL,
      net_contributed_cents INTEGER NOT NULL,
      period_return_bp INTEGER NOT NULL,
      twr_bp INTEGER NOT NULL,
      holdings_count INTEGER NOT NULL,
      sectors_held INTEGER,
      top_position_bp INTEGER,
      quote_source TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_lb_snap_user_date ON leaderboard_snapshots(user_id, as_of_date)`,
    `CREATE INDEX IF NOT EXISTS idx_sl_lb_snap_class_date ON leaderboard_snapshots(class_id, as_of_date)`,

    // ---- Sector sort activity ---------------------------------------------
    // A basket of tickers the student files into sector buckets. The ANSWER KEY
    // IS NOT STORED: correctness is checked against ticker-directory.json's
    // sector for each ticker, so an activity cannot drift out of sync with the
    // directory and nobody hand-types a sector wrong.
    //
    // Submissions are append-only, one row per attempt. Retries are the point -
    // this is practice, not a test - and the attempt history is what shows a
    // student converging rather than just their final answer.
    `CREATE TABLE IF NOT EXISTS sort_activities (
      id TEXT PRIMARY KEY,
      class_id TEXT,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      buckets TEXT NOT NULL,
      tokens TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      created_by TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_sort_act_class ON sort_activities(class_id, status)`,
    `CREATE TABLE IF NOT EXISTS sort_submissions (
      id TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES sort_activities(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      attempt_no INTEGER NOT NULL,
      placements TEXT NOT NULL,
      correct_count INTEGER NOT NULL,
      total_count INTEGER NOT NULL,
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_sort_sub_user ON sort_submissions(activity_id, user_id, attempt_no)`,
    // Drafts are one row per student per activity: unfinished work the student
    // can resume. A draft is never graded and never shown to the teacher as a
    // submission — only an explicit Submit counts.
    `CREATE TABLE IF NOT EXISTS sort_drafts (
      activity_id TEXT NOT NULL REFERENCES sort_activities(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      placements TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (activity_id, user_id)
    )`,

    // ---- Class feed -------------------------------------------------------
    // A small extensible feed for teacher announcements and portfolio-linked
    // missions. Content is data; portfolio evidence is always computed by
    // server code from the append-only ledger.
    `CREATE TABLE IF NOT EXISTS class_posts (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      class_id TEXT,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      body TEXT NOT NULL,
      spec TEXT NOT NULL,
      hero_url TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      created_by TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_class_posts_scope ON class_posts(class_id, status, created_at)`,
    `CREATE TABLE IF NOT EXISTS class_post_submissions (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES class_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      response TEXT NOT NULL,
      evidence TEXT NOT NULL,
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_class_post_submissions ON class_post_submissions(post_id, user_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS life_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      event_date TEXT NOT NULL,
      event_key TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      applied_at TEXT,
      UNIQUE(user_id, event_date)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_life_events_class_date ON life_events(class_id, event_date)`,

    `CREATE TABLE IF NOT EXISTS wage_claims (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_key TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      paid_cents INTEGER NOT NULL DEFAULT 0 CHECK(paid_cents >= 0 AND paid_cents <= amount_cents),
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_wage_claims_user ON wage_claims(user_id)`,
    `CREATE TABLE IF NOT EXISTS paycheck_records (
      request_key TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_paycheck INTEGER NOT NULL, withheld_cents INTEGER NOT NULL, created_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS class_post_drafts (
      post_id TEXT NOT NULL REFERENCES class_posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      response TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY(post_id, user_id)
    )`,

    `CREATE TABLE IF NOT EXISTS black_monday_events (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), class_id TEXT NOT NULL REFERENCES classes(id),
      event_date TEXT NOT NULL, payload TEXT NOT NULL, actor_id TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(user_id, event_date)
    )`,
    `CREATE TABLE IF NOT EXISTS education_class_settings (
      class_id TEXT PRIMARY KEY REFERENCES classes(id), spins_enabled INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS education_decisions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id), post_id TEXT NOT NULL REFERENCES class_posts(id),
      route_id TEXT NOT NULL, reason TEXT NOT NULL, terms TEXT NOT NULL, outcome TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS education_installments (
      decision_id TEXT NOT NULL REFERENCES education_decisions(id), installment_no INTEGER NOT NULL,
      bill_id TEXT NOT NULL UNIQUE REFERENCES bills(id), PRIMARY KEY(decision_id, installment_no)
    )`,

    `CREATE TABLE IF NOT EXISTS education_billing_schedules (
      decision_id TEXT PRIMARY KEY REFERENCES education_decisions(id), first_due_date TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS monthly_billing_classes (
      class_id TEXT PRIMARY KEY REFERENCES classes(id), enabled INTEGER NOT NULL DEFAULT 1, started_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS monthly_bill_schedules (
      user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, first_due_date TEXT NOT NULL,
      PRIMARY KEY(user_id,kind)
    )`,
    `CREATE TABLE IF NOT EXISTS monthly_bill_cycles (
      user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, due_date TEXT NOT NULL,
      bill_id TEXT NOT NULL UNIQUE REFERENCES bills(id), PRIMARY KEY(user_id,kind,due_date)
    )`,

    `CREATE TABLE IF NOT EXISTS presentation_investing_settings (
      class_id TEXT PRIMARY KEY REFERENCES classes(id), opens_at TEXT, reveal INTEGER NOT NULL DEFAULT 0,
      companies TEXT NOT NULL DEFAULT '[]', actor_id TEXT NOT NULL REFERENCES users(id)
    )`,
    `CREATE TABLE IF NOT EXISTS presentation_investing_receipts (
      user_id TEXT PRIMARY KEY REFERENCES users(id), class_id TEXT NOT NULL REFERENCES classes(id),
      response TEXT NOT NULL, receipt TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS gross_gain_rounds (
      id TEXT PRIMARY KEY, starts_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS gross_gain_entries (
      round_id TEXT NOT NULL REFERENCES gross_gain_rounds(id), user_id TEXT NOT NULL REFERENCES users(id),
      baseline_value_cents INTEGER NOT NULL, baseline_net_contributed_cents INTEGER NOT NULL, baseline_at TEXT NOT NULL,
      value_cents INTEGER NOT NULL, net_contributed_cents INTEGER NOT NULL, as_of_date TEXT NOT NULL, updated_at TEXT NOT NULL,
      holdings_count INTEGER NOT NULL, sectors_held INTEGER, top_position_bp INTEGER,
      PRIMARY KEY(round_id,user_id)
    )`,

    // Per-class module visibility. Store what is hidden, not what is visible:
    // newly published modules therefore appear by default without a backfill.
    // Hiding is presentation-only and never deletes progress or submissions.
    `CREATE TABLE IF NOT EXISTS class_hidden_modules (
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      module_key TEXT NOT NULL,
      PRIMARY KEY (class_id, module_key)
    )`,

    // ---- Bean Market live game (LIVE_GAME_PLAN.md) ------------------------
    // Two tables on purpose. No players table: the class roster is the player
    // list, so nobody is left out for forgetting to press Join. No rounds
    // table: the live round is three columns here, and every past round is
    // already described by its action rows.
    //
    // `outcomes` is the full ordered market sequence in basis points, fixed
    // when the game is created, so there is no runtime randomness and the
    // teacher can see the whole game before class.
    `CREATE TABLE IF NOT EXISTS game_sessions (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'running',
      round_count INTEGER NOT NULL,
      seconds_per_round INTEGER NOT NULL,
      starting_cents INTEGER NOT NULL,
      current_round INTEGER NOT NULL DEFAULT 1,
      round_ends_at TEXT,
      outcomes TEXT NOT NULL,
      expenses TEXT NOT NULL DEFAULT '[]',
      created_by TEXT,
      created_at TEXT NOT NULL,
      ended_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_game_class ON game_sessions(class_id, status)`,
    `CREATE TABLE IF NOT EXISTS game_actions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
      round_no INTEGER NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      savings_pct INTEGER NOT NULL,
      market_pct INTEGER NOT NULL,
      cash_pct INTEGER NOT NULL,
      opening_cents INTEGER NOT NULL,
      closing_cents INTEGER,
      expense_cents INTEGER NOT NULL DEFAULT 0,
      expense_detail TEXT,
      submitted_at TEXT,
      resolved_at TEXT,
      UNIQUE(session_id, round_no, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sl_game_actions_user ON game_actions(session_id, user_id, round_no)`,
  ];
  for (const s of stmts) await b.run(s);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("base64url")}`;
}
