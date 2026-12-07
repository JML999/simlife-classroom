import {bankDetailsFor} from "./bank-details.js";
import { dailyStatementRefresh } from "./statement-refresh.js";
import { ensurePresentationAssignment, presentationState, configurePresentation, teacherPresentationState, investPresentation } from "./presentation-investing.js";
import {
  createGame, allocate as allocateGame, advance as advanceGame, reopenRound, endGame,
  studentView as gameStudentView, teacherView as gameTeacherView, liveGameFor, getGame, GameError,
  ensureGameColumns,
} from "./live-game.js";
import { PRESENTATION_POST_ID } from "../shared/presentation-investing.js";
import { ensureGrossGainRound, grossGainsFor } from "./gross-gains.js";
import { ensureMonthlyBills, setMonthlyBilling } from "./monthly-bills.js";
import { monthlyFromWeekly } from "../shared/education-paths.js";
import { BLACK_MONDAY_OPTIONS, EDUCATION_PATHS } from "../shared/education-paths.js";
import { spinBlackMonday, blackMondayEvents } from "./black-monday.js";
import { ensureEducationAssignment, ensureEducationBills, educationState, educationAccess, chooseEducation, educationEnabled, setEducationEnabled } from "./education.js";
import { saveModuleDraft } from "./module-drafts.js";
/**
 * SimLife Investing API. One Express process serves /api and (in production)
 * the built Vite app. Ports, cookie, database, and env vars are all
 * SimLife-specific — nothing shared with CodeWorld.
 */
import "./env.js";
import express from "express";
import cookieParser from "cookie-parser";
import path from "node:path";
import fs from "node:fs";
import { ROOT, validateProductionEnv } from "./env.js";
import { initSchema, ensureColumn, dialect, one, q, run, newId, nowIso } from "./db.js";
import { readSession, setSessionCookie, clearSessionCookie, requireAuth } from "./session.js";
import {
  verifyGoogleToken, isTeacherEmail, googleClientId, allowedDomain,
  demoEnabled, normalizeJoinCode, validateJoinCode, generateJoinCode,
} from "./auth.js";
import {
  adjustCash, reverseCash, buy, sell, holdingsFor, projectTradeHistory, historyFor, checkInvariant,
  LedgerError, MICRO,
} from "./ledger.js";
import {
  postIncome, transfer, payBill, disputeBill, resolveDispute, listDisputes, createBillTemplate, issueIncomeBatch,
  issueBillBatch, bankSummaryFor, checkBankInvariant, BankError, assertBillSourceMatchesTitle,
  adjustBankBalance,
} from "./bank.js";
import { deletionStatus, deleteEmptyStudent, StudentAdminError } from "./student-admin.js";
import {
  importRosterProfiles, onboardingStatus, claimRosterProfile, listRosterProfiles, approveRosterProfile, assignRosterProfile, applyRosterProfile, OnboardingError,
} from "./onboarding.js";
import { loadDirectory, makeQuoteProvider, normalizeTicker, quoteMany, QuoteError } from "./quotes.js";
import { ensureDemoUsers, DEMO_IDS } from "./seed.js";
import { createBillDraft, listBillDrafts, sendBillDraft, updateBillDraft } from "./bill-drafts.js";
import {
  createActivity, getActivity, listActivities, setStatus, submit as submitSort,
  attemptsFor, draftFor, saveDraft, progressFor, missesFor, answerKeyFor, SortError,
} from "./sorting.js";
import {
  createClassPost, getClassPost, listClassPosts, setClassPostStatus,
  portfolioMissionState, etfMissionState, latestClassPostSubmission, submitPortfolioMission, submitEtfMission, ClassPostError,
} from "./class-posts.js";
import {
  classModuleCatalog, classModuleKey, hiddenClassModuleKeys, replaceHiddenClassModules,
} from "./class-modules.js";
import { collegeDraftFor, saveCollegeDraft, submitCollegePaths, ensureCollegeAssignment, ensureCollegeCostsAssignment, collegeCostsInitialResponse, collegeResponseVersion } from "./college.js";
import { moduleProgress, studentModuleDetail } from "./module-progress.js";
import { ensureBankingPractice, submitBankingPractice } from "./banking-practice.js";
import { ensureBankingBasics, submitBankingBasics } from "./banking-basics.js";
import { ensureFinancialCheckup, submitCheckup } from "./financial-checkup.js";
import { ensureBondAssignment, bondMissionState, submitBondMission } from "./bonds.js";
import { leaderboardFor, STABLE_MIN_RETURN_BP } from "./leaderboard.js";
import { ensureLeaderboardFresh } from "./leaderboard-refresh.js";
import { LIFE_EVENT_OPTIONS, spinLifeEvent, classLifeEvents, studentLifeEvents, LifeEventError } from "./life-events.js";

