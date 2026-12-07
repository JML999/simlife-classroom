/**
 * Bean Market — the live in-class game. See LIVE_GAME_PLAN.md.
 *
 * TeacherBeanMarket is BOTH the control panel and the projector: Justin signs
 * in on the smart board, so one screen is read from twenty feet away and
 * clicked from arm's length. The leaderboard wins the layout; controls sit in
 * one strip; destructive actions confirm, because a mis-click is public.
 *
 * Both sides poll every 2s. There is no socket and no server timer: the server
 * hands back secondsRemaining and the client counts down locally between
 * polls, which self-corrects a wrong Chromebook clock with no offset maths.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import {
  BEAN, DEFAULT_EXPENSES, DEFAULT_OUTCOMES, DEFAULT_ROUNDS, DEFAULT_SECONDS_PER_ROUND,
  DEFAULT_STARTING_CENTS, PENALTY_CENTS, formatBeans, formatBp, outcomeLabel,
} from "../shared/live-game";

const POLL_MS = 2000;
/** No game running: check occasionally instead of twice a second. */
const IDLE_POLL_MS = 15_000;

/**
 * Poll while this pane is actually being looked at.
 *
 * Three reasons a 2s interval was costing more than it should: the pane is
 * now kept mounted when you switch tabs (see Keep), a backgrounded browser
 * tab kept asking, and a class with no game running polled just as hard as
 * one mid-round. Overlap is prevented too — a slow answer no longer has a
 * second request stacked behind it.
 */
function useVisiblePoll(load: () => Promise<unknown>, visible: boolean, active: boolean) {
  useEffect(() => {
    if (!visible) return;
    let stopped = false;
    let timer = 0;
    let running = false;
    const period = () => (active ? POLL_MS : IDLE_POLL_MS);
    const cycle = async () => {
      if (stopped || running || document.hidden) { schedule(); return; }
      running = true;
      try { await load(); } finally { running = false; schedule(); }
    };
    const schedule = () => { if (!stopped) timer = window.setTimeout(cycle, period()); };
    void cycle();
    // A tab brought back to the front should show current data at once
    // rather than after the remainder of its interval.
    const onShow = () => { if (!document.hidden) { window.clearTimeout(timer); void cycle(); } };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load, visible, active]);
}

