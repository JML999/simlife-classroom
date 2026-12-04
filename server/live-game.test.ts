/**
 * Bean Market engine tests. The ones that matter: a round resolves exactly
 * once no matter how many pollers trigger it, a student who submits nothing
 * keeps their beans, and the deadline is what closes a round — not a timer.
 * Run: npm test
 */
import "./env.js";
import os from "node:os";
import path from "node:path";
import { test, before } from "node:test";
import assert from "node:assert";

process.env["SIMLIFE_DB_PATH"] = path.join(os.tmpdir(), `simlife-game-test-${process.pid}.db`);
delete process.env["SIMLIFE_DATABASE_URL"];

const { initSchema, run, one, q } = await import("./db.js");
const g = await import("./live-game.js");
const S = await import("../shared/live-game.js");

let n = 0;
const uid = () => `t_game_${process.pid}_${++n}`;
let CLASS = 0;

async function freshClass(students = 3): Promise<{ classId: string; ids: string[] }> {
  const classId = `gclass_${++CLASS}`;
  await run(`INSERT INTO classes (id, name, join_code, trading_frozen, created_at) VALUES (?, ?, ?, 0, ?)`,
    [classId, `Game Class ${CLASS}`, `GC${CLASS}X`, new Date().toISOString()]);
  const ids: string[] = [];
  for (let i = 0; i < students; i++) {
    const id = uid();
    await run(`INSERT INTO users (id, email, name, role, class_id, created_at) VALUES (?, ?, ?, 'student', ?, ?)`,
      [id, `${id}@x.school`, `Student ${String.fromCharCode(65 + i)}`, classId, new Date().toISOString()]);
    ids.push(id);
  }
  return { classId, ids };
}

before(async () => { await initSchema(); });

// --- pure maths -------------------------------------------------------------

test("allocation must be three whole percents totalling 100", () => {
  assert.equal(S.allocationError({ savings: 50, market: 30, cash: 20 }), null);
  assert.ok(S.allocationError({ savings: 50, market: 30, cash: 30 }));
  assert.ok(S.allocationError({ savings: -10, market: 60, cash: 50 }));
  assert.ok(S.allocationError({ savings: 33.3, market: 33.3, cash: 33.4 } as any));
});

test("the parts always add up to the stored total", () => {
  // 3 x 33/33/34 of an awkward number: each bucket rounds once, then sums.
  const r = S.resolveRound(1733, { savings: 33, market: 33, cash: 34 }, 1200);
  assert.equal(r.savingsCents + r.marketCents + r.cashCents, r.closingCents);
});

test("all cash is never at risk, even in a crash", () => {
  const r = S.resolveRound(2000, S.ALL_CASH, -4000);
  assert.equal(r.closingCents, 2000);
});

test("all market in a crash loses exactly the crash", () => {
  const r = S.resolveRound(2000, { savings: 0, market: 100, cash: 0 }, -4000);
  assert.equal(r.closingCents, 1200);  // 20.00 -> 12.00
});

test("savings grows the same every round regardless of the market", () => {
  const a = S.resolveRound(1000, { savings: 100, market: 0, cash: 0 }, -4000);
  const b = S.resolveRound(1000, { savings: 100, market: 0, cash: 0 }, 3500);
  assert.equal(a.closingCents, b.closingCents);
  assert.equal(a.closingCents, 1020);
});

// --- session lifecycle ------------------------------------------------------

test("a new game starts on round 1 with a deadline and the whole outcome list", async () => {
  const { classId } = await freshClass();
  const s = await g.createGame({ classId, roundCount: 3, secondsPerRound: 60 });
  assert.equal(s.currentRound, 1);
  assert.equal(s.outcomes.length, 3);
  assert.ok(s.roundEndsAt && Date.parse(s.roundEndsAt) > Date.now());
});

test("a class cannot have two games running at once", async () => {
  const { classId } = await freshClass();
  await g.createGame({ classId, roundCount: 2 });
  await assert.rejects(() => g.createGame({ classId, roundCount: 2 }),
    (e: any) => e instanceof g.GameError && e.code === "ALREADY_RUNNING");
});

test("outcomes repeat rather than running out in a long game", async () => {
  const { classId } = await freshClass();
  const s = await g.createGame({ classId, roundCount: 14, outcomes: [100, -100] });
  assert.equal(s.outcomes.length, 14);
  assert.ok(s.outcomes.every((n) => n === 100 || n === -100));
});

// --- the core behaviours ----------------------------------------------------