// Render and similar hosts supply PORT and reach the process over 0.0.0.0.
// Local development stays loopback-only and keeps SimLife on its own port.
const PORT = Number(process.env["PORT"] || process.env["SIMLIFE_PORT"] || 4101);
const HOST = process.env["SIMLIFE_HOST"] || (process.env["NODE_ENV"] === "production" ? "0.0.0.0" : "127.0.0.1");
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("PORT/SIMLIFE_PORT must be a valid TCP port.");
}
const app = express();
// Four research routes plus sources can exceed the ordinary small-form limit.
app.use("/api/class/posts", express.json({ limit: "1mb" }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

const quotes = makeQuoteProvider();

// ---------- helpers ----------

type AuthUser = { id: string; email: string | null; name: string; role: string; class_id: string | null; job_title: string | null; job_pay_cents: number | null; car_payment_cents: number | null };

/**
 * Heartbeat throttle. The roster's "last active" column is read by a human at
 * minute resolution, so writing it on every authenticated request bought
 * nothing and cost plenty: a write on every call, and — because a page's
 * parallel requests all touch the SAME user row — a row lock that made those
 * requests queue behind each other instead of running concurrently.
 */
const HEARTBEAT_MS = 60_000;
const lastSeen = new Map<string, number>();
function touchSeen(userId: string): void {
  const now = Date.now();
  const prev = lastSeen.get(userId) ?? 0;
  if (now - prev < HEARTBEAT_MS) return;
  lastSeen.set(userId, now);
  // Deliberately not awaited: nothing in the response depends on it, and a
  // failure here must never fail the request.
  void run(`UPDATE users SET last_active_at = ? WHERE id = ?`, [nowIso(), userId]).catch(() => {});
}

async function sessionActor(req: express.Request): Promise<AuthUser | null> {
  // Memoised for the life of the request. Several handlers resolve the actor
  // more than once (/api/me did it twice, plus once inside currentUser), and
  // each call was a fresh SELECT for an answer that cannot change mid-request.
  const memo = (req as any).__actor as Promise<AuthUser | null> | undefined;
  if (memo) return memo;
  const p = (async () => {
    const s = readSession(req);
    if (!s) return null;
    const user = await one<AuthUser>(
      `SELECT id, email, name, role, class_id, job_title, job_pay_cents, car_payment_cents FROM users WHERE id = ?`, [s.userId],
    );
    if (!user) return null;
    touchSeen(user.id);
    // Role is authoritative from the DB (set server-side at login).
    return user;
  })();
  (req as any).__actor = p;
  return p;
}

async function linkedStudent(teacherId: string): Promise<AuthUser | undefined> {
  return one<AuthUser>(
    `SELECT u.id, u.email, u.name, u.role, u.class_id, u.job_title, u.job_pay_cents, u.car_payment_cents
       FROM teacher_student_views v JOIN users u ON u.id = v.student_id
      WHERE v.teacher_id = ? AND u.role = 'student' AND u.class_id = 'demo-class-1'`,
    [teacherId],
  );
}

async function currentUser(req: express.Request): Promise<AuthUser | null> {
  const actor = await sessionActor(req);
  const s = readSession(req);
  if (!actor || !s?.viewStudentId || actor.role !== "teacher") return actor;
  const student = await linkedStudent(actor.id);
  if (!student || student.id !== s.viewStudentId) return actor;
  touchSeen(student.id);
  return student;
}

/** Teacher authorization is checked against the database on every request.
 * The cookie proves identity; it is not the source of truth for privileges. */
async function requireCurrentTeacher(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    if (readSession(req)?.viewStudentId) { res.status(403).json({ error: "Switch to Teacher view first." }); return; }
    const user = await currentUser(req);
    if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
    if (user.role !== "teacher") { res.status(403).json({ error: "Teacher access only." }); return; }
    (req as any).currentUser = user;
    next();
  } catch (err) { next(err); }
}

async function tradingFrozenFor(userId: string): Promise<boolean> {
  const row = await one<{ trading_frozen: number }>(
    `SELECT c.trading_frozen AS trading_frozen FROM users u JOIN classes c ON c.id = u.class_id WHERE u.id = ?`,
    [userId],
  );
  return (row?.trading_frozen ?? 0) === 1;
}

function ledgerError(res: express.Response, err: unknown) {
  if (err instanceof LedgerError) {
    const status =
      err.code === "INSUFFICIENT_CASH" || err.code === "INSUFFICIENT_SHARES" ? 422
      : err.code === "TRADING_FROZEN" ? 423
      : err.code === "NOT_FOUND" ? 404
      : 400;
    res.status(status).json({ error: err.message, code: err.code });
    return;
  }
  throw err;
}

// ---------- public ----------

app.get("/api/health", async (_req, res) => {
  try {
    await one(`SELECT 1 AS ok`);
    res.json({ ok: true, app: "simlife-investing", quotes: quotes.providerName });
  } catch (e) {
    res.status(503).json({ ok: false });
  }
});

app.get("/api/auth/config", (_req, res) => {
  res.json({
    googleClientId: googleClientId(),
    domain: allowedDomain(),
    demoEnabled: demoEnabled(),
  });
});

app.post("/api/auth/google", async (req, res) => {
  const identity = await verifyGoogleToken(req.body?.credential);
  if (!identity) { res.status(401).json({ error: "Google sign-in failed. Use your school account." }); return; }
  const role = isTeacherEmail(identity.email) ? "teacher" : "student";
  const now = nowIso();
  let user = await one<{ id: string; role: string }>(`SELECT id, role FROM users WHERE google_sub = ?`, [identity.sub]);
  if (!user) {
    user = await one<{ id: string; role: string }>(
      `SELECT u.id, u.role FROM user_aliases a JOIN users u ON u.id = a.user_id
       WHERE a.google_sub = ? OR (a.email IS NOT NULL AND a.email = ?) LIMIT 1`,
      [identity.sub, identity.email],
    );
  }
  if (!user) {
    const byEmail = identity.email
      ? await one<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [identity.email])
      : undefined;
    const id = byEmail?.id ?? newId("u");
    if (byEmail) {
      await run(`UPDATE users SET google_sub = ?, name = ?, role = ?, last_active_at = ? WHERE id = ?`, [identity.sub, identity.name, role, now, id]);
    } else {
      await run(`INSERT INTO users (id, email, name, role, google_sub, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, identity.email, identity.name, role, identity.sub, now, now]);
    }
    user = { id, role };
  } else if (user.role !== role) {
    await run(`UPDATE users SET role = ? WHERE id = ?`, [role, user.id]);
    user.role = role;
  }
  setSessionCookie(res, { userId: user.id, role: user.role as "student" | "teacher" });
  res.json({ ok: true, role: user.role });
});

app.post("/api/auth/demo", async (req, res) => {
  if (!demoEnabled()) { res.status(404).json({ error: "Not found." }); return; }
  const id = String(req.body?.userId || "");
  const user = await one<{ id: string; role: string; name: string }>(
    `SELECT id, role, name FROM users WHERE id = ?`, [id],
  );
  if (!user || !(DEMO_IDS as readonly string[]).includes(id)) {
    res.status(404).json({ error: "Unknown demo user." });
    return;
  }
  await run(`UPDATE users SET last_active_at = ? WHERE id = ?`, [nowIso(), user.id]).catch(() => {});
  setSessionCookie(res, { userId: user.id, role: user.role as "student" | "teacher" });
  res.json({ ok: true, role: user.role, name: user.name });
});

app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

if (demoEnabled()) {
  app.get("/api/demo/users", async (_req, res) => {
    const users = await q<{ id: string; name: string; role: string }>(
      `SELECT id, name, role FROM users WHERE id LIKE 'demo-%' ORDER BY id`,
    );
    res.json({ users });
  });
  // Demo-only price override ("what if it goes up?"). The mock provider is
  // the only one that supports it; the cache is cleared so the next quote
  // reflects the new price. Unreachable in production (404 like demo login).
  app.post("/api/demo/quote", async (req, res) => {
    const inner = quotes.provider;
    if (inner.name !== "mock" || typeof (inner as any).setPrice !== "function") {
      res.status(409).json({ error: "Price override needs the mock provider." });
      return;
    }
    const cents = Math.round(Number(req.body?.priceCents));
    if (!Number.isFinite(cents) || cents <= 0 || cents > 100000000) {
      res.status(400).json({ error: "priceCents must be a positive integer of cents." });
      return;
    }
    try {
      const ticker = normalizeTicker(req.body?.ticker);
      (inner as any).setPrice(ticker, cents);
      quotes.clear();
      const { quote } = await quotes.getQuote(ticker);
      res.json({ ok: true, quote });
    } catch (err) {
      if (err instanceof QuoteError) { res.status(404).json({ error: err.message }); return; }
      throw err;
    }
  });
}

// ---------- student ----------

app.get("/api/me", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const actor = await sessionActor(req);
  const preview = actor?.role === "teacher" ? await linkedStudent(actor.id) : null;
  const cls = user.class_id
    ? await one(`SELECT id, name, join_code, trading_frozen FROM classes WHERE id = ?`, [user.class_id])
    : null;
  res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role, job_title: user.job_title ?? null, job_pay_cents: user.job_pay_cents ?? null, car_payment_cents: user.car_payment_cents ?? null }, class: cls,
    viewSwitch: preview ? { active: user.id === preview.id, studentName: preview.name } : null });
});

app.post("/api/view", requireAuth, async (req, res) => {
  const actor = await sessionActor(req);
  if (!actor || actor.role !== "teacher") { res.status(403).json({ error: "Teacher access only." }); return; }
  const mode = req.body?.mode;
  if (mode !== "teacher" && mode !== "student") { res.status(400).json({ error: "Choose Teacher or Student view." }); return; }
  const student = await linkedStudent(actor.id);
  if (!student) { res.status(404).json({ error: "No Period 1 student account is linked to this teacher." }); return; }
  setSessionCookie(res, { userId: actor.id, role: "teacher", ...(mode === "student" ? { viewStudentId: student.id } : {}) });
  res.json({ ok: true, mode });
});

app.post("/api/classes/join", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const code = normalizeJoinCode(req.body?.code);
  if (!validateJoinCode(code)) { res.status(400).json({ error: "Enter the 4–12 character join code from your teacher." }); return; }
  const cls = await one<{ id: string; name: string }>(`SELECT id, name FROM classes WHERE join_code = ?`, [code]);
  if (!cls) { res.status(404).json({ error: "No class uses that code. Check with your teacher." }); return; }
  await run(`UPDATE users SET class_id = ? WHERE id = ?`, [cls.id, user.id]);
  res.json({ ok: true, class: cls });
});

function onboardingError(res: express.Response, err: unknown) {
  if (err instanceof OnboardingError) {
    const status = err.code === "NOT_FOUND" ? 404 : err.code === "FORBIDDEN" ? 403 : err.code === "CONFLICT" ? 409 : 400;
    res.status(status).json({ error: err.message, code: err.code });
    return;
  }
  throw err;
}

app.get("/api/onboarding", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  res.json(await onboardingStatus(user.id));
});

app.post("/api/onboarding/claim", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  try {
    res.json(await claimRosterProfile({ userId: user.id, profileId: String(req.body?.profileId || ""), proposed: req.body?.proposed }));
  } catch (err) { onboardingError(res, err); }
});

app.get("/api/search", requireAuth, async (req, res) => {
  const results = await quotes.search(String(req.query["q"] || ""));
  res.json({ results, delayed: true });
});

app.get("/api/etfs", requireAuth, (_req, res) => {
  res.json({ funds: loadDirectory().filter((security) => security.kind === "ETF") });
});

app.get("/api/quotes", requireAuth, async (req, res) => {
  try {
    const { quote, cached } = await quotes.getQuote(String(req.query["symbol"] || ""));
    res.json({ quote, cached, delayed: quote.delayed });
  } catch (err) {
    if (err instanceof QuoteError) {
      const status = err.code === "NOT_FOUND" || err.code === "INVALID_TICKER" ? 404 : 503;
      res.status(status).json({ error: err.message, code: err.code });
      return;
    }
    throw err;
  }
});

async function portfolioFor(userId: string) {
  // Batch current prices (mock is sync-fast; live path is cached server-side).
  const { holdings, cashCents, closedTrades, realizedGainLossCents } = await holdingsFor(userId, () => null);
  let invested = 0;
  let value = cashCents;
  const enriched = [];
  // One bounded batch, not one awaited call per holding: a portfolio of eight
  // positions used to cost eight serial provider round trips.
  const prices = await quoteMany(quotes, holdings.map((h) => h.ticker));
  for (const h of holdings) {
    const price = prices.get(normalizeTicker(h.ticker)) ?? null;
    const market = price == null ? h.costBasisCents : Math.round((h.qtyMicro * price) / MICRO);
    invested += h.costBasisCents;
    value += market;
    enriched.push({ ...h, priceCents: price, marketCents: market, gainLossCents: market - h.costBasisCents });
  }
  const unrealizedGainLoss = value - cashCents - invested;
  const gainLoss = realizedGainLossCents + unrealizedGainLoss;
  return {
    cashCents,
    investedCents: invested,
    portfolioCents: value,
    gainLossCents: gainLoss,
    unrealizedGainLossCents: unrealizedGainLoss,
    realizedGainLossCents,
    closedTrades,
    holdings: enriched,
    quotesDelayed: true,
    quoteSource: quotes.providerName,
  };
}

app.get("/api/portfolio", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  res.json(await portfolioFor(user.id));
});

app.get("/api/history", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  res.json({ entries: await historyFor(user.id) });
});

app.post("/api/trades/buy", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers cannot trade." }); return; }
  try {
    const ticker = normalizeTicker(req.body?.ticker);
    const { quote } = await quotes.getQuote(ticker);
    const qtyMicro = req.body?.qtyMicro !== undefined ? Math.floor(Number(req.body.qtyMicro)) : undefined;
    const dollarsCents = req.body?.dollarsCents !== undefined ? Math.floor(Number(req.body.dollarsCents)) : undefined;
    const frozen = await tradingFrozenFor(user.id);
    const r = await buy({
      userId: user.id, ticker, qtyMicro, dollarsCents,
      priceCents: quote.priceCents, quoteTs: quote.asOf, quoteSource: quote.source,
      idempotencyKey: String(req.body?.idempotencyKey || ""),
      tradingFrozen: frozen,
    });
    res.json({ ok: true, deduped: r.deduped, entry: r.entry, qtyMicro: r.qtyMicro, costCents: r.costCents, portfolio: await portfolioFor(user.id) });
  } catch (err) {
    if (err instanceof QuoteError) { res.status(err.code === "UNAVAILABLE" ? 503 : 404).json({ error: err.message, code: err.code }); return; }
    ledgerError(res, err);
  }
});

app.post("/api/trades/sell", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers cannot trade." }); return; }
  try {
    const ticker = normalizeTicker(req.body?.ticker);
    const { quote } = await quotes.getQuote(ticker);
    const frozen = await tradingFrozenFor(user.id);
    const r = await sell({
      userId: user.id, ticker,
      qtyMicro: req.body?.qtyMicro !== undefined ? Math.floor(Number(req.body.qtyMicro)) : undefined,
      sellAll: req.body?.sellAll === true,
      priceCents: quote.priceCents, quoteTs: quote.asOf, quoteSource: quote.source,
      idempotencyKey: String(req.body?.idempotencyKey || ""),
      tradingFrozen: frozen,
    });
    res.json({ ok: true, deduped: r.deduped, entry: r.entry, qtyMicro: r.qtyMicro, proceedsCents: r.proceedsCents, portfolio: await portfolioFor(user.id) });
  } catch (err) {
    if (err instanceof QuoteError) { res.status(err.code === "UNAVAILABLE" ? 503 : 404).json({ error: err.message, code: err.code }); return; }
    ledgerError(res, err);
  }
});

// ---------- teacher ----------

app.get("/api/teacher/roster", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  const students = await q(
    `SELECT u.id, u.name, u.email, u.class_id, u.created_at, u.last_active_at,
            u.job_title, u.job_pay_cents,
            c.name AS class_name, c.trading_frozen,
            ac.id AS account_id, COALESCE(ac.cash_cents, 0) AS cash_cents
     FROM users u LEFT JOIN classes c ON c.id = u.class_id
     LEFT JOIN accounts ac ON ac.user_id = u.id
     WHERE u.role = 'student' ${classId ? "AND u.class_id = ?" : ""}
     ORDER BY u.name`,
    classId ? [classId] : [],
  );
  // Batched enrichment: ONE aggregate query for every student's share legs
  // (was: N sequential portfolio computations × several round-trips each —
  // the lag when switching classes).
  const acctIds = (students as any[]).map((s) => s.account_id).filter(Boolean);
  let legs: any[] = [];
  let fundingRows: any[] = [];
  if (acctIds.length) {
    const d = await dialect();
    const where = d === "pg" ? `WHERE account_id = ANY(?)` : `WHERE account_id IN (${acctIds.map(() => "?").join(",")})`;
    legs = await q(
      `SELECT account_id,id,ticker,kind,qty_micro,amount_cents,created_at
       FROM ledger ${where} AND ticker IS NOT NULL AND kind IN ('buy','sell') ORDER BY created_at,${d==='pg'?'ctid':'rowid'}`,
      d === "pg" ? [acctIds] : acctIds,
    );
    fundingRows = await q(
      `SELECT account_id, COALESCE(SUM(CASE WHEN kind IN ('cash_adjust','cash_reversal','transfer_in','transfer_out') THEN amount_cents ELSE 0 END), 0) AS net_funding
       FROM ledger ${where} GROUP BY account_id`,
      d === "pg" ? [acctIds] : acctIds,
    );
  }
  const histories=new Map<string,any[]>();
  for(const row of legs)histories.set(row.account_id,[...(histories.get(row.account_id)??[]),row]);
  const projected=new Map([...histories].map(([id,rows])=>[id,projectTradeHistory(rows)]));
  const tickers=[...new Set([...projected.values()].flatMap(p=>[...p.positions].filter(([,h])=>h.qty>0).map(([ticker])=>ticker)))];
  // Bounded concurrency: firing every unique ticker at once is how a class
  // switch used to trip Finnhub's per-minute limit and fail the whole batch.
  const prices=await quoteMany(quotes,tickers);
  const byAccount=new Map<string,{invested:number;market:number}>();
  const tradeCounts=new Map([...histories].map(([id,rows])=>[id,rows.length]));
  const fundingByAccount=new Map(fundingRows.map(r=>[r.account_id,Number(r.net_funding)]));
  for(const [id,p]of projected) {
    const agg={invested:0,market:0};
    for(const [ticker,h]of p.positions){if(h.qty<=0)continue;agg.invested+=h.basis;const price=prices.get(ticker);agg.market+=price==null?h.basis:Math.round(h.qty*price/MICRO);}
    byAccount.set(id,agg);
  }
  const out = (students as any[]).map((s) => {
    const agg = byAccount.get(s.account_id) ?? { invested: 0, market: 0 };
    const portfolioCents = Number(s.cash_cents) + agg.market;
    return {
      ...s,
      investedCents: agg.invested,
      portfolioCents,
      gainLossCents: portfolioCents - (fundingByAccount.get(s.account_id) ?? 0),
      trades: tradeCounts.get(s.account_id) ?? 0,
    };
  });
  res.json({ students: out });
});

app.get("/api/teacher/classes", requireCurrentTeacher, async (_req, res) => {
  res.json({ classes: await q(`SELECT c.*, (SELECT COUNT(*) FROM users u WHERE u.class_id = c.id AND u.role = 'student') AS students FROM classes c ORDER BY c.created_at`) });
});

app.get("/api/teacher/onboarding", requireCurrentTeacher, async (req, res) => {
  res.json({ profiles: await listRosterProfiles(String(req.query["classId"] || "") || undefined) });
});

app.post("/api/teacher/onboarding/import", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try {
    res.json(await importRosterProfiles({
      classId: String(req.body?.classId || ""), actorId: teacher.id,
      sourceLabel: String(req.body?.sourceLabel || ""), importKey: String(req.body?.importKey || ""), rows: req.body?.rows,
    }));
  } catch (err) { onboardingError(res, err); }
});

app.post("/api/teacher/onboarding/:id/approve", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try { res.json(await approveRosterProfile({ profileId: String(req.params.id || ""), actorId: teacher.id })); }
  catch (err) { onboardingError(res, err); }
});

app.post("/api/teacher/onboarding/:id/assign", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try { res.json(await assignRosterProfile({ profileId: String(req.params.id || ""), userId: String(req.body?.studentId || ""), actorId: teacher.id })); }
  catch (err) { onboardingError(res, err); }
});

app.post("/api/teacher/onboarding/:id/apply", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try { res.json(await applyRosterProfile({ profileId: String(req.params.id || ""), actorId: teacher.id })); }
  catch (err) { onboardingError(res, err); }
});

app.post("/api/teacher/classes", requireCurrentTeacher, async (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (name.length < 2 || name.length > 80) { res.status(400).json({ error: "Class name must be 2–80 characters." }); return; }
  let code = normalizeJoinCode(req.body?.joinCode || generateJoinCode());
  if (!validateJoinCode(code)) { res.status(400).json({ error: "Join code must be 4–12 letters/digits." }); return; }
  const id = newId("cls");
  try {
    await run(`INSERT INTO classes (id, name, join_code, trading_frozen, created_at) VALUES (?, ?, ?, 0, ?)`,
      [id, name, code, nowIso()]);
  } catch {
    res.status(409).json({ error: "That join code is taken. Pick another." });
    return;
  }
  res.json({ ok: true, class: { id, name, join_code: code } });
});

app.post("/api/teacher/freeze", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.body?.classId || "");
  const frozen = req.body?.frozen === true ? 1 : 0;
  const n = await run(`UPDATE classes SET trading_frozen = ? WHERE id = ?`, [frozen, classId]);
  if (!n) { res.status(404).json({ error: "Class not found." }); return; }
  res.json({ ok: true, frozen });
});

app.post("/api/teacher/cash", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try {
    const studentId = String(req.body?.studentId || "");
    const student = await one<{ id: string; role: string }>(`SELECT id, role FROM users WHERE id = ?`, [studentId]);
    if (!student || student.role !== "student") { res.status(404).json({ error: "Student not found." }); return; }
    const dollars = Number(req.body?.dollars);
    if (!Number.isFinite(dollars) || dollars === 0 || Math.abs(dollars) > 100000) {
      res.status(400).json({ error: "Enter a non-zero dollar amount (max $100,000)." });
      return;
    }
    const amountCents = Math.round(dollars * 100);
    const r = await adjustCash({
      userId: studentId, actorId: teacher.id, amountCents,
      reason: String(req.body?.reason || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    res.json({ ok: true, deduped: r.deduped, entry: r.entry, portfolio: await portfolioFor(studentId) });
  } catch (err) { ledgerError(res, err); }
});

app.post("/api/teacher/cash/reverse", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try {
    const r = await reverseCash({
      entryId: String(req.body?.entryId || ""),
      actorId: teacher.id,
      reason: String(req.body?.reason || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    res.json({ ok: true, deduped: r.deduped, entry: r.entry });
  } catch (err) { ledgerError(res, err); }
});

app.get("/api/teacher/audit", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  const studentId = String(req.query["studentId"] || "");
  const rows = await q(
    `SELECT l.*, u.name AS student_name, a.name AS actor_name
     FROM ledger l
     JOIN accounts ac ON ac.id = l.account_id
     JOIN users u ON u.id = ac.user_id
     LEFT JOIN users a ON a.id = l.actor_id
     ${studentId ? "WHERE u.id = ?" : classId ? "WHERE u.class_id = ?" : "WHERE 1=1"}
     ORDER BY l.created_at DESC LIMIT 500`,
    studentId ? [studentId] : classId ? [classId] : [],
  );
  // SQLite quirk note (resolved): actor name comes from users.name via alias.
  res.json({ entries: rows });
});

app.get("/api/teacher/student", requireCurrentTeacher, async (req, res) => {
  // Guarantees today's bills exist (in-memory no-op after the first call of
  // the school day), which is what lets the reads below skip per-student
  // issuance entirely.
  await refreshStatements();
  const studentId = String(req.query["studentId"] || "");
  const student = await one(`SELECT id, name, email, class_id, created_at, last_active_at, job_title, job_pay_cents, car_payment_cents, rent_cents, job_updated_at FROM users WHERE id = ? AND role = 'student'`, [studentId]);
  if (!student) { res.status(404).json({ error: "Student not found." }); return; }
  const countsP = q<{ kind: string; n: number }>(
    `SELECT l.kind AS kind, COUNT(*) AS n FROM ledger l
     JOIN accounts ac ON ac.id = l.account_id WHERE ac.user_id = ? GROUP BY l.kind`, [studentId],
  );
  const totalsP = one<{ added: number; removed: number }>(
    `SELECT COALESCE(SUM(CASE WHEN l.amount_cents > 0 AND l.kind IN ('cash_adjust','cash_reversal') THEN l.amount_cents ELSE 0 END), 0) AS added,
            COALESCE(SUM(CASE WHEN l.amount_cents < 0 AND l.kind IN ('cash_adjust','cash_reversal') THEN -l.amount_cents ELSE 0 END), 0) AS removed
     FROM ledger l JOIN accounts ac ON ac.id = l.account_id WHERE ac.user_id = ?`, [studentId],
  );
  // These seven are independent reads. Awaiting them inside one object
  // literal ran them strictly in sequence — ~60 serial round trips before the
  // teacher saw anything. They fan out now; the slowest one sets the pace.
  const [counts, totals, portfolio, history, invariant, bank, bankInvariant, deletion, modules] = await Promise.all([
    countsP,
    totalsP,
    portfolioFor(studentId),
    historyFor(studentId),
    checkInvariant(studentId),
    bankSummaryFor(studentId, { issue: false }),
    checkBankInvariant(studentId),
    deletionStatus(studentId),
    studentModuleDetail(studentId),
  ]);
  res.json({ student, counts, totals, portfolio, history, invariant, bank, bankInvariant, deletion, modules });
});

// Roster feed for the main dashboard: started / submitted counts per student.
app.get("/api/teacher/module-progress", requireCurrentTeacher, async (req, res) => {
  const classId = typeof req.query["classId"] === "string" && req.query["classId"] ? String(req.query["classId"]) : null;
  res.json(await moduleProgress(classId));
});

app.patch("/api/teacher/student", requireCurrentTeacher, async (req, res) => {
  const studentId = String(req.body?.studentId || "");
  const name = String(req.body?.name || "").trim();
  const classId = req.body?.classId == null ? null : String(req.body.classId);
  if (name.length < 2 || name.length > 100) { res.status(400).json({ error: "Student name must be 2–100 characters." }); return; }
  if (classId && !(await one(`SELECT id FROM classes WHERE id = ?`, [classId]))) { res.status(404).json({ error: "Class not found." }); return; }
  const n = await run(`UPDATE users SET name = ?, class_id = ? WHERE id = ? AND role = 'student'`, [name, classId, studentId]);
  if (!n) { res.status(404).json({ error: "Student not found." }); return; }
  res.json({ ok: true });
});

function parseJobPay(raw: unknown): number | null | undefined {
  // undefined = not supplied (leave unchanged); null = clear; number = set (cents).
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const dollars = typeof raw === "number" ? raw : Number(String(raw).replace(/[$,]/g, ""));
  if (!Number.isFinite(dollars) || dollars < 0 || dollars > 100000) return undefined;
  return Math.round(dollars * 100);
}

/** Teacher sets/clears a student's job + per-paycheck pay. */
app.post("/api/teacher/student/job", requireCurrentTeacher, async (req, res) => {
  const studentId = String(req.body?.studentId || "");
  const rawTitle = req.body?.jobTitle;
  const jobTitle = rawTitle == null ? null : String(rawTitle).trim();
  if (jobTitle !== null && (jobTitle.length < 2 || jobTitle.length > 80)) {
    res.status(400).json({ error: "Job title must be 2–80 characters (or empty to clear)." });
    return;
  }
  // Accept pay as dollars (jobPayDollars / jobPay) or integer cents (jobPayCents).
  let pay: number | null | undefined;
  if (req.body?.jobPayCents !== undefined) {
    const c = req.body.jobPayCents;
    if (c === null || c === "") pay = null;
    else if (!Number.isInteger(c) || c < 0 || c > 10000000) {
      res.status(400).json({ error: "Pay must be between $0 and $100,000 per paycheck (or empty to clear)." });
      return;
    } else pay = c;
  } else if (req.body?.jobPayDollars !== undefined || req.body?.jobPay !== undefined) {
    pay = parseJobPay(req.body?.jobPayDollars ?? req.body?.jobPay);
    if (pay === undefined) {
      res.status(400).json({ error: "Pay must be between $0 and $100,000 per paycheck (or empty to clear)." });
      return;
    }
  }
  let carPayment: number | null | undefined;
  if (req.body?.carPaymentDollars !== undefined) {
    carPayment = parseJobPay(req.body.carPaymentDollars);
    if (carPayment === undefined) { res.status(400).json({ error: "Car payment must be between $0 and $100,000 per month (or empty to clear)." }); return; }
  }
  let rent: number | null | undefined;
  if (req.body?.rentDollars !== undefined) {
    rent = parseJobPay(req.body.rentDollars);
    if (rent === undefined) { res.status(400).json({ error: "Rent must be between $0 and $100,000 per month (or empty to clear)." }); return; }
  }
  const student = await one<{ id: string }>(`SELECT id FROM users WHERE id = ? AND role = 'student'`, [studentId]);
  if (!student) { res.status(404).json({ error: "Student not found." }); return; }
  const sets: string[] = [];
  const params: unknown[] = [];
  if (rawTitle !== undefined) {
    sets.push(`job_title = ?`);
    params.push(jobTitle && jobTitle.length ? jobTitle : null);
  }
  if (pay !== undefined) {
    sets.push(`job_pay_cents = ?`);
    params.push(pay);
  }
  if (carPayment !== undefined) {
    sets.push(`car_payment_cents = ?`);
    params.push(carPayment);
  }
  if (rent !== undefined) {
    sets.push(`rent_cents = ?`);
    params.push(rent);
  }
  if (!sets.length) { res.status(400).json({ error: "No job changes supplied." }); return; }
  sets.push(`job_updated_at = ?`);
  params.push(nowIso());
  params.push(studentId);
  await run(`UPDATE users SET ${sets.join(", ")} WHERE id = ? AND role = 'student'`, params);
  const updated = await one(`SELECT id, name, job_title, job_pay_cents, car_payment_cents, rent_cents, job_updated_at FROM users WHERE id = ?`, [studentId]);
  res.json({ ok: true, student: updated });
});

/** Prepopulated job titles for a period: ClassBank snapshot + any teacher-set custom titles. */
app.get("/api/teacher/job-catalog", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  const file = classId === "class-p3-2026" ? "third-period.json" : classId === "class-p4-2026" ? "fourth-period.json" : null;
  const titles = new Map<string, { title: string; source: string }>();
  if (file) {
    try {
      const raw = fs.readFileSync(path.join(ROOT, "server", "seed-data", file), "utf8");
      const data = JSON.parse(raw);
      for (const s of data.students || []) {
        const t = String(s.job || "").trim();
        if (t && t.length >= 2 && !titles.has(t.toLowerCase())) titles.set(t.toLowerCase(), { title: t, source: "period" });
      }
    } catch { /* fall through to DB titles */ }
  } else {
    // No class filter: merge both periods so "All students" still offers every title.
    for (const f of ["third-period.json", "fourth-period.json"]) {
      try {
        const raw = fs.readFileSync(path.join(ROOT, "server", "seed-data", f), "utf8");
        const data = JSON.parse(raw);
        for (const s of data.students || []) {
          const t = String(s.job || "").trim();
          if (t && t.length >= 2 && !titles.has(t.toLowerCase())) titles.set(t.toLowerCase(), { title: t, source: "period" });
        }
      } catch { /* ignore */ }
    }
  }
  try {
    const rows = classId
      ? await q<{ job_title: string }>(`SELECT DISTINCT job_title FROM users WHERE role = 'student' AND class_id = ? AND job_title IS NOT NULL`, [classId])
      : await q<{ job_title: string }>(`SELECT DISTINCT job_title FROM users WHERE role = 'student' AND job_title IS NOT NULL`);
    for (const r of rows) {
      const t = String(r.job_title || "").trim();
      if (t && !titles.has(t.toLowerCase())) titles.set(t.toLowerCase(), { title: t, source: "custom" });
    }
  } catch { /* job columns may predate migration on a stale boot; snapshot titles still work */ }
  res.json({ jobs: [...titles.values()].sort((a, b) => a.title.localeCompare(b.title)) });
});

app.post("/api/teacher/bank/adjust", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try {
    const dollars = Number(req.body?.dollars);
    if (!Number.isFinite(dollars) || dollars === 0 || Math.abs(dollars) > 100000) { res.status(400).json({ error: "Enter a non-zero dollar amount (max $100,000)." }); return; }
    const result = await adjustBankBalance({
      userId: String(req.body?.studentId || ""), actorId: teacher.id,
      account: String(req.body?.account || "") as "checking" | "savings",
      amountCents: Math.round(dollars * 100), reason: String(req.body?.reason || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    res.json({ ok: true, ...result });
  } catch (err) { bankError(res, err); }
});

app.delete("/api/teacher/students/:id", requireCurrentTeacher, async (req, res) => {
  try {
    res.json(await deleteEmptyStudent({ userId: String(req.params.id || ""), confirmation: String(req.body?.confirmation || "") }));
  } catch (err) {
    if (err instanceof StudentAdminError) { res.status(err.code === "NOT_FOUND" ? 404 : err.code === "HAS_ACTIVITY" ? 409 : 400).json({ error: err.message, code: err.code }); return; }
    throw err;
  }
});

/** ClassBank reference snapshot (teacher-only): the pasted checking/savings
 *  figures next to live brokerage balances, for approving starting amounts. */
app.get("/api/teacher/reference", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  const file = classId === "class-p3-2026" ? "third-period.json" : classId === "class-p4-2026" ? "fourth-period.json" : null;
  if (!file) { res.json({ students: [] }); return; }
  try {
    const raw = fs.readFileSync(path.join(ROOT, "server", "seed-data", file), "utf8");
    const data = JSON.parse(raw);
    res.json({ students: data.students });
  } catch {
    res.json({ students: [] });
  }
});

// ---------- banking (student) ----------

function bankError(res: express.Response, err: unknown) {
  if (err instanceof BankError) {
    const status =
      err.code === "INSUFFICIENT_FUNDS" ? 422
      : err.code === "NOT_FOUND" ? 404
      : err.code === "NOT_YOUR_BILL" ? 403
      : err.code === "IDEMPOTENCY_CONFLICT" || err.code === "ALREADY_PAID" || err.code === "ALREADY_RESOLVED" ? 409
      : 400;
    res.status(status).json({ error: err.message, code: err.code });
    return;
  }
  throw err;
}

// ---- Class: sector sort activity ------------------------------------------
// Students file a basket of tickers into sector buckets. Practice, not a test:
// retries are allowed and every attempt is kept.

app.get("/api/class/activities", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const acts = await listActivities({ classId: user.class_id, publishedOnly: true });
  const [catalog, hidden] = await Promise.all([
    classModuleCatalog(user.class_id), hiddenClassModuleKeys(user.class_id),
  ]);
  const moduleNumbers = new Map(catalog.map((item) => [item.key, item.moduleNumber]));
  const out = [];
  for (const a of acts) {
    const key = classModuleKey("sort", a.id);
    if (hidden.has(key)) continue;
    const attempts = await attemptsFor(a.id, user.id);
    // Grading stays teacher-side: students only learn whether they submitted.
    const last = attempts.reduce((b: any, r: any) => (!b || r.attempt_no > b.attempt_no ? r : b), null);
    const draft = attempts.length ? null : await draftFor(a.id, user.id);
    out.push({
      id: a.id, title: a.title, prompt: a.prompt,
      tokenCount: a.tokens.length, bucketCount: a.buckets.length,
      attempts: attempts.length,
      submittedAt: last ? last.created_at : null,
      hasDraft: !!draft,
      createdAt: a.createdAt,
      moduleNumber: moduleNumbers.get(key),
    });
  }
  res.json({ activities: out });
});

app.get("/api/class/activities/:id", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const act = await getActivity(String(req.params["id"]));
  // An unpublished or other-class activity is reported as missing, not
  // forbidden: an unannounced assignment should not be discoverable.
  if (!act || act.status !== "published" || (act.classId && act.classId !== user.class_id)) {
    res.status(404).json({ error: "Activity not found." }); return;
  }
  const attempts = await attemptsFor(act.id, user.id);
  const draft = await draftFor(act.id, user.id);
  // No scores or correctness here — the teacher does the checking.
  res.json({
    id: act.id, title: act.title, prompt: act.prompt,
    buckets: act.buckets, tokens: act.tokens,
    attempts: attempts.map((a: any) => ({
      attemptNo: a.attempt_no,
      placements: JSON.parse(a.placements), createdAt: a.created_at,
    })),
    draft: draft ?? null, studentId: user.id,
  });
});

app.post("/api/class/activities/:id/draft", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers do not save drafts." }); return; }
  if (req.body?.studentId && req.body.studentId !== user.id) { res.status(409).json({ error: "The signed-in account changed. Reopen this module to continue." }); return; }
  const act = await getActivity(String(req.params["id"]));
  if (!act || (act.classId && act.classId !== user.class_id)) { res.status(404).json({ error: "Activity not found." }); return; }
  try {
    const d = await saveDraft({
      activityId: act.id, userId: user.id, placements: req.body?.placements ?? {},
    });
    res.json({ savedAt: d.updatedAt, placed: Object.keys(d.placements).length });
  } catch (err) {
    if (err instanceof SortError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({ error: err.message }); return; }
    throw err;
  }
});

app.post("/api/class/activities/:id/submit", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers do not submit activities." }); return; }
  const act = await getActivity(String(req.params["id"]));
  if (!act || (act.classId && act.classId !== user.class_id)) { res.status(404).json({ error: "Activity not found." }); return; }
  try {
    const result = await submitSort({
      activityId: act.id, userId: user.id,
      placements: req.body?.placements ?? {},
      idempotencyKey: typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : undefined,
    });
    // Grading is recorded for the teacher dashboard but never sent to the
    // student: a submit means "I'm done, please check it."
    const attempts = await attemptsFor(act.id, user.id);
    const saved = attempts.find((a: any) => a.attempt_no === result.attemptNo) ?? attempts[0];
    res.json({
      attemptNo: result.attemptNo,
      totalCount: result.totalCount,
      deduped: result.deduped,
      submittedAt: saved ? saved.created_at : new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof SortError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({ error: err.message }); return; }
    throw err;
  }
});

app.get("/api/teacher/activities", requireCurrentTeacher, async (_req, res) => {
  res.json({ activities: await listActivities({}) });
});

app.post("/api/teacher/activities", requireCurrentTeacher, async (req, res) => {
  const user = await currentUser(req);
  try {
    const act = await createActivity({
      classId: req.body?.classId || null,
      title: String(req.body?.title || ""),
      prompt: String(req.body?.prompt || ""),
      buckets: req.body?.buckets,
      tokens: req.body?.tokens,
      status: req.body?.status === "published" ? "published" : "draft",
      createdBy: user?.id ?? null,
    });
    res.json(act);
  } catch (err) {
    if (err instanceof SortError) { res.status(400).json({ error: err.message }); return; }
    throw err;
  }
});

app.post("/api/teacher/activities/:id/status", requireCurrentTeacher, async (req, res) => {
  const status = String(req.body?.status || "");
  if (!["draft", "published", "archived"].includes(status)) { res.status(400).json({ error: "Bad status." }); return; }
  try {
    await setStatus(String(req.params["id"]), status as any);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SortError) { res.status(404).json({ error: err.message }); return; }
    throw err;
  }
});

app.get("/api/teacher/activities/:id/progress", requireCurrentTeacher, async (req, res) => {
  const classId = typeof req.query["classId"] === "string" && req.query["classId"] ? String(req.query["classId"]) : null;
  const id = String(req.params["id"]);
  const act = await getActivity(id);
  if (!act) { res.status(404).json({ error: "Activity not found." }); return; }
  res.json({
    activity: { id: act.id, title: act.title, status: act.status, buckets: act.buckets, tokens: act.tokens },
    answerKey: answerKeyFor(act),
    students: await progressFor(id, classId),
    misses: await missesFor(id, classId),
  });
});

// ---- Class feed: announcements + portfolio-linked missions ----------------

app.get("/api/life-events", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  res.set("Cache-Control", "private, no-store");
  const education = await one<any>(`SELECT route_id,outcome,terms,created_at FROM education_decisions WHERE user_id=?`,[user.id]);
  const career = education ? [{id:`education:${user.id}`,title:"Education decision",description:`${JSON.parse(education.terms).title}. Fixed monthly education payment: $${(JSON.parse(education.terms).monthlyCents / 100).toFixed(2)}.`,newJobTitle:JSON.parse(education.outcome).title,newPayCents:JSON.parse(education.outcome).weeklyCents,createdAt:education.created_at}] : [];
  const events = [...await studentLifeEvents(user.id), ...await blackMondayEvents(undefined, user.id), ...career].sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ events: events.slice(0,10) });
});

app.get("/api/teacher/life-events", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  if (!classId || !(await one(`SELECT id FROM classes WHERE id = ?`, [classId]))) { res.status(400).json({ error: "Choose a period." }); return; }
  res.set("Cache-Control", "private, no-store");
  if (req.query.mode && !["life", "black_monday"].includes(String(req.query.mode))) { res.status(400).json({error:"Unknown wheel."}); return; }
  res.json({ options: req.query.mode === "black_monday" ? BLACK_MONDAY_OPTIONS : LIFE_EVENT_OPTIONS,
    events: req.query.mode === "black_monday" ? await blackMondayEvents(classId) : await classLifeEvents(classId) });
});

app.post("/api/teacher/life-events/spin", requireCurrentTeacher, async (req, res) => {
  const actor = (req as any).currentUser;
  try {
    if (req.body?.mode && !["life", "black_monday"].includes(req.body.mode)) { res.status(400).json({error:"Unknown wheel."}); return; }
    const event = await (req.body?.mode === "black_monday" ? spinBlackMonday : spinLifeEvent)({ classId: String(req.body?.classId || ""), studentId: String(req.body?.studentId || ""), actorId: actor.id });
    res.json({ event });
  } catch (err) {
    if (err instanceof LifeEventError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({ error: err.message, code: err.code }); return; }
    if (err instanceof BankError) { bankError(res, err); return; }
    throw err;
  }
});

app.get("/api/class/posts", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const posts = await listClassPosts({ classId: user.class_id, publishedOnly: true });
  const [catalog, hidden] = await Promise.all([
    classModuleCatalog(user.class_id), hiddenClassModuleKeys(user.class_id),
  ]);
  const moduleNumbers = new Map(catalog.map((item) => [item.key, item.moduleNumber]));
  const out = [];
  for (const post of posts) {
    const key = post.kind !== "announcement" ? classModuleKey("post", post.id) : null;
    if (key && hidden.has(key)) continue;
    const submission = post.kind !== "announcement" ? await latestClassPostSubmission(post.id, user.id) : null;
    const mission = post.kind === "portfolio_mission" ? await portfolioMissionState(post, user.id) : post.kind === "etf_mission" ? await etfMissionState(post, user.id) : post.kind === "bond_mission" ? await bondMissionState(post, user.id) : null;
    const draft = post.kind !== "announcement" ? await collegeDraftFor(post.id, user.id) : null;
    out.push({ ...post, hasDraft: !!draft, body: post.kind === "announcement" ? post.body : undefined, hasEarlierSubmission: post.kind === "college_pathways" && !!submission && submission.response?.version !== collegeResponseVersion(post), submittedAt: post.kind === "college_pathways" && submission?.response?.version !== collegeResponseVersion(post) ? null : submission?.createdAt ?? null, mission, moduleNumber: key ? moduleNumbers.get(key) : undefined });
  }
  res.json({ posts: out });
});

app.get("/api/class/posts/:id", requireAuth, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const post = await getClassPost(String(req.params.id));
  if (!post || post.status !== "published" || (post.classId && post.classId !== user.class_id)) {
    res.status(404).json({ error: "Class post not found." }); return;
  }
  if (post.kind !== "announcement" && (await hiddenClassModuleKeys(user.class_id)).has(classModuleKey("post", post.id))) {
    res.status(404).json({ error: "Class post not found." }); return;
  }
  const submission = post.kind !== "announcement" ? await latestClassPostSubmission(post.id, user.id) : null;
  const mission = post.kind === "portfolio_mission" ? await portfolioMissionState(post, user.id) : post.kind === "etf_mission" ? await etfMissionState(post, user.id) : post.kind === "bond_mission" ? await bondMissionState(post, user.id) : null;
  const draft = post.kind !== "announcement" ? await collegeDraftFor(post.id, user.id) : null;
  res.json({ ...post, submission, mission, draft, studentId: user.id, ...(post.kind === "college_pathways" && collegeResponseVersion(post) === 3 ? { initialResponse: await collegeCostsInitialResponse(user.id) } : {}) });
});

app.put("/api/class/posts/:id/draft", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  if (req.body?.studentId && req.body.studentId !== user.id) { res.status(409).json({ error: "The signed-in account changed. Reopen this module to continue." }); return; }
  const post = await getClassPost(String(req.params.id));
  if (!post) { res.status(404).json({ error: "Assignment not found." }); return; }
  try { res.json(await saveModuleDraft(post, user.id, req.body?.response)); }
  catch (err) {
    if (err instanceof ClassPostError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({ error: err.message }); return; }
    throw err;
  }
});

// ---- Bean Market live game (LIVE_GAME_PLAN.md) ----------------------------
// Every read settles a lapsed round first, which is what makes a timed game
// work without a server timer. Responses are no-store: a cached countdown is
// a wrong countdown.

function gameFail(err: unknown, res: express.Response): boolean {
  if (err instanceof GameError) {
    res.status(err.code === "NOT_FOUND" ? 404 : err.code === "CLOSED" ? 409 : 400).json({ error: err.message });
    return true;
  }
  return false;
}

app.get("/api/class/game", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  if (!user.class_id) { res.json({ game: null }); return; }
  res.set("Cache-Control", "private, no-store");
  res.json(await gameStudentView(user.class_id, user.id));
});

app.post("/api/class/game/allocate", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  if (!user.class_id) { res.status(404).json({ error: "You are not in a class." }); return; }
  const live = await liveGameFor(user.class_id);
  if (!live) { res.status(404).json({ error: "No game is running." }); return; }
  try {
    await allocateGame({
      sessionId: live.id, userId: user.id,
      allocation: {
        savings: Number(req.body?.savings), market: Number(req.body?.market), cash: Number(req.body?.cash),
      },
      forRound: req.body?.round != null ? Number(req.body.round) : undefined,
    });
    res.json(await gameStudentView(user.class_id, user.id));
  } catch (err) { if (!gameFail(err, res)) throw err; }
});

app.get("/api/teacher/game", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "");
  if (!classId) { res.status(400).json({ error: "Choose a class." }); return; }
  res.set("Cache-Control", "private, no-store");
  res.json(await gameTeacherView(classId));
});

app.post("/api/teacher/game", requireCurrentTeacher, async (req, res) => {
  try {
    const session = await createGame({
      classId: String(req.body?.classId || ""),
      createdBy: (req as any).currentUser?.id ?? null,
      roundCount: req.body?.roundCount != null ? Number(req.body.roundCount) : undefined,
      secondsPerRound: req.body?.secondsPerRound != null ? Number(req.body.secondsPerRound) : undefined,
      startingCents: req.body?.startingCents != null ? Number(req.body.startingCents) : undefined,
      outcomes: Array.isArray(req.body?.outcomes) ? req.body.outcomes.map(Number) : undefined,
    });
    res.json(await gameTeacherView(session.classId));
  } catch (err) { if (!gameFail(err, res)) throw err; }
});

// One control for the whole game: resolve this round and open the next, or
// end it if that was the last.
app.post("/api/teacher/game/:id/advance", requireCurrentTeacher, async (req, res) => {
  try {
    const session = await advanceGame(String(req.params["id"]));
    res.json(await gameTeacherView(session.classId));
  } catch (err) { if (!gameFail(err, res)) throw err; }
});

app.post("/api/teacher/game/:id/reopen", requireCurrentTeacher, async (req, res) => {
  try {
    const session = await reopenRound(String(req.params["id"]));
    res.json(await gameTeacherView(session.classId));
  } catch (err) { if (!gameFail(err, res)) throw err; }
});

app.post("/api/teacher/game/:id/end", requireCurrentTeacher, async (req, res) => {
  try {
    const existing = await getGame(String(req.params["id"]));
    if (!existing) { res.status(404).json({ error: "No such game." }); return; }
    await endGame(existing.id);
    res.json(await gameTeacherView(existing.classId));
  } catch (err) { if (!gameFail(err, res)) throw err; }
});

app.get("/api/class/presentation-investing", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({error:"Student access only."}); return; }
  res.set("Cache-Control", "private, no-store");
  try { res.json(await presentationState(user.id)); }
  catch(err) { if(err instanceof ClassPostError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({error:err.message}); return; } throw err; }
});
app.get("/api/teacher/classes/:id/presentation-investing", requireCurrentTeacher, async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try { res.json(await teacherPresentationState(String(req.params.id))); }
  catch(err) { if(err instanceof ClassPostError) { res.status(404).json({error:err.message}); return; } throw err; }
});
app.put("/api/teacher/classes/:id/presentation-investing", requireCurrentTeacher, async (req, res) => {
  try { res.json(await configurePresentation(String(req.params.id), (req as any).currentUser.id, req.body)); }
  catch(err) { if(err instanceof ClassPostError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({error:err.message}); return; } throw err; }
});

app.get("/api/class/posts/:id/education", requireAuth, async (req, res) => {
  const user = await currentUser(req); if (!user) { res.status(401).json({error:"Sign in required."}); return; }
  const post = await getClassPost(String(req.params.id)); if (!post) { res.status(404).json({error:"Assignment not found."}); return; }
  try { await educationAccess(post,user.id); res.json({ ...await educationState(user.id), paths: EDUCATION_PATHS }); }
  catch(err) { if (err instanceof ClassPostError) { res.status(err.code === "NOT_FOUND" ? 404 : 400).json({error:err.message}); return; } throw err; }
});
app.post("/api/class/posts/:id/education/choose", requireAuth, async (req, res) => {
  const user = await currentUser(req); if (!user || user.role !== "student") { res.status(403).json({error:"Student access only."}); return; }
  const post = await getClassPost(String(req.params.id)); if (!post) { res.status(404).json({error:"Assignment not found."}); return; }
  try { res.json(await chooseEducation({post,userId:user.id,routeId:String(req.body?.routeId || ""),reason:req.body?.reason,signature:req.body?.signature})); }
  catch(err) { if (err instanceof ClassPostError) { res.status(err.code === "NOT_FOUND" ? 404 : err.code === "NOT_READY" ? 422 : 400).json({error:err.message}); return; } throw err; }
});
app.get("/api/teacher/classes/:id/education", requireCurrentTeacher, async (req, res) => {
  res.json({ enabled: await educationEnabled(String(req.params.id)), decisions: await q<any>(`SELECT d.user_id,u.name,d.route_id,d.outcome,d.created_at FROM education_decisions d JOIN users u ON u.id=d.user_id WHERE u.class_id=? ORDER BY d.created_at DESC`,[String(req.params.id)]) });
});
app.put("/api/teacher/classes/:id/education", requireCurrentTeacher, async (req, res) => {
  if (typeof req.body?.enabled !== "boolean") { res.status(400).json({error:"Choose open or closed."}); return; }
  try { await setEducationEnabled(String(req.params.id),req.body.enabled); res.json({enabled:req.body.enabled}); }
  catch(err) { if (err instanceof ClassPostError) { res.status(404).json({error:err.message}); return; } throw err; }
});

// ---- Leaderboards: historical percentage returns and fresh dollar profit --

app.get("/api/class/leaderboard", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  const period = req.query.period;
  if (period !== undefined && period !== "3" && period !== "4") {
    res.status(400).json({ error: "Choose 3rd or 4th period." });
    return;
  }
  const classId = period === "3" ? "class-p3-2026"
    : period === "4" ? "class-p4-2026"
    : user.class_id;
  if (!classId) {
    res.json({ asOfDate: null, sort: "percent", stableMinReturnBp: STABLE_MIN_RETURN_BP, entries: [] });
    return;
  }
  const sort = req.query.sort === "stable" ? "stable" as const : "percent" as const;
  const refresh = ensureLeaderboardFresh(classId, quotes);
  if(req.query.sort==='gross') {
    const gross=await grossGainsFor(classId);
    res.json({...gross,stableMinReturnBp:STABLE_MIN_RETURN_BP,...refresh,entries:gross.entries.map(e=>({name:e.name,gainCents:e.gainCents,baselineAt:e.baselineAt,sectorsHeld:e.sectorsHeld,topPositionBp:e.topPositionBp,holdingsCount:e.holdingsCount,self:e.userId===user.id}))});
    return;
  }
  const board = await leaderboardFor(classId, { sort });
  // Map explicitly: valueCents and userIds of other students never leave here.
  res.json({
    asOfDate: board.asOfDate,
    sort: board.sort,
    stableMinReturnBp: board.stableMinReturnBp,
    ...refresh,
    entries: board.entries.map((e) => ({
      name: e.name,
      returnBp: e.returnBp,
      volBp: e.volBp,
      days: e.days,
      sectorsHeld: e.sectorsHeld,
      topPositionBp: e.topPositionBp,
      holdingsCount: e.holdingsCount,
      self: e.userId === user.id,
    })),
  });
});

app.post("/api/class/posts/:id/submit", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user || user.role !== "student") { res.status(403).json({ error: "Student access only." }); return; }
  const post = await getClassPost(String(req.params.id));
  if (!post || (post.classId && post.classId !== user.class_id) ||
      (await hiddenClassModuleKeys(user.class_id)).has(classModuleKey("post", post.id))) {
    res.status(404).json({ error: "Mission not found." }); return;
  }
  try {
    if (post.kind === "presentation_investing") {
      if (post.id !== PRESENTATION_POST_ID) { res.status(404).json({error:"Assignment not found."}); return; }
      if (req.body?.studentId !== user.id) { res.status(409).json({error:"Your signed-in account changed. Reopen this assignment."}); return; }
      res.json(await investPresentation(user.id, req.body?.response, quotes)); return;
    }
    res.json(await (post.kind === "banking_practice" ? submitBankingPractice : post.kind === "banking_basics" ? submitBankingBasics : post.kind === "financial_checkup" ? submitCheckup : post.kind === "bond_mission" ? submitBondMission : post.kind === "college_pathways" ? submitCollegePaths : post.kind === "etf_mission" ? submitEtfMission : submitPortfolioMission)({
      post, userId: user.id, response: req.body?.response,
      idempotencyKey: typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : undefined,
    }));
  } catch (err) {
    if (err instanceof ClassPostError) {
      res.status(err.code === "NOT_FOUND" ? 404 : err.code === "NOT_READY" ? 422 : 400).json({ error: err.message, code: err.code }); return;
    }
    throw err;
  }
});

app.get("/api/teacher/class-posts", requireCurrentTeacher, async (_req, res) => {
  res.json({ posts: await listClassPosts({}) });
});

app.post("/api/teacher/class-posts", requireCurrentTeacher, async (req, res) => {
  const teacher = (req as any).currentUser;
  try {
    res.json(await createClassPost({
      kind: String(req.body?.kind || ""), classId: req.body?.classId || null,
      title: String(req.body?.title || ""), summary: String(req.body?.summary || ""),
      body: String(req.body?.body || ""), spec: req.body?.spec,
      heroUrl: req.body?.heroUrl ? String(req.body.heroUrl) : null, createdBy: teacher.id,
    }));
  } catch (err) {
    if (err instanceof ClassPostError) { res.status(400).json({ error: err.message, code: err.code }); return; }
    throw err;
  }
});

app.post("/api/teacher/class-posts/:id/status", requireCurrentTeacher, async (req, res) => {
  const status = String(req.body?.status || "");
  if (!['draft', 'published', 'archived'].includes(status)) { res.status(400).json({ error: "Bad status." }); return; }
  try {
    await setClassPostStatus(String(req.params.id), status as any);
    res.json({ ok: true, status });
  } catch (err) {
    if (err instanceof ClassPostError) { res.status(404).json({ error: err.message }); return; }
    throw err;
  }
});

app.get("/api/teacher/classes/:id/modules", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.params.id);
  if (!(await one(`SELECT id FROM classes WHERE id = ?`, [classId]))) { res.status(404).json({ error: "Class not found." }); return; }
  const [modules, hidden] = await Promise.all([classModuleCatalog(classId), hiddenClassModuleKeys(classId)]);
  res.json({ modules, hidden: [...hidden] });
});

app.put("/api/teacher/classes/:id/modules", requireCurrentTeacher, async (req, res) => {
  try {
    const hidden = await replaceHiddenClassModules(String(req.params.id), Array.isArray(req.body?.hidden) ? req.body.hidden : []);
    res.json({ ok: true, hidden });
  } catch (err: any) {
    if (String(err?.message) === "Class not found.") { res.status(404).json({ error: err.message }); return; }
    throw err;
  }
});

app.get("/api/bank/details", requireAuth, async(req,res)=>{
  res.set("Cache-Control","private, no-store");
  const user=await currentUser(req);
  if(!user||user.role!=="student"){res.status(403).json({error:"Student access only."});return;}
  try{res.json(await bankDetailsFor(user.id));}catch(err){if(err instanceof ClassPostError){res.status(404).json({error:err.message});return;}throw err;}
});

app.get("/api/bank", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  await ensureEducationBills(user.id);
  const bank = await bankSummaryFor(user.id);
  const pf = await portfolioFor(user.id);
  res.json({
    checkingCents: bank.checkingCents,
    savingsCents: bank.savingsCents,
    savingsInterest: bank.savingsInterest,
    bills: bank.bills,
    garnishments: bank.garnishments,
    education: bank.education,
    monthlyBilling: bank.monthlyBilling,
    recent: bank.recent,
    brokerage: { cashCents: pf.cashCents, portfolioCents: pf.portfolioCents },
    job: { title: (user as any).job_title ?? null, payCents: (user as any).job_pay_cents ?? null },
  });
});

app.post("/api/bank/transfer", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers cannot move student money." }); return; }
  try {
    const dollars = Number(req.body?.dollars);
    if (!Number.isFinite(dollars) || dollars <= 0) {
      res.status(400).json({ error: "Enter a positive dollar amount." });
      return;
    }
    const r = await transfer({
      userId: user.id,
      from: req.body?.from,
      to: req.body?.to,
      amountCents: Math.round(dollars * 100),
      memo: String(req.body?.memo || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    await ensureEducationBills(user.id);
  const bank = await bankSummaryFor(user.id);
    res.json({ ok: true, deduped: r.deduped, entry: r.entry, bank });
  } catch (err) { bankError(res, err); }
});

app.post("/api/bank/bills/:id/pay", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers cannot pay student bills." }); return; }
  try {
    const dollars = req.body?.dollars === undefined || req.body?.dollars === "" ? undefined : Number(req.body.dollars);
    if (dollars !== undefined && (!Number.isFinite(dollars) || dollars <= 0)) {
      res.status(400).json({ error: "Enter a positive payment amount." }); return;
    }
    const r = await payBill({
      userId: user.id, billId: String(req.params.id),
      amountCents: dollars === undefined ? undefined : Math.round(dollars * 100),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    await ensureEducationBills(user.id);
  const bank = await bankSummaryFor(user.id);
    res.json({ ok: true, deduped: r.deduped, paidCents: r.paidCents, remainingCents: r.remainingCents, bank });
  } catch (err) { bankError(res, err); }
});

app.post("/api/bank/bills/:id/dispute", requireAuth, async (req, res) => {
  const user = await currentUser(req);
  if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
  if (user.role !== "student") { res.status(403).json({ error: "Teachers cannot dispute student bills." }); return; }
  try {
    const r = await disputeBill({
      userId: user.id, billId: String(req.params.id), reason: String(req.body?.reason || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    res.json({ ok: true, deduped: r.deduped, dispute: r.dispute, bank: await bankSummaryFor(user.id) });
  } catch (err) { bankError(res, err); }
});

// ---------- banking (teacher) ----------

app.get("/api/teacher/disputes", requireCurrentTeacher, async (req, res) => {
  const classId = String(req.query["classId"] || "") || undefined;
  if (classId) {
    const cls = await one(`SELECT id FROM classes WHERE id = ?`, [classId]);
    if (!cls) { res.status(404).json({ error: "Class not found." }); return; }
  }
  res.json({ disputes: await listDisputes(classId) });
});

app.post("/api/teacher/disputes/:id/resolve", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try {
    const r = await resolveDispute({
      disputeId: String(req.params.id),
      actorId: teacher.userId,
      resolution: String(req.body?.resolution || ""),
      idempotencyKey: String(req.body?.idempotencyKey || ""),
    });
    res.json({ ok: true, deduped: r.deduped, dispute: r.dispute });
  } catch (err) { bankError(res, err); }
});

/** Resolve + validate the student set for a class-scoped batch. */
async function batchStudents(classId: string, studentIds: unknown): Promise<{ id: string; name: string; job_pay_cents: number | null; car_payment_cents: number | null; rent_cents: number | null }[]> {
  if (!classId) throw new BankError("INVALID_INPUT", "Choose a class first.");
  const cls = await one(`SELECT id FROM classes WHERE id = ?`, [classId]);
  if (!cls) throw new BankError("NOT_FOUND", "Class not found.");
  const all = await q<{ id: string; name: string; job_pay_cents: number | null; car_payment_cents: number | null; rent_cents: number | null }>(
    `SELECT id, name, job_pay_cents, car_payment_cents, rent_cents FROM users WHERE role = 'student' AND class_id = ? ORDER BY name`, [classId],
  );
  if (studentIds === undefined || studentIds === null || studentIds === "") return all;
  if (!Array.isArray(studentIds) || !studentIds.length) {
    throw new BankError("EMPTY_BATCH", "Nothing selected — pick at least one student.");
  }
  const set = new Set(all.map((s) => s.id));
  const picked = all.filter((s) => (studentIds as unknown[]).includes(s.id));
  if (picked.length !== (studentIds as unknown[]).length) {
    throw new BankError("NOT_FOUND", "One or more selected students are not in this class.");
  }
  void set;
  return picked;
}

app.get("/api/teacher/bank", requireCurrentTeacher, async (req, res) => {
  // Was: two unconditional whole-school sweeps before a single row was read.
  // Now a no-op unless the school day has turned over since the last sweep.
  await refreshStatements();
  const classId = String(req.query["classId"] || "");
  const where = classId ? "AND u.class_id = ?" : "";
  const params = classId ? [classId] : [];
  const rows = await q(
    `SELECT u.id, u.name, u.email, u.class_id, c.name AS class_name,
            COALESCE(b.checking_cents, 0) AS checking_cents,
            COALESCE(b.savings_cents, 0) AS savings_cents,
            COALESCE(a.cash_cents, 0) AS brokerage_cents,
            COALESCE((SELECT SUM(w.amount_cents - w.paid_cents) FROM wage_claims w WHERE w.user_id = u.id), 0) AS garnishment_cents,
            (SELECT COUNT(*) FROM bills bl WHERE bl.user_id = u.id AND bl.paid_at IS NULL) AS bills_due,
            (SELECT COUNT(*) FROM bills bl WHERE bl.user_id = u.id AND bl.paid_at IS NULL AND bl.due_at < ?) AS bills_late
     FROM users u LEFT JOIN classes c ON c.id = u.class_id
     LEFT JOIN bank_accounts b ON b.user_id = u.id
     LEFT JOIN accounts a ON a.user_id = u.id
     WHERE u.role = 'student' ${where}
     ORDER BY u.name`,
    [nowIso(), ...params],
  );
  res.json({ students: rows });
});

app.post("/api/teacher/income/preview", requireCurrentTeacher, async (req, res) => {
  try {
    const monthly = req.body?.mode === "assigned_monthly";
    const assigned = monthly || req.body?.mode === "assigned";
    const dollars = Number(req.body?.dollars);
    if (!assigned && (!Number.isFinite(dollars) || dollars <= 0 || dollars > 100000)) {
      res.status(400).json({ error: "Enter a positive dollar amount (max $100,000)." });
      return;
    }
    const label = String(req.body?.label || "").trim();
    if (label.length < 2) { res.status(400).json({ error: "Give the deposit a short label." }); return; }
    const students = await batchStudents(String(req.body?.classId || ""), req.body?.studentIds);
    const cents = assigned ? null : Math.round(dollars * 100);
    const missing = assigned ? students.filter((s) => !(Number(s.job_pay_cents) > 0)) : [];
    if (missing.length) { res.status(400).json({ error: `Assigned pay is missing for: ${missing.map((s) => s.name).join(", ")}.` }); return; }
    const isPaycheck = req.body?.isPaycheck !== false;
    const items = await Promise.all(students.map(async s => {
      const amountCents = assigned ? monthly ? monthlyFromWeekly(Number(s.job_pay_cents)) : Number(s.job_pay_cents) : cents!;
      const debt = await one<{ cents: number }>(`SELECT COALESCE(SUM(amount_cents - paid_cents), 0) AS cents FROM wage_claims WHERE user_id = ?`, [s.id]);
      const withheldCents = isPaycheck ? Math.min(amountCents, Number(debt?.cents || 0)) : 0;
      return { ...s, amountCents, withheldCents, depositedCents: amountCents - withheldCents };
    }));
    res.json({ withheldCents: items.reduce((sum, s) => sum + s.withheldCents, 0), depositedCents: items.reduce((sum, s) => sum + s.depositedCents, 0), students: items, mode: monthly ? "assigned_monthly" : assigned ? "assigned" : "flat", perStudentCents: cents, totalCents: items.reduce((sum, s) => sum + s.amountCents, 0), count: students.length });
  } catch (err) { bankError(res, err); }
});

app.post("/api/teacher/income/issue", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try {
    const monthly = req.body?.mode === "assigned_monthly";
    const assigned = monthly || req.body?.mode === "assigned";
    const dollars = Number(req.body?.dollars);
    if (!assigned && (!Number.isFinite(dollars) || dollars <= 0 || dollars > 100000)) {
      res.status(400).json({ error: "Enter a positive dollar amount (max $100,000)." });
      return;
    }
    const label = String(req.body?.label || "").trim();
    if (label.length < 2) { res.status(400).json({ error: "Give the deposit a short label." }); return; }
    const students = await batchStudents(String(req.body?.classId || ""), req.body?.studentIds);
    const missing = assigned ? students.filter((s) => !(Number(s.job_pay_cents) > 0)) : [];
    if (missing.length) { res.status(400).json({ error: `Assigned pay is missing for: ${missing.map((s) => s.name).join(", ")}.` }); return; }
    const batchId = String(req.body?.batchId || "");
    if (!batchId) { res.status(400).json({ error: "Batch id is required (prevents double-posting)." }); return; }
    const cents = assigned ? 0 : Math.round(dollars * 100);
    const items = students.map((s) => ({ userId: s.id, label, amountCents: assigned ? monthly ? monthlyFromWeekly(Number(s.job_pay_cents)) : Number(s.job_pay_cents) : cents }));
    const r = await issueIncomeBatch({
      actorId: teacher.userId, batchId, isPaycheck: req.body?.isPaycheck !== false,
      items,
    });
    res.json({ ok: true, posted: r.posted, batchId: r.batchId, count: students.length, withheldCents: r.withheldCents, depositedCents: r.depositedCents, totalCents: items.reduce((sum, item) => sum + item.amountCents, 0) });
  } catch (err) { bankError(res, err); }
});

app.get("/api/teacher/classes/:id/monthly-billing", requireCurrentTeacher, async (req,res) => {
  const row=await one<any>(`SELECT * FROM monthly_billing_classes WHERE class_id=?`,[String(req.params.id)]);
  res.json({enabled:!!row?.enabled});
});
app.put("/api/teacher/classes/:id/monthly-billing", requireCurrentTeacher, async (req,res) => {
  if(typeof req.body?.enabled!=="boolean"){res.status(400).json({error:"Choose whether monthly bills are enabled."});return;}
  await setMonthlyBilling(String(req.params.id),req.body.enabled);
  res.json({enabled:req.body.enabled});
});
app.post("/api/teacher/classes/:id/refresh-monthly-bills", requireCurrentTeacher, async(req,res)=>{
  const students=await batchStudents(String(req.params.id),undefined);
  for(const student of students){await ensureEducationBills(student.id);await ensureMonthlyBills(student.id);}
  res.json({ok:true,count:students.length});
});

app.get("/api/teacher/bills/templates", requireCurrentTeacher, async (_req, res) => {
  res.json({ templates: await q(`SELECT * FROM bill_templates ORDER BY created_at DESC`) });
});

app.post("/api/teacher/bills/templates", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try {
    const dollars = Number(req.body?.dollars);
    if (!Number.isFinite(dollars) || dollars <= 0 || dollars > 100000) {
      res.status(400).json({ error: "Enter a positive dollar amount (max $100,000)." });
      return;
    }
    const feeDollars = req.body?.lateFeeDollars === undefined || req.body?.lateFeeDollars === "" ? 0 : Number(req.body.lateFeeDollars);
    if (!Number.isFinite(feeDollars) || feeDollars < 0 || feeDollars > 10000) {
      res.status(400).json({ error: "Late fee must be $0–$10,000." });
      return;
    }
    const r = await createBillTemplate({
      teacherId: teacher.userId,
      title: String(req.body?.title || ""),
      amountCents: Math.round(dollars * 100),
      lateFeeCents: Math.round(feeDollars * 100),
      description: String(req.body?.description || ""),
      sender: String(req.body?.sender || ""),
      documentTitle: String(req.body?.documentTitle || ""),
      documentBody: String(req.body?.documentBody || req.body?.description || ""),
    });
    res.json({ ok: true, id: r.id });
  } catch (err) { bankError(res, err); }
});

function draftInput(body: any) {
  const dollars = Number(body?.dollars);
  const feeDollars = body?.lateFeeDollars === undefined || body?.lateFeeDollars === "" ? 0 : Number(body.lateFeeDollars);
  return {
    studentId: String(body?.studentId || ""), classId: String(body?.classId || ""),
    title: String(body?.title || ""), amountCents: Math.round(dollars * 100),
    lateFeeCents: Math.round(feeDollars * 100), dueAt: String(body?.dueAt || ""),
    sender: String(body?.sender || ""), documentTitle: String(body?.documentTitle || ""),
    documentBody: String(body?.documentBody || ""),
  };
}

app.get("/api/teacher/bill-drafts", requireCurrentTeacher, async (req, res) => {
  res.json({ drafts: await listBillDrafts(String(req.query["classId"] || "")) });
});

app.post("/api/teacher/bill-drafts", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try { res.json(await createBillDraft({ ...draftInput(req.body), createdBy: teacher.userId })); }
  catch (err) { bankError(res, err); }
});

app.put("/api/teacher/bill-drafts/:id", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try { res.json(await updateBillDraft(String(req.params.id || ""), { ...draftInput(req.body), actorId: teacher.userId })); }
  catch (err) { bankError(res, err); }
});

app.post("/api/teacher/bill-drafts/:id/send", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try { res.json(await sendBillDraft(String(req.params.id || ""), teacher.userId)); }
  catch (err) { bankError(res, err); }
});

function parseBillForm(body: any) {
  const mode = String(body?.mode || "flat");
  const assignedRent = mode === "assigned_rent" || mode === "rent";
  const assignedCar = mode === "assigned_car" || mode === "car" || mode === "assigned";
  const assigned = assignedRent || assignedCar;
  const dollars = Number(body?.dollars);
  if (!assigned && (!Number.isFinite(dollars) || dollars <= 0 || dollars > 100000)) {
    throw new BankError("INVALID_INPUT", "Enter a positive dollar amount (max $100,000).");
  }
  const feeDollars = body?.lateFeeDollars === undefined || body?.lateFeeDollars === "" ? 0 : Number(body.lateFeeDollars);
  if (!Number.isFinite(feeDollars) || feeDollars < 0 || feeDollars > 10000) {
    throw new BankError("INVALID_INPUT", "Late fee must be $0–$10,000.");
  }
  const title = String(body?.title || "").trim();
  if (title.length < 2) throw new BankError("INVALID_INPUT", "Give the bill a short title.");
  assertBillSourceMatchesTitle(assignedRent ? "assigned_rent" : assignedCar ? "assigned_car" : "flat", title);
  const dueAt = String(body?.dueAt || "");
  if (!dueAt || isNaN(new Date(dueAt).getTime())) throw new BankError("INVALID_INPUT", "Pick a valid due date.");
  return {
    title, cents: assigned ? 0 : Math.round(dollars * 100), feeCents: Math.round(feeDollars * 100), dueAt,
    mode: assignedRent ? "assigned_rent" : assignedCar ? "assigned_car" : "flat",
    sender: String(body?.sender || "").trim().slice(0, 120),
    documentTitle: String(body?.documentTitle || "").trim().slice(0, 160),
    documentBody: String(body?.documentBody || body?.description || "").trim().slice(0, 8000),
  };
}

app.post("/api/teacher/bills/preview", requireCurrentTeacher, async (req, res) => {
  try {
    const form = parseBillForm(req.body);
    const students = await batchStudents(String(req.body?.classId || ""), req.body?.studentIds);
    if (form.mode !== "flat") {
      const key = form.mode === "assigned_rent" ? "rent_cents" : "car_payment_cents";
      const label = form.mode === "assigned_rent" ? "rent" : "car payment";
      const missing = students.filter((s) => !(Number((s as any)[key]) > 0));
      if (missing.length) { res.status(400).json({ error: `Assigned ${label} is missing for: ${missing.map((s) => s.name).join(", ")}.` }); return; }
      const items = students.map((s) => ({ ...s, amountCents: Number((s as any)[key]) }));
      res.json({
        students: items, mode: form.mode, perStudentCents: null,
        totalCents: items.reduce((sum, s) => sum + s.amountCents, 0),
        count: students.length, title: form.title, dueAt: form.dueAt, lateFeeCents: form.feeCents,
        sender: form.sender, documentTitle: form.documentTitle, documentBody: form.documentBody,
      });
      return;
    }
    res.json({
      students, mode: "flat", perStudentCents: form.cents, totalCents: form.cents * students.length,
      count: students.length, title: form.title, dueAt: form.dueAt, lateFeeCents: form.feeCents,
      sender: form.sender, documentTitle: form.documentTitle, documentBody: form.documentBody,
    });
  } catch (err) { bankError(res, err); }
});

app.post("/api/teacher/bills/issue", requireCurrentTeacher, async (req, res) => {
  const teacher = readSession(req)!;
  try {
    const form = parseBillForm(req.body);
    const students = await batchStudents(String(req.body?.classId || ""), req.body?.studentIds);
    const batchId = String(req.body?.batchId || "");
    if (!batchId) { res.status(400).json({ error: "Batch id is required (prevents double-issuing)." }); return; }
    const templateId = req.body?.templateId ? String(req.body.templateId) : null;
    if (form.mode !== "flat") {
      const key = form.mode === "assigned_rent" ? "rent_cents" : "car_payment_cents";
      const label = form.mode === "assigned_rent" ? "rent" : "car payment";
      const missing = students.filter((s) => !(Number((s as any)[key]) > 0));
      if (missing.length) { res.status(400).json({ error: `Assigned ${label} is missing for: ${missing.map((s) => s.name).join(", ")}.` }); return; }
      const r = await issueBillBatch({
        issuedBy: teacher.userId, batchId,
        items: students.map((s) => ({
          userId: s.id, title: form.title, amountCents: Number((s as any)[key]),
          lateFeeCents: form.feeCents, dueAt: form.dueAt, templateId,
          sender: form.sender, documentTitle: form.documentTitle, documentBody: form.documentBody,
        })),
      });
      const total = students.reduce((sum, s) => sum + Number((s as any)[key]), 0);
      res.json({ ok: true, issued: r.issued, batchId: r.batchId, mode: form.mode, totalCents: total });
      return;
    }
    const r = await issueBillBatch({
      issuedBy: teacher.userId, batchId,
      items: students.map((s) => ({
        userId: s.id, title: form.title, amountCents: form.cents,
        lateFeeCents: form.feeCents, dueAt: form.dueAt, templateId,
        sender: form.sender, documentTitle: form.documentTitle, documentBody: form.documentBody,
      })),
    });
    res.json({ ok: true, issued: r.issued, batchId: r.batchId, totalCents: form.cents * r.issued });
  } catch (err) { bankError(res, err); }
});

// ---------- static (prod) ----------

const dist = path.join(ROOT, "dist");
if (fs.existsSync(path.join(dist, "index.html"))) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

// ---------- boot ----------

// Safety net: Express 4 does not catch async route rejections, and Node 24
// crashes the process on unhandled rejections by default. A transient DB blip
// must cost one failed request, not the whole classroom server.
process.on("unhandledRejection", (err) => {
  console.error("[simlife] unhandled rejection (server stays up):", err);
});

/**
 * The whole-school billing sweep. Issuance depends on the school-calendar
 * date, not on who happens to load a page, so this runs at boot, on a 60s
 * tick, and on the reads that used to sweep inline — where it is now an
 * in-memory date comparison on every call but the first of each school day.
 *
 * Calling it from a request is what keeps the teacher's Banking tab timely
 * without paying for it: before this, that one endpoint swept EVERY student
 * in EVERY class on every load (~480 serial round trips with 40 students,
 * all of it re-confirming bills that were already current).
 */
const refreshStatements = dailyStatementRefresh(async now => {
  await ensureEducationBills(undefined, now);
  await ensureMonthlyBills(undefined, now);
});

async function boot() {  validateProductionEnv();
  await initSchema();
  await ensureColumn("users", "last_active_at", "TEXT");
  await ensureColumn("users", "job_title", "TEXT");
  await ensureColumn("users", "job_pay_cents", "INTEGER");
  await ensureColumn("users", "job_updated_at", "TEXT");
  await ensureColumn("users", "car_payment_cents", "INTEGER");
  await ensureColumn("users", "rent_cents", "INTEGER");
  await ensureColumn("roster_profiles", "rent_cents", "INTEGER");
  await ensureColumn("bank_accounts", "interest_residual_micros", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("bank_accounts", "interest_accrued_at", "TEXT");
  await ensureColumn("bill_templates", "sender", "TEXT");
  await ensureColumn("bill_templates", "document_title", "TEXT");
  await ensureColumn("bill_templates", "document_body", "TEXT");
  await ensureColumn("bills", "paid_cents", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("bills", "sender", "TEXT");
  await ensureColumn("bills", "document_title", "TEXT");
  await ensureColumn("bills", "document_body", "TEXT");
  await ensureColumn("bill_disputes", "resolved_by", "TEXT");
  await ensureColumn("bill_disputes", "resolve_key", "TEXT");
  await ensureGameColumns();
  await ensureCollegeAssignment();
  await ensureCollegeCostsAssignment();
  await ensureEducationAssignment();
  await ensureBondAssignment();
  await ensureFinancialCheckup();
  await ensureBankingBasics();
  await ensureBankingPractice();
  await ensurePresentationAssignment();
  await ensureGrossGainRound();
  await refreshStatements();
  // Ticks check the date in memory; only a new school day reaches the DB.
  const educationTimer = setInterval(() => { void refreshStatements().catch(err => console.error("[monthly statements]", err instanceof Error ? err.message : "Statement refresh failed")); }, 60_000);
  educationTimer.unref();
  if (demoEnabled()) await ensureDemoUsers();
  // Capture fresh starting valuations for both teaching periods after deployment.
  // Existing round baselines survive restarts. The quote queue keeps this off the boot path.
  for(const cls of await q<{id:string}>(`SELECT id FROM classes WHERE id IN ('class-p3-2026','class-p4-2026')`))ensureLeaderboardFresh(cls.id,quotes);
  app.listen(PORT, HOST, () => {
    console.log(`[simlife] api on http://${HOST}:${PORT} (quotes: ${quotes.providerName})`);
  });
}

// Friendlier audit SELECT: the LEFT JOIN alias above selects a.* name via subquery fallback.
app.use(((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[simlife] error:", err);
  res.status(500).json({ error: "Something went wrong. Try again." });
}) as express.ErrorRequestHandler);

boot().catch((err) => {
  console.error("[simlife] boot failed:", err);
  process.exit(1);
});