/** Counts down locally between polls; re-syncs whenever the server answers. */
function useCountdown(serverSeconds: number | undefined, tick: number) {
  const [left, setLeft] = useState(serverSeconds ?? 0);
  useEffect(() => { setLeft(serverSeconds ?? 0); }, [serverSeconds, tick]);
  useEffect(() => {
    if (left <= 0) return;
    const t = window.setTimeout(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [left]);
  return left;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// ---------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------

/** Ten coins, each worth a tenth of whatever the student currently has. */
const COINS = 10;
const PER_COIN_PCT = 100 / COINS;

type Pot = "savings" | "market" | "cash";
const POTS: { key: Pot; label: string; note: string }[] = [
  // Growth / Steady / Safe — the same three words as the Week 1 deck, so the
  // game is a demonstration of the vocabulary rather than a second one.
  { key: "market", label: "Growth", note: "could go up or down a lot" },
  { key: "savings", label: "Steady", note: "always grows a little" },
  { key: "cash", label: "Safe", note: "never moves — ready for a bill" },
];

/**
 * A bill is only ever shown AFTER it has landed — the shock is the mechanic.
 * It names where the money actually came from, because "you had to sell stock
 * at the bottom to pay this" is the sentence the whole round exists to earn.
 */
function BillNotice({ bill }: { bill: any }) {
  const from: string[] = [];
  if (bill.fromCash > 0) from.push(`${formatBeans(bill.fromCash)} out of Safe`);
  if (bill.fromSteady > 0) {
    from.push(`${formatBeans(bill.fromSteady)} out of Steady (plus a ${formatBeans(bill.fee)} early-withdrawal fee)`);
  }
  if (bill.soldGrowth > 0) from.push(`${formatBeans(bill.soldGrowth)} by selling Growth at this round's price`);
  return (
    <div className="bean-outcome bad" role="status">
      <strong>{bill.label}: {formatBeans(bill.cents)} beans.</strong>{" "}
      {from.length > 0 ? <>Paid with {from.join(", then ")}.</> : null}{" "}
      {bill.shortfall > 0 && (
        <>You could not cover it — you are <strong>{formatBeans(bill.shortfall)} in the hole</strong>,
        {" "}plus a {formatBeans(bill.penalty)} late penalty.</>
      )}
    </div>
  );
}

export function BeanMarket({ onBack, visible = true }: { onBack?: () => void; visible?: boolean }) {
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [polls, setPolls] = useState(0);
  // How many coins sit in each pot. Everything else is derived, so the UI can
  // never disagree with itself about what has been allocated.
  const [pots, setPots] = useState<Record<Pot, number>>({ savings: 0, market: 0, cash: 0 });
  const touched = useRef(false);

  // Dragging: pointer events, so one code path covers mouse, finger and pen.
  // HTML5 drag-and-drop never fires on touch, which would lock out every
  // student on a phone.
  const [drag, setDrag] = useState<{ from: Pot | "tray"; x: number; y: number; moved: boolean } | null>(null);
  const [hover, setHover] = useState<Pot | "tray" | null>(null);
  const potRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const trayRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<any>("/api/class/game", { cache: "no-store" });
      setState(r); setPolls((n) => n + 1);
      if (!touched.current && r.game?.allocation) {
        const a = r.game.allocation;
        setPots({
          savings: Math.round(a.savings / PER_COIN_PCT),
          market: Math.round(a.market / PER_COIN_PCT),
          cash: Math.round(a.cash / PER_COIN_PCT),
        });
      }
    } catch (e: any) { setErr(e.message); }
  }, []);
  const game = state?.game;
  useVisiblePoll(load, visible, game?.status === "running");
  const left = useCountdown(game?.secondsRemaining, polls);
  useEffect(() => { touched.current = false; setPots({ savings: 0, market: 0, cash: 0 }); }, [game?.round]);

  const placed = pots.savings + pots.market + pots.cash;
  const inTray = COINS - placed;

  const zoneAt = (x: number, y: number): Pot | "tray" | null => {
    for (const [name, el] of Object.entries(potRefs.current)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return name as Pot;
    }
    const t = trayRef.current?.getBoundingClientRect();
    if (t && x >= t.left && x <= t.right && y >= t.top && y <= t.bottom) return "tray";
    return null;
  };

  const move = (from: Pot | "tray", to: Pot | "tray") => {
    if (from === to) return;
    touched.current = true;
    setPots((p) => {
      const n = { ...p };
      if (from !== "tray") { if (n[from] <= 0) return p; n[from] -= 1; }
      else if (COINS - (n.savings + n.market + n.cash) <= 0) return p;
      if (to !== "tray") n[to] += 1;
      return n;
    });
  };

  const onDown = (from: Pot | "tray") => (e: React.PointerEvent) => {
    if (from !== "tray" && pots[from] <= 0) return;
    if (from === "tray" && inTray <= 0) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ from, x: e.clientX, y: e.clientY, moved: false });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > 6 || Math.abs(e.clientY - drag.y) > 6;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
    if (moved) setHover(zoneAt(e.clientX, e.clientY));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const { from, moved } = drag;
    const to = moved ? zoneAt(e.clientX, e.clientY) : null;
    setDrag(null); setHover(null);
    if (moved) { if (to) move(from, to); return; }
    // A tap, not a drag: a coin in a pot goes back to the tray, and a tap on
    // the tray does nothing (you tap the pot you want instead).
    if (from !== "tray") move(from, "tray");
  };

  if (!state) return <div className="bean-game"><p>Loading…</p></div>;
  if (!game) return (
    <div className="bean-game">
      {onBack && <button className="ghost" onClick={onBack}>Back</button>}
      <div className="panel"><p className="hint">No game is running. Your teacher will start one.</p></div>
    </div>
  );

  const ended = game.status === "ended";
  const perCoin = Math.round(game.balanceCents / COINS);

  const submit = async () => {
    if (busy || inTray !== 0) return;
    setBusy(true); setErr("");
    try {
      setState(await api<any>("/api/class/game/allocate", {
        method: "POST",
        body: JSON.stringify({
          savings: pots.savings * PER_COIN_PCT,
          market: pots.market * PER_COIN_PCT,
          cash: pots.cash * PER_COIN_PCT,
          // The round on screen, so an answer arriving after the buzzer is
          // refused rather than applied to the round that just opened.
          round: game.round,
        }),
      }));
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const coin = (from: Pot | "tray", i: number) => (
    <button key={`${from}-${i}`} className="bean-coin" aria-label={from === "tray" ? "Unplaced coin" : `Coin in ${from}, tap to take it back`}
      onPointerDown={onDown(from)} onPointerMove={onMove} onPointerUp={onUp}
      onPointerCancel={() => { setDrag(null); setHover(null); }} />
  );

  return (
    <div className="bean-game">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "start" }}>
        <div>
          <div className="eyebrow">Bean Market</div>
          <h2>{ended ? "Final results" : `Round ${game.round} of ${game.roundCount}`}</h2>
        </div>
        {onBack && <button className="ghost" onClick={onBack}>Back</button>}
      </div>

      <div className="bean-topline">
        <div className="bean-balance">
          <span>Your beans</span>
          <strong>{formatBeans(game.balanceCents)}</strong>
          <em className={game.balanceCents >= game.startingCents ? "up" : "down"}>
            {game.balanceCents >= game.startingCents ? "+" : "−"}
            {formatBeans(Math.abs(game.balanceCents - game.startingCents))} since the start
          </em>
        </div>
        {!ended && <div className={`bean-clock${left <= 10 ? " urgent" : ""}`}><span>Time left</span><strong>{clock(left)}</strong></div>}
      </div>

      {game.lastOutcomeBp != null && (
        <div className={`bean-outcome ${game.lastOutcomeBp >= 0 ? "good" : "bad"}`}>
          Last round the market was <strong>{formatBp(game.lastOutcomeBp)}</strong> — {outcomeLabel(game.lastOutcomeBp)}
        </div>
      )}

      {game.lastExpense && <BillNotice bill={game.lastExpense} />}

      {err && <div className="error" role="alert">{err}</div>}

      {ended ? (
        <div className="panel"><p>The game is over. Your teacher has the final board.</p></div>
      ) : left <= 0 ? (
        <div className="panel"><p className="hint">Round closed — waiting for the results…</p></div>
      ) : (
        <>
          <div ref={trayRef} className={`panel bean-tray${hover === "tray" ? " over" : ""}`}>
            <div className="bean-tray-head">
              <h3>{inTray > 0 ? `Your ${COINS} coins — ${inTray} left to place` : "All coins placed"}</h3>
              <span className="small">each coin = {formatBeans(perCoin)} beans</span>
            </div>
            <div className="bean-coins">
              {Array.from({ length: inTray }, (_, i) => coin("tray", i))}
              {inTray === 0 && <span className="small">Drag a coin back here to change your mind.</span>}
            </div>
            <p className="small">Drag your coins into the pots below — or tap a coin in a pot to take it back.</p>
          </div>

          <div className="bean-pots">
            {POTS.map(({ key, label, note }) => (
              <div key={key} ref={(el) => { potRefs.current[key] = el; }}
                className={`panel bean-pot${hover === key ? " over" : ""}${drag?.moved ? " targetable" : ""}`}>
                <button className="bean-pot-head" onClick={() => inTray > 0 && move("tray", key)}
                  disabled={inTray === 0} aria-label={`Put a coin in ${label}`}>
                  <strong>{label}</strong>
                  <span className="small">{note}</span>
                </button>
                <div className="bean-coins bean-pot-coins">
                  {Array.from({ length: pots[key] }, (_, i) => coin(key, i))}
                  {pots[key] === 0 && <span className="small bean-pot-empty">drop coins here</span>}
                </div>
                <div className="bean-pot-foot">
                  <strong>{pots[key] * PER_COIN_PCT}%</strong>
                  <span>{formatBeans(perCoin * pots[key])} beans</span>
                </div>
              </div>
            ))}
          </div>

          {drag?.moved && <div className="bean-coin-ghost" style={{ left: drag.x, top: drag.y }} />}

          <div className="row" style={{ marginTop: 12, alignItems: "center", gap: 12 }}>
            <button disabled={busy || inTray !== 0} onClick={submit}>
              {busy ? "Locking in…" : game.submitted ? "Change my answer" : "Lock it in"}
            </button>
            {inTray > 0 && <span className="small">Place all {COINS} coins to lock in.</span>}
            {game.submitted && inTray === 0 && <span className="small">Locked in. You can change it until the clock runs out.</span>}
            {!game.submitted && inTray === 0 && <span className="small">No answer by the buzzer = all your beans sit in cash.</span>}
          </div>
        </>
      )}

      {game.history?.length > 0 && (
        <div className="panel" style={{ marginTop: 14 }}>
          <h3>Your rounds</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Round</th><th>Growth</th><th>Steady</th><th>Safe</th><th>Started</th><th>Bill</th><th>Ended</th></tr></thead>
            <tbody>
              {game.history.map((h: any) => (
                <tr key={h.round_no}>
                  <td>{h.round_no}</td><td>{h.market_pct}%</td><td>{h.savings_pct}%</td><td>{h.cash_pct}%</td>
                  <td>{formatBeans(h.opening_cents)}</td>
                  <td className={h.expense_cents > 0 ? "down" : undefined}>
                    {h.expense_cents > 0 ? `−${formatBeans(h.expense_cents)}` : "—"}
                  </td>
                  <td className={h.closing_cents >= h.opening_cents ? "up" : "down"}>{formatBeans(h.closing_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Teacher / smart board
// ---------------------------------------------------------------------------

export function TeacherBeanMarket({ classId, visible = true }: { classId: string; visible?: boolean }) {
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [polls, setPolls] = useState(0);
  const [confirm, setConfirm] = useState<"reopen" | "end" | null>(null);
  const [present, setPresent] = useState(false);
  const [rounds, setRounds] = useState(String(DEFAULT_ROUNDS));
  const [seconds, setSeconds] = useState(String(DEFAULT_SECONDS_PER_ROUND));
  const [beans, setBeans] = useState(String(DEFAULT_STARTING_CENTS / BEAN));

  const load = useCallback(async () => {
    if (!classId) return;
    try { setState(await api<any>(`/api/teacher/game?classId=${classId}`, { cache: "no-store" })); setPolls((n) => n + 1); }
    catch (e: any) { setErr(e.message); }
  }, [classId]);
  const game = state?.game;
  useVisiblePoll(load, visible, game?.status === "running");
  const left = useCountdown(game?.secondsRemaining, polls);

  const post = async (url: string, body?: any) => {
    setBusy(true); setErr(""); setConfirm(null);
    try { setState(await api<any>(url, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) })); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  if (!state) return <p className="small">Loading…</p>;

  if (!game || game.status === "ended") {
    const board = state.leaderboard ?? [];
    return (
      <div className="bean-teacher">
        {game?.status === "ended" && board.length > 0 && (
          <>
            <div className="bean-board-head"><h2>Final standings</h2><span>{game.roundCount} rounds</span></div>
            <Board rows={board} startingCents={game.startingCents} />
          </>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <div className="panel" style={{ marginTop: 14 }}>
          <h2>Start a Bean Market game</h2>
          <p className="hint">Everyone in this class plays. The market sequence is fixed now, so you can see the whole game before you start — the crash sits at round 6 by default.</p>
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <div className="field"><label htmlFor="bm-rounds">Rounds</label>
              <input id="bm-rounds" value={rounds} onChange={(e) => setRounds(e.target.value)} inputMode="numeric" /></div>
            <div className="field"><label htmlFor="bm-secs">Seconds per round</label>
              <input id="bm-secs" value={seconds} onChange={(e) => setSeconds(e.target.value)} inputMode="numeric" /></div>
            <div className="field"><label htmlFor="bm-beans">Starting beans</label>
              <input id="bm-beans" value={beans} onChange={(e) => setBeans(e.target.value)} inputMode="numeric" /></div>
          </div>
          <div className="bean-deck">
            {DEFAULT_OUTCOMES.slice(0, Number(rounds) || 0).map((bp, i) => {
              const bill = DEFAULT_EXPENSES.find((e) => e.round === i + 1);
              return (
                <span key={i} className={`bean-chip ${bp >= 0 ? "good" : "bad"}`}>
                  R{i + 1} {formatBp(bp)}
                  {bill && <em title={bill.label}> · bill {formatBeans(bill.cents)}</em>}
                </span>
              );
            })}
          </div>
          <p className="hint">
            Bills land on {DEFAULT_EXPENSES.filter((e) => e.round <= (Number(rounds) || 0))
              .map((e) => `round ${e.round} (${e.label}, ${formatBeans(e.cents)})`).join(", ")}
            {" "}— after that round's market move, so a student with nothing in Safe has to sell Growth to pay.
            Students are never warned, so don't read this part out. Anyone who still can't cover it goes into
            the hole and takes a {formatBeans(PENALTY_CENTS)} penalty.
          </p>
          <div className="row" style={{ marginTop: 10 }}>
            <button disabled={busy || !classId} onClick={() => post("/api/teacher/game", {
              classId, roundCount: Number(rounds), secondsPerRound: Number(seconds),
              startingCents: Math.round(Number(beans) * BEAN),
            })}>{busy ? "Starting…" : "Start game"}</button>
          </div>
        </div>
      </div>
    );
  }

  const waiting = game.playerCount - game.submittedCount;

  // On the smart board the game should own the screen. The same markup is
  // rendered either inline (while setting up) or full-bleed through a portal
  // (while playing), so there is only one thing to keep correct.
  const stage = (
    <>
      <div className="bean-stage">
        <div className="bean-stage-left">
          <span className="eyebrow">Bean Market · live</span>
          <h2>Round {game.round} <small>of {game.roundCount}</small></h2>
          {game.lastOutcomeBp != null && (
            <p className={`bean-last ${game.lastOutcomeBp >= 0 ? "good" : "bad"}`}>
              Last round: <strong>{formatBp(game.lastOutcomeBp)}</strong> {outcomeLabel(game.lastOutcomeBp)}
            </p>
          )}
          {game.lastExpense && (
            <p className="bean-last bad">
              And the bill: <strong>{game.lastExpense.label}</strong> — {formatBeans(game.lastExpense.cents)} beans,
              {" "}charged to everyone.
            </p>
          )}
        </div>
        <div className={`bean-stage-clock${left <= 10 ? " urgent" : ""}`}>{clock(left)}</div>
        <div className="bean-stage-right">
          <strong>{game.submittedCount}/{game.playerCount}</strong>
          <span>{waiting === 0 ? "everyone is in" : `${waiting} still deciding`}</span>
        </div>
      </div>

      {err && <div className="error" role="alert">{err}</div>}

      <div className="bean-controls">
        <button disabled={busy} onClick={() => post(`/api/teacher/game/${game.id}/advance`)}>
          {game.round >= game.roundCount ? "Reveal & finish" : `Reveal round ${game.round} → start ${game.round + 1}`}
        </button>
        <button className="ghost" disabled={busy} onClick={() => setConfirm("reopen")}>Redo this round</button>
        <button className="ghost" disabled={busy} onClick={() => setConfirm("end")}>End game</button>
      </div>

      {confirm && (
        <div className="confirm">
          <p><strong>
            {confirm === "reopen"
              ? `Redo round ${game.round}? Every answer for this round is thrown away and the clock restarts.`
              : "End the game now? The current round is resolved and no more rounds are played."}
          </strong></p>
          <div className="row">
            <button disabled={busy} onClick={() => post(`/api/teacher/game/${game.id}/${confirm === "reopen" ? "reopen" : "end"}`)}>
              Yes, {confirm === "reopen" ? "redo it" : "end it"}
            </button>
            <button className="ghost" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </div>
      )}

      <Board rows={state.leaderboard ?? []} startingCents={game.startingCents} showSubmitted />
    </>
  );

  if (present) {
    return createPortal(
      <div className="bean-present" role="dialog" aria-modal="true" aria-label="Bean Market, live">
        <div className="bean-present-top">
          <span>SIMLIFE · BEAN MARKET</span>
          <button className="ghost" onClick={() => setPresent(false)}>Exit full screen ×</button>
        </div>
        <div className="bean-present-body">{stage}</div>
      </div>,
      document.body);
  }

  return (
    <div className="bean-teacher">
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 8 }}>
        <button className="ghost" onClick={() => setPresent(true)}>Full screen for the board ⤢</button>
      </div>
      {stage}
    </div>
  );
}

/** Projector-scale standings. Readable from the back of the room. */
function Board({ rows, startingCents, showSubmitted }: { rows: any[]; startingCents: number; showSubmitted?: boolean }) {
  if (!rows.length) return <p className="small">No students in this class yet.</p>;
  const top = rows[0]?.balanceCents ?? 0;
  return (
    <ol className="bean-board">
      {rows.map((r, i) => (
        <li key={r.userId} className={i === 0 ? "lead" : ""}>
          <span className="bean-rank">{i + 1}</span>
          <span className="bean-name">{r.name}</span>
          {showSubmitted && <span className={`bean-dot${r.submitted ? " in" : ""}`} aria-label={r.submitted ? "answered" : "still deciding"} />}
          <span className="bean-bar"><i style={{ width: `${top > 0 ? Math.max(2, Math.round((r.balanceCents / top) * 100)) : 2}%` }} /></span>
          <span className="bean-score">{formatBeans(r.balanceCents)}</span>
          <span className={`bean-delta ${r.changeCents >= 0 ? "up" : "down"}`}>
            {r.changeCents >= 0 ? "+" : "−"}{formatBeans(Math.abs(r.changeCents))}
          </span>
        </li>
      ))}
    </ol>
  );
}