test("everyone faces the same market; allocation is what differs", async () => {
  const { classId, ids } = await freshClass(3);
  const s = await g.createGame({ classId, roundCount: 1, outcomes: [-4000], startingCents: 2000 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  await g.allocate({ sessionId: s.id, userId: ids[1]!, allocation: { savings: 100, market: 0, cash: 0 } });
  await g.allocate({ sessionId: s.id, userId: ids[2]!, allocation: { savings: 0, market: 0, cash: 100 } });
  await g.advance(s.id);
  const view = await g.teacherView(classId);
  const by = Object.fromEntries(view.leaderboard.map((r: any) => [r.userId, r.balanceCents]));
  assert.equal(by[ids[0]!], 1200, "all-in crashed to 12.00");
  assert.equal(by[ids[1]!], 2040, "savings grew to 20.40");
  assert.equal(by[ids[2]!], 2000, "cash untouched");
});

test("a student who submits nothing keeps their beans and stays on the board", async () => {
  const { classId, ids } = await freshClass(2);
  const s = await g.createGame({ classId, roundCount: 1, outcomes: [3500], startingCents: 2000 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  await g.advance(s.id);
  const view = await g.teacherView(classId);
  assert.equal(view.leaderboard.length, 2, "the quiet student is still listed");
  const quiet = view.leaderboard.find((r: any) => r.userId === ids[1]!)!;
  assert.equal(quiet.balanceCents, 2000, "they kept everything, they just did not grow it");
});

test("resolving twice does not pay out twice", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [1000, 1000], startingCents: 1000 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  await g.resolveCurrentRound(s.id, { advance: false });
  await g.resolveCurrentRound(s.id, { advance: false });
  await g.resolveCurrentRound(s.id, { advance: false });
  assert.equal(await g.balanceFor((await g.getGame(s.id))!, ids[0]!), 1100);
});

test("concurrent pollers resolving at once still resolve the round once", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [2000, 0], startingCents: 1000 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  await Promise.all([ g.resolveCurrentRound(s.id, { advance: false }),
                      g.resolveCurrentRound(s.id, { advance: false }),
                      g.resolveCurrentRound(s.id, { advance: false }) ]);
  assert.equal(await g.balanceFor((await g.getGame(s.id))!, ids[0]!), 1200);
});

test("the deadline closes the round, with no timer running", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [1000, 1000], startingCents: 1000 });
  // Reach back in time rather than waiting: this is exactly what a sleeping
  // Render instance looks like when it wakes up mid-round.
  await run(`UPDATE game_sessions SET round_ends_at = ? WHERE id = ?`,
    [new Date(Date.now() - 1000).toISOString(), s.id]);
  const after = await g.settleDue(s.id);
  assert.equal(after!.currentRound, 2, "the lapsed round resolved and the next opened");
  assert.ok(after!.roundEndsAt && Date.parse(after!.roundEndsAt) > Date.now(), "the new round has its own deadline");
});

test("a submission after the deadline is refused", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 1, outcomes: [1000] });
  await run(`UPDATE game_sessions SET round_ends_at = ? WHERE id = ?`,
    [new Date(Date.now() - 1000).toISOString(), s.id]);
  await assert.rejects(
    () => g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 100, market: 0, cash: 0 } }),
    (e: any) => e instanceof g.GameError);
});

test("a submission that lands after the buzzer does not leak into the next round", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 3, outcomes: [1000, 1000, 1000], startingCents: 1000 });
  // The buzzer goes while the student is still deciding.
  await run(`UPDATE game_sessions SET round_ends_at = ? WHERE id = ?`,
    [new Date(Date.now() - 1000).toISOString(), s.id]);
  // They press submit a moment late, still looking at round 1.
  await assert.rejects(
    () => g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 }, forRound: 1 }),
    (e: any) => e instanceof g.GameError && e.code === "CLOSED");
  // Round 2 must NOT have quietly received the answer they meant for round 1.
  const leaked = await q<any>(`SELECT * FROM game_actions WHERE session_id = ? AND round_no = 2`, [s.id]);
  assert.equal(leaked.length, 0, "their round-1 answer must not become their round-2 answer");
});

test("changing your mind before the buzzer replaces, not duplicates", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 1, outcomes: [1000] });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 100, market: 0, cash: 0 } });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  const rows = await q<any>(`SELECT * FROM game_actions WHERE session_id = ? AND round_no = 1`, [s.id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].market_pct, 100);
});

test("the last round ends the game", async () => {
  const { classId } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [500, 500] });
  await g.advance(s.id);
  const end = await g.advance(s.id);
  assert.equal(end.status, "ended");
  assert.equal(end.roundEndsAt, null);
});

test("re-opening a round discards it and gives the time back", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [1000, 1000], secondsPerRound: 60 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  const re = await g.reopenRound(s.id);
  const rows = await q<any>(`SELECT * FROM game_actions WHERE session_id = ? AND round_no = ?`, [s.id, re.currentRound]);
  assert.equal(rows.length, 0, "the round's submissions are gone");
  assert.ok(Date.parse(re.roundEndsAt!) > Date.now() + 50_000, "a fresh clock");
});

// --- what each side can see -------------------------------------------------

test("a student is never told this round's market outcome while it is open", async () => {
  const { classId, ids } = await freshClass(1);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [3500, -4000] });
  const v: any = await g.studentView(classId, ids[0]!);
  assert.equal(v.game.round, 1);
  assert.equal(v.game.lastOutcomeBp, null, "nothing to reveal on round 1");
  assert.ok(!("thisRoundOutcomeBp" in v.game), "the open round's result is not in the student payload");
  assert.ok(!JSON.stringify(v).includes("-4000"), "no future outcome leaks either");
});

test("the teacher sees the leaderboard ranked, plus who has not answered", async () => {
  const { classId, ids } = await freshClass(3);
  const s = await g.createGame({ classId, roundCount: 2, outcomes: [2000, 0], startingCents: 1000 });
  await g.allocate({ sessionId: s.id, userId: ids[0]!, allocation: { savings: 0, market: 100, cash: 0 } });
  const mid: any = await g.teacherView(classId);
  assert.equal(mid.game.submittedCount, 1);
  assert.equal(mid.game.playerCount, 3);
  await g.advance(s.id);
  const after: any = await g.teacherView(classId);
  assert.ok(after.leaderboard[0].balanceCents >= after.leaderboard[1].balanceCents, "ranked by beans");
  assert.equal(after.leaderboard[0].userId, ids[0]!, "the one who invested leads after a good year");
});
