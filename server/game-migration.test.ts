/**
 * The upgrade path for Bean Market's expense columns.
 *
 * This exists because the columns were first shipped only inside the
 * CREATE TABLE IF NOT EXISTS body, which does nothing to a table that already
 * exists. Every test passed, because tests build the schema from scratch —
 * and the one database that mattered already had these tables, so the game
 * would have failed on the first round of the next class.
 *
 * So this test deliberately does NOT use the current schema: it builds the
 * tables as they were before expenses, runs the migration, and plays a round.
 * Run: npm test
 */
import "./env.js";
import os from "node:os";
import path from "node:path";
import { test, before } from "node:test";
import assert from "node:assert";

process.env["SIMLIFE_DB_PATH"] = path.join(os.tmpdir(), `simlife-migration-test-${process.pid}.db`);
delete process.env["SIMLIFE_DATABASE_URL"];

const { initSchema, run, one, q } = await import("./db.js");
const g = await import("./live-game.js");

before(async () => {
  await initSchema();
  // Rebuild the two game tables exactly as they were before expenses shipped.
  await run(`DROP TABLE IF EXISTS game_actions`);
  await run(`DROP TABLE IF EXISTS game_sessions`);
  await run(`CREATE TABLE game_sessions (
    id TEXT PRIMARY KEY, class_id TEXT NOT NULL, status TEXT NOT NULL,
    round_count INTEGER NOT NULL, seconds_per_round INTEGER NOT NULL,
    starting_cents INTEGER NOT NULL, current_round INTEGER NOT NULL,
    round_ends_at TEXT, outcomes TEXT NOT NULL,
    created_by TEXT, created_at TEXT NOT NULL)`);
  await run(`CREATE TABLE game_actions (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, round_no INTEGER NOT NULL,
    user_id TEXT NOT NULL, savings_pct INTEGER NOT NULL, market_pct INTEGER NOT NULL,
    cash_pct INTEGER NOT NULL, opening_cents INTEGER, closing_cents INTEGER,
    submitted_at TEXT, resolved_at TEXT)`);
});

const hasColumn = async (table: string, column: string) =>
  (await q<any>(`PRAGMA table_info(${table})`)).some((c: any) => c.name === column);

test("the pre-expenses tables really are missing the new columns", async () => {
  assert.equal(await hasColumn("game_sessions", "expenses"), false);
  assert.equal(await hasColumn("game_actions", "expense_cents"), false);
  assert.equal(await hasColumn("game_actions", "expense_detail"), false);
});

test("ensureGameColumns upgrades a database that already ran games", async () => {
  await g.ensureGameColumns();
  assert.ok(await hasColumn("game_sessions", "expenses"));
  assert.ok(await hasColumn("game_actions", "expense_cents"));
  assert.ok(await hasColumn("game_actions", "expense_detail"));
});

test("it is safe to run twice, as every boot does", async () => {
  await g.ensureGameColumns();
  await g.ensureGameColumns();
  assert.ok(await hasColumn("game_actions", "expense_cents"));
});

test("a game plays a round with a bill on the upgraded tables", async () => {
  const now = new Date().toISOString();
  await run(`INSERT INTO classes (id,name,join_code,trading_frozen,created_at) VALUES ('mig','Migration','MIGX',0,?)`, [now]);
  await run(`INSERT INTO users (id,email,name,role,class_id,created_at) VALUES ('mstu','m@x.school','M','student','mig',?)`, [now]);

  const s = await g.createGame({
    classId: "mig", roundCount: 2, startingCents: 2000,
    outcomes: [-4000, 0], expenses: [{ round: 1, cents: 800, label: "Medical bill" }],
  });
  await g.allocate({ sessionId: s.id, userId: "mstu", allocation: { savings: 0, market: 100, cash: 0 } });
  await g.advance(s.id);

  const row = await one<any>(`SELECT * FROM game_actions WHERE session_id = ? AND round_no = 1`, [s.id]);
  assert.equal(row.expense_cents, 800, "the bill was recorded on the upgraded table");
  assert.equal(row.closing_cents, 400, "2000 crashes to 1200, then 800 is sold to pay the bill");
  assert.equal(JSON.parse(row.expense_detail).soldGrowth, 800);
});
