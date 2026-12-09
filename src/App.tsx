import {BankAccountDetails} from "./BankAccountDetails";
import { BankingPractice, PracticeReview } from "./BankingPractice";
import { BankingBasics, BankingBasicsReview } from "./BankingBasics";
import { FinancialCheckup, CheckupReview } from "./FinancialCheckup";
import { BeanMarket, TeacherBeanMarket } from "./BeanMarket";
import { ClosedTrades } from "./ClosedTrades";
import { BondAssignment, BondReview } from "./BondAssignment";
import { EDUCATION_PATHS } from "../shared/education-paths";
import { EducationAssignment, TeacherEducationControls, EducationBankingDetails, MonthlyBillingControls } from "./EducationAssignment";
import { WheelFace, SPIN_DURATION } from "./SpinWheel";
import { useModuleDraft } from "./use-module-draft";
import { COLLEGE_COST_LINKS, COLLEGE_COST_FIELDS, emptyCollegeCosts, collegeCostRouteDone, type CostRoute, type CollegeCostsResponse } from "../shared/college-costs.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COLLEGE_ROUTES, COLLEGE_RESEARCH_TOPICS, COLLEGE_PROGRAM_FIELDS, emptyCollegeResearch, collegeRouteDone, collegeInstitution, type CollegeResearchResponse, type RouteAnswer } from "../shared/college-research.js";
import { createPortal } from "react-dom";
import { api, money, uid, fmtWhen, ApiError } from "./api.js";

declare global { interface Window { google?: any } }

interface Me { user: { id: string; email: string | null; name: string; role: string; job_title?: string | null; job_pay_cents?: number | null; car_payment_cents?: number | null }; class: any; viewSwitch?: { active: boolean; studentName: string } | null }
interface Portfolio {
  cashCents: number; investedCents: number; portfolioCents: number; gainLossCents: number;
  unrealizedGainLossCents: number; realizedGainLossCents: number;
  closedTrades: any[]; holdings: any[]; quotesDelayed: boolean; quoteSource: string;
}

function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />;
}

/**
 * A tab pane that is mounted on first visit and then kept, hidden rather than
 * torn down.
 *
 * Every section used to be rendered as `{section === "x" && <X/>}`, so leaving
 * a tab destroyed it: all its loaded data was thrown away and coming back
 * meant a blank screen and a full refetch. Switching between two tabs refetched
 * both, every time.
 *
 * Nothing is mounted until it is first opened, so this costs nothing on the
 * initial page load. The wrapper is `display: contents`, so it does not appear
 * in the layout of the pane it holds.
 *
 * Panes that poll must stand down while hidden — see useVisiblePoll.
 */
function Keep({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [seen, setSeen] = useState(active);
  useEffect(() => { if (active) setSeen(true); }, [active]);
  if (!seen) return null;
  return <div className="keep-pane" hidden={!active}>{children}</div>;
}

function LoadingState({ label, kind = "panel" }: { label: string; kind?: "panel" | "cards" | "modules" | "table" | "detail" }) {
  return <div className={`loading-state loading-${kind}`} role="status" aria-label={label}>
    <span className="sr-only">{label}</span>
    {kind === "cards" ? <div className="loading-card-grid">{[0, 1].map((i) => <div className="card" key={i}><Skeleton className="skeleton-label" /><Skeleton className="skeleton-value" /><Skeleton className="skeleton-line short" /><Skeleton className="skeleton-block" /></div>)}</div>
      : kind === "modules" ? <div className="module-grid">{[0, 1].map((i) => <div className="module-card loading-module" key={i}><div className="module-cover" /><div className="module-card-body"><Skeleton className="skeleton-label" /><Skeleton className="skeleton-title" /><Skeleton className="skeleton-line" /><Skeleton className="skeleton-line short" /></div></div>)}</div>
      : <div className="panel loading-panel"><Skeleton className="skeleton-label" /><Skeleton className="skeleton-title" />{kind === "table" ? [0, 1, 2, 3].map((i) => <div className="loading-table-row" key={i}><Skeleton className="skeleton-line" /><Skeleton className="skeleton-line" /><Skeleton className="skeleton-line short" /></div>) : <><Skeleton className="skeleton-line" /><Skeleton className="skeleton-line short" />{kind === "detail" && <div className="loading-detail-row"><Skeleton className="skeleton-block" /><Skeleton className="skeleton-block" /></div>}</>}</div>}
  </div>;
}

export default function App() {
  const [config, setConfig] = useState<any>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState("");
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState("");

  const refresh = useCallback(async (initial = false) => {
    try {
      setMe(await api<Me>("/api/me"));
    } catch (e: any) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setMe(null);
      else if (initial) throw e;
    }
  }, []);

  const loadApp = useCallback(async () => {
    setLoading(true); setBootError("");
    try { await Promise.all([api("/api/auth/config").then(setConfig), refresh(true)]); }
    catch (e: any) { setBootError(e.message); }
    finally { setLoading(false); }
  }, [refresh]);
  useEffect(() => { void loadApp(); }, [loadApp]);

  const switchView = async (mode: "teacher" | "student") => {
    if (switchBusy || !me?.viewSwitch || me.viewSwitch.active === (mode === "student")) return;
    setSwitchBusy(true); setSwitchError("");
    try {
      await api("/api/view", { method: "POST", body: JSON.stringify({ mode }) });
      await refresh(true);
    } catch (e: any) { setSwitchError(e.message); }
    finally { setSwitchBusy(false); }
  };

  if (loading) return <div className="wrap"><div className="topbar"><div className="brand"><div className="brand-mark">$</div><div><h1>SimLife</h1><p>Classroom money · banking + investing</p></div></div></div><LoadingState label="Loading SimLife" kind="detail" /></div>;
  if (bootError) return <div className="wrap"><div className="topbar"><div className="brand"><div className="brand-mark">$</div><div><h1>SimLife</h1><p>Classroom money · banking + investing</p></div></div></div><div className="panel"><h2>Couldn’t load SimLife</h2><p className="hint">{bootError}</p><button onClick={() => void loadApp()}>Try again</button></div></div>;

  return (
    <>
      <div className="wrap">
        <div className="topbar">
          <div className="brand">
            <div className="brand-mark">$</div>
            <div>
              <h1>SimLife</h1>
              <p>Classroom money · banking + investing</p>
            </div>
          </div>
          {me && (
            <div className="topbar-actions">
              {me.viewSwitch && <div className="pills view-switch" role="group" aria-label="Choose account view">
                <button className={`pill${!me.viewSwitch.active ? " active" : ""}`} aria-pressed={!me.viewSwitch.active} disabled={switchBusy} onClick={() => void switchView("teacher")}>Teacher</button>
                <button className={`pill${me.viewSwitch.active ? " active" : ""}`} aria-pressed={me.viewSwitch.active} disabled={switchBusy} onClick={() => void switchView("student")}>Student</button>
              </div>}
              <span className="small">{me.user.name} · {me.user.role}</span>
              <button className="ghost" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); setMe(null); }}>Sign out</button>
            </div>
          )}
        </div>
        {switchError && <div className="error" role="alert">{switchError}</div>}
        {!me
          ? <Login config={config} onDone={() => void loadApp()} />
          : me.user.role === "teacher"
            ? <Teacher me={me} refresh={refresh} />
            : !me.class
              ? <JoinGate refresh={() => void loadApp()} />
              : <Student me={me} refreshSession={() => void refresh()} />}
      </div>
    </>
  );
}

// ---------------- login ----------------

function Login({ config, onDone }: { config: any; onDone: () => void }) {
  const [demoUsers, setDemoUsers] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const btnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (config?.demoEnabled) api<{ users: any[] }>("/api/demo/users").then((r) => setDemoUsers(r.users)).catch(() => {});
  }, [config]);

  useEffect(() => {
    if (!config?.googleClientId || !btnRef.current) return;
    // StrictMode remounts effects in dev; initializing Google twice logs a
    // warning and the second instance wins, so guard it.
    if (btnRef.current.dataset.gsiInit) return;
    btnRef.current.dataset.gsiInit = "1";
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => {
      window.google?.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: async (resp: any) => {
          try {
            await api("/api/auth/google", { method: "POST", body: JSON.stringify({ credential: resp.credential }) });
            onDone();
          } catch (e: any) { setErr(e.message); }
        },
      });
      window.google?.accounts.id.renderButton(btnRef.current, { theme: "outline", size: "large" });
    };
    document.body.appendChild(s);
    return () => { s.remove(); };
  }, [config, onDone]);

  return (
    <div className="panel login-box">
      <h2>Sign in</h2>
      <p className="hint">Use your school Google account{config?.domain ? <> (<span className="kbd">{config.domain}</span>)</> : null}. All money here is simulated for class.</p>
      {config?.googleClientId ? <div ref={btnRef} /> : <p className="small">Google sign-in is not configured yet — use a demo account below.</p>}
      {err && <div className="error">{err}</div>}
      {config?.demoEnabled && (
        <>
          <h2 style={{ marginTop: 20 }}>Demo accounts (local testing only)</h2>
          <p className="hint">Disabled automatically in production.</p>
          <div className="row">
            {demoUsers.map((u) => (
              <button key={u.id} className="ghost" onClick={async () => {
                await api("/api/auth/demo", { method: "POST", body: JSON.stringify({ userId: u.id }) });
                onDone();
              }}>{u.name}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function JoinGate({ refresh }: { refresh: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="panel login-box">
      <h2>Join your class</h2>
      <p className="hint">Enter the join code your teacher posted in class.</p>
      <div className="row">
        <div className="field"><label>Join code</label><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. DEMO1" /></div>
        <button onClick={async () => {
          try { await api("/api/classes/join", { method: "POST", body: JSON.stringify({ code }) }); refresh(); }
          catch (e: any) { setErr(e.message); }
        }}>Join class</button>
      </div>
      {err && <div className="error">{err}</div>}
    </div>
  );
}

// ---------------- student ----------------

function Student({ me, refreshSession }: { me: Me; refreshSession: () => void }) {
  const [pf, setPf] = useState<Portfolio | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [symbol, setSymbol] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const searchRequest = useRef(0);
  const [quote, setQuote] = useState<any>(null);
  const [quoteName, setQuoteName] = useState("");
  const [fundInfo, setFundInfo] = useState<any>(null);
  const [buyDollars, setBuyDollars] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [sellQty, setSellQty] = useState("");
  const [sellTicker, setSellTicker] = useState("");
  const [expandedTicker, setExpandedTicker] = useState("");
  const [portfolioQuery, setPortfolioQuery] = useState("");
  const [portfolioSort, setPortfolioSort] = useState("value");
  const [portfolioPage, setPortfolioPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  // One idempotency key per form submission; reused across retries.
  const buyKey = useRef(uid());
  const sellKey = useRef(uid());
  const [section, setSection] = useState<"dashboard" | "banking" | "investing" | "class" | "leaderboard" | "game">("dashboard");
  const [onboarding, setOnboarding] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      await Promise.all([
        api<Portfolio>("/api/portfolio").then(setPf),
        api<{ entries: any[] }>("/api/history").then(result => setHistory(result.entries)),
      ]);
      setErr("");
    } catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const loadOnboarding = useCallback(() => api<any>("/api/onboarding").then(setOnboarding).catch(() => {}), []);
  useEffect(() => { loadOnboarding(); }, [loadOnboarding]);
  useEffect(() => {
    const timer = window.setInterval(refreshSession, 15_000);
    return () => window.clearInterval(timer);
  }, [refreshSession]);

  const lookup = async (sym: string, name = "", info: any = null) => {
    setErr(""); setNotice(""); setReviewing(false);
    ++searchRequest.current;
    setSearching(false);
    setSearchResults([]);
    setLookingUp(true);
    try {
      const [r, found] = await Promise.all([
        api<{ quote: any }>(`/api/quotes?symbol=${encodeURIComponent(sym)}`),
        info ? Promise.resolve(info) : api<{ results: any[] }>(`/api/search?q=${encodeURIComponent(sym)}`).then((result) => result.results.find((item) => item.ticker === sym.toUpperCase()) || null),
      ]);
      setQuote(r.quote); setQuoteName(name || found?.name || ""); setFundInfo(found?.kind === "ETF" ? found : null); setSearchResults([]);
    } catch (e: any) { setErr(e.message); setQuote(null); setQuoteName(""); setFundInfo(null); }
    finally { setLookingUp(false); }
  };

  const doSearch = async (v: string) => {
    const request = ++searchRequest.current;
    setSymbol(v);
    setSearchResults([]); setQuote(null); setQuoteName(""); setFundInfo(null);
    if (v.trim().length < 1) { setSearching(false); return; }
    setSearching(true);
    try {
      const results = (await api<{ results: any[] }>(`/api/search?q=${encodeURIComponent(v)}`)).results;
      if (request === searchRequest.current) setSearchResults(results);
    } catch { /* search can be retried by typing */ }
    finally { if (request === searchRequest.current) setSearching(false); }
  };

  const submitBuy = async () => {
    if (!quote || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const body: any = { ticker: quote.ticker, idempotencyKey: buyKey.current, dollarsCents: Math.round(Number(buyDollars) * 100) };
      const r = await api<any>("/api/trades/buy", { method: "POST", body: JSON.stringify(body) });
      setPf(r.portfolio); setHistory((await api<{ entries: any[] }>("/api/history")).entries);
      setNotice(r.deduped ? "Already processed — duplicate ignored." : `Bought simulated shares for ${money(r.costCents)}.`);
      buyKey.current = uid(); setBuyDollars(""); setReviewing(false);
    } catch (e: any) {
      setErr(e.message);
      if (e instanceof ApiError && e.code === "TRADING_FROZEN") refreshSession();
    } finally { setBusy(false); }
  };

  const submitSell = async (h: any, all: boolean) => {
    if (busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const body: any = { ticker: h.ticker, idempotencyKey: sellKey.current };
      if (all) body.sellAll = true; else body.qtyMicro = Math.round(Number(sellQty) * 1_000_000);
      const r = await api<any>("/api/trades/sell", { method: "POST", body: JSON.stringify(body) });
      setPf(r.portfolio); setHistory((await api<{ entries: any[] }>("/api/history")).entries);
      setNotice(r.deduped ? "Already processed — duplicate ignored." : `Sold simulated shares for ${money(r.proceedsCents)}.`);
      sellKey.current = uid(); setSellQty(""); setSellTicker("");
    } catch (e: any) {
      setErr(e.message);
      if (e instanceof ApiError && e.code === "TRADING_FROZEN") refreshSession();
    } finally { setBusy(false); }
  };

  const frozen = me.class?.trading_frozen === 1;
  const gl = pf?.gainLossCents ?? 0;
  const holdingsMarketValue = pf?.holdings.reduce((sum, item) => sum + item.marketCents, 0) ?? 0;
  const portfolioPageSize = 15;
  const filteredHoldings = (pf?.holdings ?? [])
    .filter((holding) => holding.ticker.toLowerCase().includes(portfolioQuery.trim().toLowerCase()))
    .sort((a, b) => {
      if (portfolioSort === "ticker") return a.ticker.localeCompare(b.ticker);
      if (portfolioSort === "return") return (b.costBasisCents ? b.gainLossCents / b.costBasisCents : 0) - (a.costBasisCents ? a.gainLossCents / a.costBasisCents : 0);
      if (portfolioSort === "return-low") return (a.costBasisCents ? a.gainLossCents / a.costBasisCents : 0) - (b.costBasisCents ? b.gainLossCents / b.costBasisCents : 0);
      return b.marketCents - a.marketCents;
    });
  const portfolioPageCount = Math.max(1, Math.ceil(filteredHoldings.length / portfolioPageSize));
  const currentPortfolioPage = Math.min(portfolioPage, portfolioPageCount);
  const visibleHoldings = filteredHoldings.slice((currentPortfolioPage - 1) * portfolioPageSize, currentPortfolioPage * portfolioPageSize);

  return (
    <div className="student-shell">
      <nav className="student-nav" aria-label="SimLife sections">
        <button aria-current={section === "dashboard" ? "page" : undefined} className={section === "dashboard" ? "active" : ""} onClick={() => setSection("dashboard")}><span>⌂</span>Dashboard</button>
        <button aria-current={section === "banking" ? "page" : undefined} className={section === "banking" ? "active" : ""} onClick={() => setSection("banking")}><span>▣</span>Banking</button>
        <button aria-current={section === "investing" ? "page" : undefined} className={section === "investing" ? "active" : ""} onClick={() => setSection("investing")}><span>↗</span>Investing</button>
        <div className="student-nav-foot">
          <button aria-current={section === "class" ? "page" : undefined} className={section === "class" ? "active" : ""} onClick={() => setSection("class")}><span>◆</span>Class</button>
          <button aria-current={section === "leaderboard" ? "page" : undefined} className={section === "leaderboard" ? "active" : ""} onClick={() => setSection("leaderboard")}><span>▤</span>Leaderboard</button>
          <button aria-current={section === "game" ? "page" : undefined} className={section === "game" ? "active" : ""} onClick={() => setSection("game")}><span>◉</span>Game</button>
        </div>
      </nav>
      <main className="student-content">
      {onboarding && ["match", "matched", "pending", "ambiguous"].includes(onboarding.state) && <OnboardingCard state={onboarding} onDone={async () => { await loadOnboarding(); await refreshSession(); await load(); }} />}
      <Keep active={section === "dashboard"}><StudentBanking me={me} onChanged={load} onOpenInvesting={() => setSection("investing")} /></Keep>
      <Keep active={section === "banking"}><StudentDashboard me={me} portfolio={pf} onOpen={setSection} onChanged={load} /></Keep>
      <Keep active={section === "class"}><ClassSection onOpenInvesting={() => setSection("investing")} onCareerChanged={refreshSession} /></Keep>
      <Keep active={section === "game"}><BeanMarket visible={section === "game"} /></Keep>
      <Keep active={section === "leaderboard"}><LeaderboardSection /></Keep>
      <Keep active={section === "investing"}><div className="investing-section">
      <div className="page-intro">
        <div>
          <div className="eyebrow">{me.class?.name || "Personal Finance"}</div>
          <h2>Your investing account</h2>
          <p>Use your available simulated cash to practice building and tracking a portfolio.</p>
          {me.user.job_title && <p className="small">💼 {me.user.job_title}{me.user.job_pay_cents != null ? <> · {money(me.user.job_pay_cents)} per paycheck</> : ""}</p>}
        </div>
        <div className={`market-status ${frozen ? "closed" : "open"}`}>
          <span className="status-dot" /> Trading {frozen ? "closed" : "open"}
        </div>
      </div>
      {frozen && <div className="frozen">Trading is paused by your teacher. You can review your portfolio but cannot buy or sell right now.</div>}
      <div className="cards">
        <div className="card"><div className="label">Cash available</div><div className="value">{pf ? money(pf.cashCents) : err ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">Available to invest</div></div>
        <div className="card"><div className="label">Amount invested (simulated)</div><div className="value">{pf ? money(pf.investedCents) : err ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">Cost of current holdings</div></div>
        <div className="card"><div className="label">Portfolio value (simulated)</div><div className="value">{pf ? money(pf.portfolioCents) : err ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">Cash + market value</div></div>
        <div className="card"><div className="label">Total return</div><div className={`value ${gl >= 0 ? "up" : "down"}`}>{pf ? money(gl) : err ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">Realized + unrealized · delayed quotes{pf ? ` · ${pf.quoteSource}` : ""}</div></div>
      </div>
      {err && <div className="error" role="alert">{err} {!pf && <button className="ghost" onClick={() => void load()}>Try again</button>}</div>}
      {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}

      <div className="panel buy-stock-panel">
        <div className="panel-heading"><div><div className="eyebrow">Investing</div><h2>Buy a stock or ETF</h2><p className="hint">Search by company, fund name, or ticker. Dollars only — we calculate the shares for you. Fractional shares allowed. Prices are delayed and for class only.</p></div>{pf && <span className="portfolio-count">{money(pf.cashCents)} available</span>}</div>
        <div className="field buy-search"><label htmlFor="buy-search">Search stocks and ETFs</label><input id="buy-search" type="search" value={symbol} onChange={(e) => doSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && symbol.trim()) lookup(symbol.trim()); }} placeholder="Try AAPL, VTI, VXUS, or BND…" autoComplete="off" /></div>
        {searchResults.length > 0 && (
          <div className="buy-results" role="listbox" aria-label="Matching stocks and ETFs">
            {searchResults.map((s) => (
              <button key={s.ticker} role="option" aria-selected={false} className="buy-result" onClick={() => { setSymbol(s.ticker); lookup(s.ticker, s.name, s); }}><strong>{s.ticker}</strong><span>{s.name} · {s.kind === "ETF" ? "ETF" : "Stock"}</span></button>
            ))}
          </div>
        )}
        {searching && <div className="buy-results" role="status" aria-label="Searching investments"><div className="buy-result"><Skeleton className="skeleton-line short" /><Skeleton className="skeleton-line" /></div><div className="buy-result"><Skeleton className="skeleton-line short" /><Skeleton className="skeleton-line" /></div></div>}
        {lookingUp && <LoadingState label="Looking up current price" kind="panel" />}
        {!quote && !lookingUp && searchResults.length === 0 && (
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => symbol.trim() && lookup(symbol.trim())} disabled={!symbol.trim() || searching}>Look up price</button>
          </div>
        )}
        {quote && (() => {
          const price = Number(quote.priceCents) / 100;
          const dollars = Number(buyDollars);
          const estShares = price > 0 && dollars > 0 ? dollars / price : 0;
          const cash = pf?.cashCents ?? 0;
          const overCash = dollars > 0 && Math.round(dollars * 100) > cash;
          const prev = quote.prevCloseCents != null ? Number(quote.prevCloseCents) : null;
          const chg = prev != null ? Number(quote.priceCents) - prev : null;
          const chgPct = prev ? (chg! / prev) * 100 : null;
          return (
            <div className="buy-quote">
              <div className="buy-quote-head"><div><strong className="ticker">{quote.ticker}</strong>{quoteName && <span className="small"> — {quoteName}</span>}<div className="buy-price">{money(quote.priceCents)}{chg != null && <span className={chg >= 0 ? "up" : "down"}> {chg >= 0 ? "+" : ""}{money(chg)} ({chgPct! >= 0 ? "+" : ""}{chgPct!.toFixed(2)}%) today</span>}</div></div><button className="ghost" onClick={() => { setQuote(null); setQuoteName(""); setFundInfo(null); setBuyDollars(""); setReviewing(false); }}>New search</button></div>
              {fundInfo && <p className="small"><strong>ETF · {fundInfo.breadth === "BROAD" ? "Broad" : fundInfo.breadth?.toLowerCase().replace("_", " ")}</strong> · {fundInfo.what} Check the fund issuer’s current holdings and expense ratio before buying.</p>}
              <p className="small">Delayed · {quote.source} · {new Date(quote.asOf).toLocaleString()}{quote.openCents != null || quote.highCents != null || quote.lowCents != null || prev != null ? <> · {prev != null ? <>Prev close {money(prev)}</> : null}{quote.openCents != null ? <> · Open {money(quote.openCents)}</> : null}{quote.highCents != null ? <> · High {money(quote.highCents)}</> : null}{quote.lowCents != null ? <> · Low {money(quote.lowCents)}</> : null}</> : null}</p>
              <div className="row">
                <div className="field grow"><label htmlFor="buy-dollars">Dollars to invest</label><input id="buy-dollars" value={buyDollars} onChange={(e) => { setBuyDollars(e.target.value); setReviewing(false); }} placeholder="25.00" inputMode="decimal" autoFocus /></div>
                <div className="buy-estimate"><span>≈ {estShares > 0 ? estShares.toFixed(4) : "—"} shares</span><small>{money(pf?.cashCents ?? 0)} buying power</small></div>
              </div>
              {overCash && <p className="small" style={{ color: "#a33" }}>That is more than your {money(cash)} available.</p>}
              {!reviewing
                ? <div className="row" style={{ marginTop: 8 }}><button onClick={() => setReviewing(true)} disabled={busy || frozen || !(dollars > 0) || overCash}>Review order</button></div>
                : <div className="confirm"><p><strong>Confirm:</strong> invest <strong>{money(Math.round(dollars * 100))}</strong> in <strong>{quote.ticker}</strong> (≈ {estShares.toFixed(4)} shares at {money(quote.priceCents)})?</p><div className="row"><button disabled={busy || frozen} onClick={submitBuy}>{busy ? "Buying…" : "Yes, buy (simulated)"}</button><button className="ghost" onClick={() => setReviewing(false)}>Back</button></div></div>}
            </div>
          );
        })()}
      </div>

      <div className="panel portfolio-panel">
          <div className="panel-heading">
            <div><h2>Portfolio</h2><p className="hint">A clear picture of what you own and how each investment is performing.</p></div>
            {pf && pf.holdings.length > 0 && <span className="portfolio-count">{pf.holdings.length} investment{pf.holdings.length === 1 ? "" : "s"}</span>}
          </div>
          {!pf && !err && <LoadingState label="Loading your portfolio" kind="table" />}
          {pf && !pf.holdings.length && <div className="portfolio-empty"><span>01</span><strong>Your portfolio is ready to begin.</strong><p>Look up a ticker and make your first simulated investment.</p></div>}
          {pf && pf.holdings.length > 0 && (
            <>
              <div className="portfolio-tools">
                <div className="field grow"><label htmlFor="portfolio-search">Find an investment</label><input id="portfolio-search" type="search" value={portfolioQuery} onChange={(e) => { setPortfolioQuery(e.target.value); setPortfolioPage(1); }} placeholder="Search ticker" /></div>
                <div className="field"><label htmlFor="portfolio-sort">Sort by</label><select id="portfolio-sort" value={portfolioSort} onChange={(e) => { setPortfolioSort(e.target.value); setPortfolioPage(1); }}><option value="value">Largest position</option><option value="ticker">Ticker A–Z</option><option value="return">Best return</option><option value="return-low">Lowest return</option></select></div>
              </div>
              <div className="portfolio-column-heads" aria-hidden="true"><span>Investment</span><span>Value</span><span>Allocation</span><span>Return</span><span /></div>
              <div className="portfolio-list">
              {visibleHoldings.map((h) => {
                const allocation = holdingsMarketValue > 0 ? (h.marketCents / holdingsMarketValue) * 100 : 0;
                const returnPct = h.costBasisCents > 0 ? (h.gainLossCents / h.costBasisCents) * 100 : 0;
                const selling = sellTicker === h.ticker;
                const expanded = expandedTicker === h.ticker;
                return <article className={`portfolio-item ${expanded ? "expanded" : ""}`} key={h.ticker}>
                  <button className="portfolio-row-summary" aria-expanded={expanded} onClick={() => { setExpandedTicker(expanded ? "" : h.ticker); setSellTicker(""); setSellQty(""); }}>
                    <span className="portfolio-identity"><strong className="ticker">{h.ticker}</strong><small>{h.shares.toFixed(4)} shares</small></span>
                    <span className="portfolio-cell"><small>Value</small><strong>{money(h.marketCents)}</strong></span>
                    <span className="portfolio-cell"><small>Allocation</small><strong>{allocation.toFixed(1)}%</strong></span>
                    <span className={`portfolio-cell ${h.gainLossCents >= 0 ? "up" : "down"}`}><small>Return</small><strong>{returnPct >= 0 ? "+" : ""}{returnPct.toFixed(1)}%</strong></span>
                    <span className="portfolio-chevron" aria-hidden="true">{expanded ? "−" : "+"}</span>
                  </button>
                  {expanded && <div className="portfolio-detail">
                    <div className="allocation-track" aria-label={`${h.ticker} is ${allocation.toFixed(1)} percent of investments`}><span style={{ width: `${Math.max(2, allocation)}%` }} /></div>
                    <div className="portfolio-metrics">
                      <div><span>Shares owned</span><strong>{h.shares.toFixed(4)}</strong></div>
                      <div><span>Average cost</span><strong>{money(h.avgCostCents)}</strong></div>
                      <div><span>Current price</span><strong>{h.priceCents == null ? "—" : money(h.priceCents)}</strong></div>
                      <div><span>Gain / loss</span><strong className={h.gainLossCents >= 0 ? "up" : "down"}>{money(h.gainLossCents)} <small>({returnPct >= 0 ? "+" : ""}{returnPct.toFixed(1)}%)</small></strong></div>
                    </div>
                    <div className="portfolio-actions">
                      <button className="ghost" disabled={busy || frozen} onClick={() => { setSellTicker(selling ? "" : h.ticker); setSellQty(""); }}>{selling ? "Cancel" : "Sell shares"}</button>
                      <button className="text-danger" disabled={busy || frozen} onClick={() => submitSell(h, true)}>Sell all</button>
                    </div>
                    {selling && <div className="inline-sell">
                      <div className="field"><label htmlFor={`sell-${h.ticker}`}>How many shares?</label><input id={`sell-${h.ticker}`} value={sellQty} onChange={(e) => setSellQty(e.target.value)} placeholder={`Up to ${h.shares.toFixed(4)}`} inputMode="decimal" autoFocus /></div>
                      <button disabled={busy || frozen || !(Number(sellQty) > 0) || Number(sellQty) > h.shares} onClick={() => submitSell(h, false)}>Sell shares</button>
                    </div>}
                  </div>}
                </article>;
              })}
              </div>
              {visibleHoldings.length === 0 && <div className="portfolio-no-results">No investments match “{portfolioQuery}.”</div>}
              <div className="portfolio-footer">
                <span>{filteredHoldings.length === 0 ? "0 investments" : `Showing ${(currentPortfolioPage - 1) * portfolioPageSize + 1}–${Math.min(currentPortfolioPage * portfolioPageSize, filteredHoldings.length)} of ${filteredHoldings.length}`}</span>
                {portfolioPageCount > 1 && <div className="pagination"><button className="ghost" disabled={currentPortfolioPage === 1} onClick={() => { setPortfolioPage(currentPortfolioPage - 1); setExpandedTicker(""); }}>Previous</button><span>Page {currentPortfolioPage} of {portfolioPageCount}</span><button className="ghost" disabled={currentPortfolioPage === portfolioPageCount} onClick={() => { setPortfolioPage(currentPortfolioPage + 1); setExpandedTicker(""); }}>Next</button></div>}
              </div>
            </>
          )}
      </div>

      <ClosedTrades portfolio={pf} />

      <div className="panel">
        <h2>Transaction history (simulated)</h2>
        <p className="hint">Every purchase, sale, and teacher cash adjustment on your account.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>What</th><th>Detail</th><th>Cash effect</th></tr></thead>
          <tbody>
            {history.map((e) => (
              <tr key={e.id}>
                <td className="small">{new Date(e.created_at).toLocaleString()}</td>
                <td>{describeEntry(e)}</td>
                <td className="small">{entryDetail(e)}</td>
                <td className={e.amount_cents >= 0 ? "up" : "down"}>{money(e.amount_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      </div></Keep>
      </main>
    </div>
  );
}

function OnboardingCard({ state, onDone }: { state: any; onDone: () => void }) {
  const profile = state.profile || state.candidates?.[0];
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dollars = (c: number | null | undefined) => c == null ? "" : String(Number(c) / 100);
  const [form, setForm] = useState<any>(() => profile ? {
    jobTitle: profile.job_title || "", jobPay: dollars(profile.job_pay_cents), checking: dollars(profile.checking_cents),
    savings: dollars(profile.savings_cents), brokerage: dollars(profile.brokerage_cents), carPayment: dollars(profile.car_payment_cents),
  } : {});
  if (state.state === "ambiguous") return <div className="notice onboarding-card"><strong>We found more than one roster match.</strong><br />Your teacher needs to connect the correct profile before opening balances are added.</div>;
  if (state.state === "pending") return <div className="notice onboarding-card"><strong>Your profile corrections are waiting for teacher review.</strong><br />You can use SimLife now; approved opening balances will appear in your activity history.</div>;
  if (state.state === "matched") return <div className="notice onboarding-card"><strong>Your SimLife profile is matched.</strong><br />No money moved when you confirmed it. Your teacher will post the approved migration data separately.</div>;
  if (!profile) return null;
  const submit = async (proposed?: any) => {
    setBusy(true); setErr("");
    try {
      await api("/api/onboarding/claim", { method: "POST", body: JSON.stringify({ profileId: profile.id, proposed }) });
      onDone();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const toCents = (v: string) => v.trim() === "" ? null : Math.round(Number(v) * 100);
  return <section className="panel onboarding-card">
    <div className="panel-heading"><div><div className="eyebrow">First-time setup</div><h2>Is this your SimLife profile?</h2><p className="hint">Confirming only matches your identity. Your teacher posts approved money separately.</p></div><span className="sim-chip">Preloaded</span></div>
    <div className="onboarding-summary">
      <div><span>Name</span><strong>{profile.full_name}</strong></div><div><span>Job</span><strong>{profile.job_title || "Not set"}</strong></div>
      <div><span>Paycheck</span><strong>{profile.job_pay_cents == null ? "Not set" : money(profile.job_pay_cents)}</strong></div>
      <div><span>Checking</span><strong>{profile.checking_cents == null ? "Not set" : money(profile.checking_cents)}</strong></div>
      <div><span>Savings</span><strong>{profile.savings_cents == null ? "Not set" : money(profile.savings_cents)}</strong></div>
      <div><span>Brokerage</span><strong>{profile.brokerage_cents == null ? "Not set" : money(profile.brokerage_cents)}</strong></div>
      <div><span>Car payment</span><strong>{profile.car_payment_cents == null ? "Not set" : `${money(profile.car_payment_cents)} / month`}</strong></div>
    </div>
    {err && <div className="error">{err}</div>}
    {!editing ? <div className="row"><button disabled={busy} onClick={() => submit()}>Yes, this is me</button><button className="ghost" onClick={() => setEditing(true)}>Request a correction</button></div> : <>
      <div className="onboarding-edit">
        <div className="field"><label>Job</label><input value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></div>
        {[['jobPay','Pay per paycheck'],['checking','Checking'],['savings','Savings'],['brokerage','Brokerage cash'],['carPayment','Monthly car payment']].map(([key,label]) => <div className="field" key={key}><label>{label} ($)</label><input inputMode="decimal" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></div>)}
      </div>
      <div className="row"><button disabled={busy} onClick={() => submit({ fullName: profile.full_name, jobTitle: form.jobTitle, jobPayCents: toCents(form.jobPay), checkingCents: toCents(form.checking), savingsCents: toCents(form.savings), brokerageCents: toCents(form.brokerage), carPaymentCents: toCents(form.carPayment) })}>Send changes to teacher</button><button className="ghost" onClick={() => setEditing(false)}>Cancel</button></div>
    </>}
  </section>;
}

function StudentDashboard({ me, portfolio, onOpen, onChanged }: { me: Me; portfolio: Portfolio | null; onOpen: (section: "dashboard" | "banking" | "investing") => void; onChanged: () => void }) {
  const [bank, setBank] = useState<any>(null);
  const [bankError, setBankError] = useState("");
  const loadBank = useCallback(() => api<any>("/api/bank").then((result) => { setBank(result); setBankError(""); }).catch((e: any) => setBankError(e.message)), []);
  useEffect(() => { loadBank(); }, [loadBank, me.user.job_title, me.user.job_pay_cents, me.user.car_payment_cents]);
  useEffect(() => { window.addEventListener("focus", loadBank); return () => window.removeEventListener("focus", loadBank); }, [loadBank]);
  const unpaid = (bank?.bills || []).filter((b: any) => b.status !== "paid");
  const bankTotal = Number(bank?.checkingCents || 0) + Number(bank?.savingsCents || 0);
  const total = bankTotal + Number(portfolio?.portfolioCents || 0);
  const checkingActivity = (bank?.recent || []).filter((e: any) => Number(e.checking_leg) !== 0);
  return <div className="dashboard-experience">
    <div className="page-intro"><div><div className="eyebrow">{me.class?.name}</div><h2>Your money at a glance</h2><p>See what is available, what is due, and what you can put to work.</p></div><div className="teacher-summary"><strong>{money(total)}</strong><span>total simulated funds</span></div></div>
    <div className="cards dashboard-cards">
      <button className="card dashboard-card" onClick={() => onOpen("dashboard")}><div className="label">Checking</div><div className="value">{bank ? money(bank.checkingCents) : bankError ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">{bank ? `${unpaid.length} unpaid bill${unpaid.length === 1 ? "" : "s"} →` : "Bills and spending"}</div></button>
      <button className="card dashboard-card" onClick={() => onOpen("dashboard")}><div className="label">Savings</div><div className="value">{bank ? money(bank.savingsCents) : bankError ? "—" : <Skeleton className="skeleton-value" />}</div><div className="sub">Move and grow money →</div></button>
      <button className="card dashboard-card" onClick={() => onOpen("investing")}><div className="label">Investments</div><div className="value">{portfolio ? money(portfolio.portfolioCents) : <Skeleton className="skeleton-value" />}</div><div className="sub">Review your portfolio →</div></button>
      <div className="card"><div className="label">Job and pay</div><div className="value dashboard-job">{me.user.job_title || "Not assigned"}</div><div className="sub">{me.user.job_pay_cents == null ? "Pay not set" : `${money(me.user.job_pay_cents)} per paycheck`}</div></div>
    </div>
    <BankAccountDetails />
    {bankError && <div className="error" role="alert">{bankError} <button className="ghost" onClick={() => void loadBank()}>Try again</button></div>}
    {bank ? <div className="bank-dashboard-grid">
      <MoveMoneyPanel bank={bank} reloadBank={loadBank} onChanged={onChanged} />
      <SavingsProjection interest={bank.savingsInterest} savingsCents={bank.savingsCents} />
    </div> : !bankError && <LoadingState label="Loading banking tools" kind="cards" />}
    {bank && <EducationBankingDetails decision={bank.education} schedule={bank.monthlyBilling} />}
    <div className="bank-panel activity-panel">
      <div className="bank-panel-title"><div className="transfer-icon">🧾</div><div><span className="bank-kicker">Checking account</span><h2>Transaction overview</h2></div><span className="mail-count">{checkingActivity.length} entr{checkingActivity.length === 1 ? "y" : "ies"}</span></div>
      <p className="bank-hint">Every checking deposit, bill payment, and transfer — the same record your teacher sees.</p>
      {bank && !checkingActivity.length && <p className="small">No checking activity yet.</p>}
      {!bank && !bankError && <LoadingState label="Loading checking activity" kind="table" />}
      {checkingActivity.length > 0 && <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>What</th><th>Detail</th><th>Checking effect</th></tr></thead>
        <tbody>
          {checkingActivity.map((e: any) => (
            <tr key={e.id}>
              <td className="small">{new Date(e.created_at).toLocaleString()}</td>
              <td>{describeBankEntry(e)}</td>
              <td className="small">{e.memo || new Date(e.created_at).toLocaleDateString()}</td>
              <td className={Number(e.checking_leg) >= 0 ? "up" : "down"}>{money(Number(e.checking_leg))}</td>
            </tr>
          ))}
        </tbody>
      </table></div>}
    </div>
  </div>;
}

function CompactLifeEvents({ events }: { events: any[] }) {
  if (!events.length) return null;
  const latest = events[0];
  return <details className="life-events-compact">
    <summary><span>Life events</span><strong>{latest.title}</strong><span className="details-toggle" aria-hidden="true">Details</span></summary>
    <div className="life-events-history">{events.slice(0, 5).map((event, index) => <article key={event.id || index}>
      <strong>{event.title}</strong><p>{event.description}</p>
      {event.newJobTitle && <p>New job: {event.newJobTitle} · {money(event.newPayCents)} per paycheck</p>}
      {event.createdAt && <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleDateString()}</time>}
    </article>)}</div>
  </details>;
}

function describeBankEntry(e: any): string {
  if (e.kind === "income") return "Paycheck / deposit";
  if (e.kind === "wage_garnishment") return "Wage garnishment repayment";
  if (e.kind === "opening_balance") return "Confirmed opening balance";
  if (e.kind === "transfer") return "Transfer";
  if (e.kind === "transfer_to_brokerage") return "Moved to brokerage";
  if (e.kind === "transfer_from_brokerage") return "Moved from brokerage";
  if (e.kind === "bill_payment") return "Bill paid";
  if (e.kind === "savings_interest") return "Savings interest";
  if (e.kind === "bank_adjustment") return "Balance adjusted by teacher";
  return e.kind;
}

function bankEntryAmount(e: any): number {
  if (e.kind === "transfer") return Math.max(Math.abs(e.checking_leg), Math.abs(e.savings_leg));
  return e.checking_leg + e.savings_leg;
}

function billBadge(status: string): string {
  return status === "paid" ? "badge-paid" : status === "late" ? "badge-late" : "badge-due";
}

function MoveMoneyPanel({ bank, reloadBank, onChanged }: { bank: any; reloadBank: () => void | Promise<void>; onChanged: () => void }) {
  const [from, setFrom] = useState("checking");
  const [to, setTo] = useState("savings");
  const [dollars, setDollars] = useState("");
  const [confirmX, setConfirmX] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const xKey = useRef(uid());

  const submitTransfer = async () => {
    if (busy || !dollars) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const r = await api<any>("/api/bank/transfer", {
        method: "POST",
        body: JSON.stringify({ from, to, dollars: Number(dollars), idempotencyKey: xKey.current }),
      });
      setNotice(r.deduped
        ? "Already processed — duplicate ignored."
        : to === "brokerage"
          ? `Moved ${money(Math.round(Number(dollars) * 100))} into your brokerage account. It is ready to invest.`
          : from === "brokerage"
            ? `Moved ${money(Math.round(Number(dollars) * 100))} from brokerage back to checking.`
            : `Moved ${money(Math.round(Number(dollars) * 100))} from ${from} to ${to}.`);
      xKey.current = uid(); setDollars(""); setConfirmX(false);
      await reloadBank(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return <section className="bank-panel transfer-panel">
    <div className="bank-panel-title"><div className="transfer-icon">↔</div><div><span className="bank-kicker">Quick action</span><h2>Move money</h2></div></div>
    <p className="bank-hint">Move money between checking and savings, send it to brokerage when it is truly available to invest, or move spare brokerage cash back to checking.</p>
    {err && <div className="error" role="alert">{err}</div>}
    {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}
    <div className="row">
      <div className="field"><label>From</label>
        <select value={from} onChange={(e) => { const v = e.target.value; setFrom(v); setTo(v === "brokerage" ? "checking" : v === "savings" ? "checking" : "savings"); setConfirmX(false); }}>
          <option value="checking">Checking</option>
          <option value="savings">Savings</option>
          <option value="brokerage">Brokerage (cash only)</option>
        </select>
      </div>
      <div className="field"><label>To</label>
        <select value={to} onChange={(e) => { setTo(e.target.value); setConfirmX(false); }}>
          {from === "checking" && <option value="savings">Savings</option>}
          {from === "savings" && <option value="checking">Checking</option>}
          {from === "checking" && <option value="brokerage">Brokerage (invest)</option>}
          {from === "brokerage" && <option value="checking">Checking</option>}
        </select>
      </div>
      <div className="field"><label>Dollars</label><input value={dollars} onChange={(e) => { setDollars(e.target.value); setConfirmX(false); }} placeholder="50.00" inputMode="decimal" /></div>
    </div>
    {!confirmX
      ? <div className="row" style={{ marginTop: 8 }}><button disabled={!(Number(dollars) > 0) || busy} onClick={() => setConfirmX(true)}>Review transfer</button></div>
      : <div className="confirm"><p><strong>Confirm:</strong> move <strong>{money(Math.round(Number(dollars) * 100))}</strong> from {from} to {to === "brokerage" ? "brokerage (for investing)" : to}?</p><div className="row"><button disabled={busy} onClick={submitTransfer}>Yes, move it</button><button className="ghost" onClick={() => setConfirmX(false)}>Cancel</button></div></div>}
    {bank && <p className="small" style={{ marginTop: 10 }}>Checking {money(bank.checkingCents)} · Savings {money(bank.savingsCents)}</p>}
  </section>;
}

const SAVINGS_HORIZONS = [1, 3, 5, 10, 20, 50];

function SavingsProjection({ interest, savingsCents }: { interest: any; savingsCents?: number | null }) {
  const apy = Number(interest?.apy || 0);
  const serverPoints: any[] = interest?.projection || [];
  const fallback = serverPoints.length > 0 ? Math.max(0, Number(serverPoints[0].balanceCents) - Number(serverPoints[0].interestCents)) : 0;
  const principal = savingsCents ?? fallback ?? 0;
  const [years, setYears] = useState(10);
  const segments = years <= 10 ? years : 25;
  const points = useMemo(() => {
    const pts: { years: number; balanceCents: number }[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = (i / segments) * years;
      pts.push({ years: t, balanceCents: Math.round(principal * Math.pow(1 + apy, t)) });
    }
    return pts;
  }, [principal, apy, years, segments]);
  const end = points.length ? points[points.length - 1].balanceCents : principal;
  const earned = Math.max(0, end - principal);
  const max = Math.max(1, end, principal);
  const x = (t: number) => 8 + (years > 0 ? (t / years) * 284 : 0);
  const y = (b: number) => 112 - (b / max) * 94;
  const svgPoints = points.map((p) => `${x(p.years)},${y(p.balanceCents)}`).join(" ");
  const fmtYears = (t: number) => Number.isInteger(t) ? `${t}` : t.toFixed(1);
  return <div className="savings-growth savings-compact">
    <div className="growth-heading">
      <div><span className="bank-kicker">Bank savings</span><h2>Your money earns money</h2></div>
      <div className="apy-bubble"><strong>{(apy * 100).toFixed(2)}%</strong><span>APY</span></div>
    </div>
    <p>Projection assumes your current {money(principal)} stays deposited with no additional contributions or withdrawals.</p>
    <svg className="growth-chart" viewBox="0 0 300 120" role="img" aria-label={`Projected savings balance over ${years} years`}>
      <defs><linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#47c978" stopOpacity=".34" /><stop offset="100%" stopColor="#47c978" stopOpacity=".03" /></linearGradient></defs>
      <path d={`M ${svgPoints.replaceAll(" ", " L ")} L 292 116 L 8 116 Z`} fill="url(#growthFill)" />
      <polyline points={svgPoints} fill="none" stroke="#269c58" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(0)} cy={y(principal)} r="4" fill="#fff" stroke="#269c58" strokeWidth="3" />
      <circle cx={x(years)} cy={y(end)} r="4" fill="#fff" stroke="#269c58" strokeWidth="3" />
    </svg>
    <div className="growth-milestones growth-milestones-compact">
      <div><span>Now</span><strong>{money(principal)}</strong><small>current savings</small></div>
      <div><span>{years} year{years === 1 ? "" : "s"}</span><strong>{money(end)}</strong><small>+{money(earned)} interest</small></div>
      <div><span>Rate</span><strong>{(apy * 100).toFixed(2)}%</strong><small>variable classroom rate</small></div>
    </div>
    <div className="horizon-pills" role="group" aria-label="Projection timeframe">
      {SAVINGS_HORIZONS.map((h) => (
        <button key={h} className={h === years ? "horizon-pill active" : "horizon-pill"} aria-pressed={h === years} onClick={() => setYears(h)}>{h}Y</button>
      ))}
    </div>
    <div className="growth-foot"><span>{interest?.label}</span><span>Rate as of {interest?.asOf ? new Date(`${interest.asOf}T12:00:00`).toLocaleDateString() : "—"}</span><span>Zoom out to 50 years to watch compounding.</span></div>
  </div>;
}

function StudentBanking({ me, onChanged, onOpenInvesting }: { me: Me; onChanged: () => void; onOpenInvesting: () => void }) {
  const [bank, setBank] = useState<any>(null);
  const [lifeEvents, setLifeEvents] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [selectedBill, setSelectedBill] = useState<any>(null);
  const [payDollars, setPayDollars] = useState("");
  const [showPayment, setShowPayment] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const payKey = useRef(uid());
  const disputeKey = useRef(uid());

  const load = useCallback(async () => {
    try { setBank(await api("/api/bank")); setErr(""); }
    catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => {
    const refresh = () => { void load(); void api<any>("/api/life-events", { cache: "no-store" }).then((r) => setLifeEvents(r.events)).catch(() => {}); };
    refresh(); window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  const bills: any[] = bank?.bills || [];
  const unpaid = bills.filter((b) => !b.paid_at);
  const paid = bills.filter((b) => b.paid_at);
  const unpaidTotal = unpaid.reduce((s: number, b: any) => s + b.remaining_cents, 0);

  const openBill = (bill: any, payment = false) => {
    setSelectedBill(bill); setShowPayment(payment); setShowDispute(false); setDisputeReason("");
    setPayDollars((bill.remaining_cents / 100).toFixed(2)); setErr("");
  };

  const pay = async (bill: any) => {
    if (busy) return;
    setBusy(true); setPayingId(bill.id); setErr(""); setNotice("");
    try {
      const r = await api<any>(`/api/bank/bills/${bill.id}/pay`, {
        method: "POST", body: JSON.stringify({ dollars: Number(payDollars), idempotencyKey: payKey.current }),
      });
      setNotice(r.deduped ? "Already processed — duplicate ignored." : r.remainingCents === 0 ? `Paid “${bill.title}” in full.` : `Payment sent. ${money(r.remainingCents)} remains on “${bill.title}.”`);
      payKey.current = uid(); setSelectedBill(null); setShowPayment(false);
      await load(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); setPayingId(null); }
  };

  const dispute = async (bill: any) => {
    if (busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const r = await api<any>(`/api/bank/bills/${bill.id}/dispute`, {
        method: "POST", body: JSON.stringify({ reason: disputeReason, idempotencyKey: disputeKey.current }),
      });
      setNotice(r.deduped ? "That question was already submitted." : "Your question was sent to your teacher. The bill remains due while it is reviewed.");
      disputeKey.current = uid(); setSelectedBill(null); setDisputeReason(""); setShowDispute(false);
      await load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="banking-experience">
      <div className="bank-welcome">
        <div>
          <div className="bank-kicker">{me.class?.name || "Personal Finance"}</div>
          <h2>Welcome back, {me.user.name.split(" ")[0]}!</h2>
          <p>Check your mail, pay what is due, then decide what to save or invest.</p>
          <p className="small">
            {(bank?.job?.title || me.user.job_title)
              ? <>💼 {bank?.job?.title || me.user.job_title}{((bank?.job?.payCents ?? me.user.job_pay_cents) != null) ? <> · {money(bank?.job?.payCents ?? me.user.job_pay_cents ?? 0)} per paycheck</> : " · pay not set yet"}</>
              : "💼 No job assigned yet — see your teacher."}
          </p>
        </div>
        <div className="wallet-art" aria-hidden="true"><span>💵</span><strong>👛</strong><i>★</i></div>
      </div>
      <WageClaimStatus claims={bank?.garnishments || []} />
      {unpaidTotal > 0 && (
        <div className="money-reminder" role="note"><span>🔔</span><div><strong>{money(unpaidTotal)} is still spoken for</strong><p>You have {unpaid.length} unpaid bill{unpaid.length === 1 ? "" : "s"}. Your checking balance is not the same as money available to invest.</p></div></div>
      )}
      <div className="bank-section-heading"><div><span className="bank-kicker">My money</span><h2>Your accounts</h2></div><span className="sim-chip">Simulated funds</span></div>
      <div className="bank-account-grid">
        <article className="account-tile checking-tile"><div className="account-icon">💳</div><span>Checking</span><strong>{bank ? money(bank.checkingCents) : err ? "—" : <Skeleton className="skeleton-value" />}</strong><p>Paychecks arrive here. Bills leave from here.</p></article>
        <article className="account-tile savings-tile"><div className="account-icon">🌱</div><span>High-yield savings</span><strong>{bank ? money(bank.savingsCents) : err ? "—" : <Skeleton className="skeleton-value" />}</strong><p>{bank ? `${(bank.savingsInterest.apy * 100).toFixed(2)}% APY · ${money(bank.savingsInterest.earnedCents)} earned` : err ? "Unavailable" : <Skeleton className="skeleton-line short" />}</p></article>
        <article className="account-tile investing-tile"><div className="account-icon">📈</div><span>Brokerage</span><strong>{bank ? money(bank.brokerage.portfolioCents) : err ? "—" : <Skeleton className="skeleton-value" />}</strong><p>{bank ? `${money(bank.brokerage.cashCents)} ready to invest` : err ? "Unavailable" : <Skeleton className="skeleton-line short" />}</p><button className="tile-link" onClick={onOpenInvesting}>Open investing →</button></article>
      </div>
      {err && <div className="error" role="alert">{err} {!bank && <button className="ghost" onClick={() => void load()}>Try again</button>}</div>}
      {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}

      <div className="bank-dashboard-grid">
        <section className="bank-panel mailbox-panel">
          <div className="bank-panel-title"><div className="mail-icon">✉️</div><div><span className="bank-kicker">Bills & notices</span><h2>Mailbox</h2></div><span className="mail-count">{unpaid.length} to do</span></div>
          <p className="bank-hint">Open each letter to review the details. Nothing is taken from checking until you choose to pay.</p>
          {!bank && !err && <LoadingState label="Loading your mailbox" kind="panel" />}
          {bank && bills.length === 0 && <p className="small">No bills yet. When your teacher sends one, it will appear here.</p>}
          <div className="mailbox">
            {unpaid.map((b) => (
              <article className="mail-item" key={b.id}>
                <div className="envelope-mark" aria-hidden="true">✉</div>
                <div className="mail-copy">
                <div className="bill-top">
                  <div><span>{b.sender || "SimLife Mail"}</span><strong>{b.title}</strong></div>
                  <span className={billBadge(b.status)}>{b.status === "paid" ? "Paid" : b.status === "late" ? "Late" : "Due"}</span>
                </div>
                <div className="mail-facts"><span>Due {new Date(b.due_at).toLocaleDateString()}</span><strong>{money(b.remaining_cents)} remaining</strong>{b.paid_cents > 0 && <span>{money(b.paid_cents)} paid</span>}</div>
                {b.disputes?.some((d: any) => d.status === "open") && <div className="question-sent">Question sent · awaiting teacher review</div>}
                {(b.disputes || []).some((d: any) => d.status === "resolved") && <div className="question-answered">Teacher replied — open the letter to read the answer</div>}
                <div className="mail-actions"><button className="ghost" onClick={() => openBill(b)}>Read</button><button disabled={busy} onClick={() => openBill(b, true)}>{payingId === b.id ? "Paying…" : "Pay bill"}</button></div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="bank-panel profile-side-panel">
          <div className="bank-panel-title"><div className="transfer-icon">💼</div><div><span className="bank-kicker">Your profile</span><h2>SimLife profile</h2></div></div>
          <div className="dashboard-line"><div><strong>{me.user.job_title || "No job assigned"}</strong><span>{me.user.job_pay_cents == null ? "Ask your teacher about pay" : `${money(me.user.job_pay_cents)} each paycheck`}</span></div><span>💼</span></div>
          <div className="dashboard-line"><div><strong>Car payment</strong><span>Monthly obligation</span></div><b>{me.user.car_payment_cents == null ? "Not set" : money(me.user.car_payment_cents)}</b></div>
          <p className="bank-hint">Job, pay, and car payment are set by your teacher. Move money from the Banking tab.</p>
          <h3 className="activity-title">Recent activity</h3>
          {!bank && !err && <LoadingState label="Loading recent activity" kind="panel" />}
          {bank && !bank.recent.length && <p className="small">No bank activity yet.</p>}
          <div className="activity-list">{(bank?.recent || []).slice(0, 6).map((e: any) => <div className="activity-row" key={e.id}><span>{e.kind === "income" ? "💵" : e.kind === "bill_payment" ? "🧾" : e.kind === "savings_interest" ? "✨" : "↔"}</span><div><strong>{describeBankEntry(e)}</strong><small>{e.memo || new Date(e.created_at).toLocaleDateString()}</small></div><b className={e.kind === "transfer" ? "" : bankEntryAmount(e) >= 0 ? "up" : "down"}>{money(bankEntryAmount(e))}</b></div>)}</div>
        </section>
      </div>
      {paid.length > 0 && (
        <div className="bank-panel paid-mail">
          <h2>Paid mail</h2>
          <table><tbody>
            {paid.map((b) => (
              <tr key={b.id}><td><strong>{b.title}</strong></td><td className="small">paid {new Date(b.paid_at).toLocaleDateString()}</td><td>{money(b.paid_cents)}</td><td><button className="ghost" onClick={() => openBill(b)}>Receipt</button></td></tr>
            ))}
          </tbody></table>
        </div>
      )}

      <CompactLifeEvents events={lifeEvents} />

      {selectedBill && <div className="bank-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedBill(null); }}>
        <div className="bank-modal" role="dialog" aria-modal="true" aria-labelledby="mail-title">
          <div className="letter-toolbar"><span>Received {new Date(selectedBill.issued_at).toLocaleDateString()}</span><button className="ghost" onClick={() => setSelectedBill(null)}>Close</button></div>
          <div className="letter-paper">
            <div className="letter-mark">{selectedBill.sender?.slice(0, 1).toUpperCase() || "$"}</div>
            <div className="letter-from">{selectedBill.sender || "SimLife Billing Center"}</div>
            <h2 id="mail-title">{selectedBill.document_title || selectedBill.title}</h2>
            <p className="letter-body">{selectedBill.document_body || `This is your statement for ${selectedBill.title}. Review the amount and due date below. You may pay the full balance or make a partial payment from checking.`}</p>
            <div className="statement-box"><div><span>Original amount</span><strong>{money(selectedBill.amount_cents)}</strong></div><div><span>Already paid</span><strong>{money(selectedBill.paid_cents)}</strong></div><div><span>Due date</span><strong>{new Date(selectedBill.due_at).toLocaleDateString()}</strong></div><div className="statement-due"><span>Balance due</span><strong>{money(selectedBill.remaining_cents)}</strong></div></div>
            {selectedBill.status === "late" && selectedBill.late_fee_cents > 0 && <p className="late-note">This balance includes a {money(selectedBill.late_fee_cents)} late fee.</p>}
            {(selectedBill.disputes || []).length > 0 && <div className="question-thread">
              <h3>Questions about this bill</h3>
              {selectedBill.disputes.map((d: any) => (
                <div className="question-item" key={d.id}>
                  <p className="question-q"><strong>You asked · {new Date(d.created_at).toLocaleDateString()}:</strong> {d.reason}</p>
                  {d.status === "resolved" && d.resolution && <p className="question-a"><strong>Teacher replied{d.resolved_at ? ` · ${new Date(d.resolved_at).toLocaleDateString()}` : ""}:</strong> {d.resolution}</p>}
                  {d.status !== "resolved" && <p className="small">Awaiting teacher review — the due date still applies.</p>}
                </div>
              ))}
            </div>}
          </div>
          {!selectedBill.paid_at && <div className="letter-actions">
            {err && <div className="error" role="alert">{err}</div>}
            {!showPayment && !showDispute && <><button onClick={() => { setShowPayment(true); setPayDollars((selectedBill.remaining_cents / 100).toFixed(2)); }}>Pay this bill</button><button className="ghost" onClick={() => setShowDispute(true)}>Question or dispute</button></>}
            {showPayment && <div className="modal-action-box"><h3>How much do you want to pay?</h3><p>The payment comes from checking. Any unpaid amount stays in your mailbox.</p><div className="row"><div className="field grow"><label htmlFor="bill-payment">Payment amount</label><input id="bill-payment" value={payDollars} onChange={(e) => setPayDollars(e.target.value)} inputMode="decimal" autoFocus /></div><button disabled={busy || !(Number(payDollars) > 0) || Math.round(Number(payDollars) * 100) > selectedBill.remaining_cents} onClick={() => pay(selectedBill)}>{busy ? "Paying…" : "Send payment"}</button></div><button className="text-danger" onClick={() => setShowPayment(false)}>Cancel</button></div>}
            {showDispute && <div className="modal-action-box"><h3>Ask about this bill</h3><p>Explain what looks wrong. Sending a question does not pause the due date or remove the balance.</p><div className="field"><label htmlFor="bill-dispute">Your message</label><textarea id="bill-dispute" rows={4} value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="The service dates or amount do not match…" autoFocus /></div><div className="row"><button disabled={busy || disputeReason.trim().length < 5} onClick={() => dispute(selectedBill)}>Send to teacher</button><button className="ghost" onClick={() => setShowDispute(false)}>Cancel</button></div></div>}
          </div>}
        </div>
      </div>}
    </div>
  );
}

function describeEntry(e: any): string {
  if (e.kind === "buy") return `Bought ${e.ticker}`;
  if (e.kind === "sell") return `Sold ${e.ticker}`;
  if (e.kind === "cash_adjust") return e.amount_cents >= 0 ? "Brokerage cash added by teacher" : "Brokerage cash removed by teacher";
  if (e.kind === "cash_reversal") return "Brokerage cash adjustment reversed";
  return e.kind;
}
function entryDetail(e: any): string {
  const parts: string[] = [];
  if (e.qty_micro) parts.push(`${(Math.abs(e.qty_micro) / 1_000_000).toFixed(4)} sh @ ${money(e.price_cents)}`);
  if (e.reason) parts.push(`Reason: ${e.reason}`);
  if (e.quote_source) parts.push(`quote: ${e.quote_source}`);
  return parts.join(" · ");
}

// ---------------- teacher ----------------

// Expanded body of a sort module row in the student drawer: best-attempt
// ticker grid (✓ correct · ✕ wrong bucket) plus a plain-text miss list.
function TeacherSortDetail({ mod }: { mod: any }) {
  const d = mod.detail || {};
  if (mod.status === "not_started") return <p className="small">Not started — no draft and no submission yet.</p>;
  if (mod.status === "in_progress") return <p className="small">Draft saved · {d.draftPlaced}/{(d.tokens || []).length} placed · not submitted yet. Drafts are never shown as a submission.</p>;
  const tokens: string[] = d.tokens || [];
  const missList = tokens.filter((t) => {
    const placed = d.bestPlacements?.[t];
    return placed && placed !== d.answerKey[t];
  });
  return (
    <>
      <p className="small">{d.attempts} submission{d.attempts === 1 ? "" : "s"} · best {d.bestCorrect}/{tokens.length} correct · last submitted {d.lastAt ? new Date(d.lastAt).toLocaleString() : "—"}</p>
      <div className="table-wrap"><table className="sort-grid">
        <thead><tr><th>Best attempt</th>{tokens.map((t) => <th key={t} className="tick-col">{t}</th>)}</tr></thead>
        <tbody><tr>
          <td className="small">Placed</td>
          {tokens.map((t) => {
            const placed = d.bestPlacements?.[t];
            const correct = placed && placed === d.answerKey[t];
            return (
              <td
                key={t}
                className={`cell ${!placed ? "cell-none" : correct ? "cell-ok" : "cell-bad"}`}
                title={!placed ? `${t}: not placed` : correct ? `${t}: ${placed} ✓` : `${t}: they put ${placed} — should be ${d.answerKey[t]}`}
              >
                {!placed ? "" : correct ? "✓" : "✕"}
              </td>
            );
          })}
        </tr></tbody>
      </table></div>
      <p className="hint">✓ correct · ✕ wrong category (hover a cell for what they put) · hatched = never placed.</p>
      {missList.length > 0 && (
        <div className="module-misses">
          <div className="label">Missed {missList.length}</div>
          {missList.map((t) => (
            <div key={t} className="small"><strong className="ticker">{t}</strong> → they put <strong>{d.bestPlacements[t]}</strong> · should be <strong>{d.answerKey[t]}</strong></div>
          ))}
        </div>
      )}
    </>
  );
}

// Expanded body of a mission module row: the two live portfolio goals with counts,
// then the submitted write-up (picks + reflection) when there is one.
function TeacherMissionDetail({ mod }: { mod: any }) {
  const d = mod.detail || {};
  if (d.missionKind === "presentation_investing") return <div className="module-submission"><p>{d.submittedAt ? "Purchases finalized" : d.draftAt ? "Allocation saved · no purchases yet" : "Not started"}</p><ul>{(d.response?.allocations || []).map((p:any)=><li key={p.ticker}><strong>{p.ticker}</strong> · {money(p.cents)}</li>)}</ul></div>;
  if (d.missionKind === "banking_practice") return <PracticeReview detail={d} />;
  if (d.missionKind === "banking_basics") return <BankingBasicsReview detail={d} />;
  if (d.missionKind === "financial_checkup") return <CheckupReview detail={d} />;
  if (d.missionKind === "bond_mission") return <BondReview detail={d} />;
  if (d.missionKind === "college_pathways") return <div className="module-submission"><p className="small">{d.submittedAt ? `Submitted ${new Date(d.submittedAt).toLocaleString()}` : d.draftAt ? `Draft saved ${new Date(d.draftAt).toLocaleString()}` : d.earlierSubmittedAt ? `Earlier version submitted ${new Date(d.earlierSubmittedAt).toLocaleString()} · revised worksheet not submitted yet` : "Not started"}</p>{d.response && <CollegeResponseReview response={d.response} />}{d.education?.decision && <p><strong>Official outcome:</strong> {d.education.decision.outcome.title} · Loan: {money(d.education.decision.terms.monthlyCents)}/month · Remaining scheduled repayment: {money(d.education.decision.remainingCents)}</p>}</div>;
  if (mod.status === "not_started") return <p className="small">Not started — no qualifying trading yet.</p>;
  if (d.missionKind === "etf_mission") return <div className="module-submission">
    <p className="small">{d.submittedAt ? `Submitted ${new Date(d.submittedAt).toLocaleString()}` : "Research in progress"} · ETFs held: {(d.qualifyingEtfs || []).map((fund: any) => fund.ticker).join(", ") || "none"}</p>
    {d.response && <><p><strong>{d.response.gapTicker} · Fill a gap:</strong> {d.response.gapExplanation || [d.response.gapArea, d.response.gapFit].filter(Boolean).join(" ")}</p><p><strong>{d.response.convictionTicker} · Back an idea:</strong> {d.response.convictionExplanation || [d.response.convictionArea, d.response.convictionFit, d.response.convictionChallenge].filter(Boolean).join(" ")}</p></>}
  </div>;
  const t = d.targets;
  const goals = [
    { done: d.checks?.companies, label: `Hold ${t.minCompanies} companies`, note: `${d.counts.companies} of ${t.minCompanies} held` },
    { done: d.checks?.sectors, label: `Cover ${t.minSectors} sectors`, note: `${d.counts.sectors} of ${t.minSectors} sectors` },
  ];
  const met = goals.filter((g) => g.done).length;
  return (
    <>
      <p className="small">{d.submittedAt ? `Submitted ${new Date(d.submittedAt).toLocaleString()}` : `In progress — ${met} of ${goals.length} goals met, nothing submitted yet`}</p>
      <div className="module-goals">
        {goals.map((g) => (
          <div key={g.label} className={`module-goal${g.done ? " met" : ""}`}>
            <span className="goal-mark" aria-hidden="true">{g.done ? "✓" : "○"}</span>
            <span><strong>{g.label}</strong><span className="small"> — {g.note}</span></span>
          </div>
        ))}
      </div>
      {(d.submittedAt || d.draftAt) && (
        <div className="module-submission">
          {(d.picks || []).map((p: any, i: number) => (
            <div key={p.ticker || i} className="module-pick">
              <strong className="ticker">{p.ticker}</strong>
              <p className="small">{p.thesis}</p>
            </div>
          ))}
          {d.reflection && (
            <div className="module-reflection"><div className="label">Final reflection</div><p className="small">{d.reflection}</p></div>
          )}
        </div>
      )}
    </>
  );
}

function Teacher({ me, refresh }: { me: Me; refresh: () => void }) {
  void refresh;
  const [classes, setClasses] = useState<any[]>([]);
  const [classId, setClassId] = useState("");
  const [roster, setRoster] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const [dollars, setDollars] = useState("");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseId, setReverseId] = useState("");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [reference, setReference] = useState<any[]>([]);
  const [sortKey, setSortKey] = useState<string>("name");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [updating, setUpdating] = useState(false);
  const [loadedClassId, setLoadedClassId] = useState<string | null>(null);
  const loadRequest = useRef(0);
  const [query, setQuery] = useState("");
  const [freezeConfirm, setFreezeConfirm] = useState<any>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [moduleProgress, setModuleProgress] = useState<{ modules: any[]; students: Record<string, { assigned: number; started: number; completed: number }> }>({ modules: [], students: {} });
  const [tsection, setTsection] = useState<"brokerage" | "banking" | "class">("banking");
  const cashKey = useRef(uid());
  const bankKey = useRef(uid());
  const [bankAccount, setBankAccount] = useState<"checking" | "savings">("checking");
  const [bankDirection, setBankDirection] = useState<"add" | "remove">("add");
  const [bankDollars, setBankDollars] = useState("");
  const [bankReason, setBankReason] = useState("");
  const [editName, setEditName] = useState("");
  const [editClass, setEditClass] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [jobCatalog, setJobCatalog] = useState<any[]>([]);
  const [jobTitle, setJobTitle] = useState("");
  const [jobPay, setJobPay] = useState("");
  const [carPayment, setCarPayment] = useState("");
  const [rent, setRent] = useState("");
  void me;

  useEffect(() => {
    if (!profileId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [profileId]);

  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setUpdating(true);
    setErr("");
    try {
      const cid = classId || "";
      const qs = cid ? `?classId=${cid}` : "";
      const [c, r, a, ref, mp] = await Promise.all([
        api<{ classes: any[] }>("/api/teacher/classes"),
        api<{ students: any[] }>(`/api/teacher/roster${qs}`),
        api<{ entries: any[] }>(`/api/teacher/audit${qs}`),
        cid ? api<{ students: any[] }>(`/api/teacher/reference?classId=${cid}`).catch(() => ({ students: [] })) : Promise.resolve({ students: [] }),
        api<{ modules: any[]; students: Record<string, { assigned: number; started: number; completed: number }> }>(`/api/teacher/module-progress${qs}`),
      ]);
      if (request !== loadRequest.current) return;
      setClasses(c.classes); setRoster(r.students); setAudit(a.entries); setReference(ref.students); setModuleProgress(mp); setLoadedClassId(classId);
    } catch (e: any) { if (request === loadRequest.current) setErr(e.message); }
    finally { if (request === loadRequest.current) setUpdating(false); }
  }, [classId]);
  useEffect(() => { load(); }, [load]);

  const openProfile = async (id: string) => {
    setProfileId(id); setProfile(null);
    setSelected(roster.find((s) => s.id === id) ?? null);
    setConfirming(false); setDollars(""); setReason(""); setDirection("add");
    setBankDollars(""); setBankReason(""); setDeleteConfirm("");
    setJobCatalog([]); setJobTitle(""); setJobPay(""); setCarPayment(""); setRent("");
    try {
      const next: any = await api(`/api/teacher/student?studentId=${id}`);
      setProfile(next); setEditName(next.student.name); setEditClass(next.student.class_id || "");
      setJobTitle(next.student.job_title || "");
      setJobPay(next.student.job_pay_cents == null ? "" : String(Number(next.student.job_pay_cents) / 100));
      setCarPayment(next.student.car_payment_cents == null ? "" : String(Number(next.student.car_payment_cents) / 100));
      setRent((next.student as any).rent_cents == null ? "" : String(Number((next.student as any).rent_cents) / 100));
      const cid = next.student.class_id || "";
      try {
        const cat: any = await api(`/api/teacher/job-catalog${cid ? `?classId=${cid}` : ""}`);
        setJobCatalog(cat.jobs || []);
      } catch { /* catalog is a convenience; profile still works without it */ }
    }
    catch (e: any) { setErr(e.message); }
  };

  const filtered = roster.filter((s) => `${s.name} ${s.email || ""}`.toLowerCase().includes(query.trim().toLowerCase()));
  const sorted = [...filtered].sort((a, b) => {
    const val = (s: any) => sortKey === "last" ? (s.last_active_at || "")
      : sortKey === "class" ? (s.class_name || "")
      : sortKey === "portfolio" ? (s.portfolioCents ?? 0)
      : sortKey === "invested" ? (s.investedCents ?? 0)
      : sortKey === "return" ? (s.gainLossCents ?? 0)
      : sortKey === "trades" ? (s.trades ?? 0)
      : (s.name || "");
    const av = val(a), bv = val(b);
    return (typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv))) * sortDir;
  });
  const th = (label: string, key: string) => (
    <th className="sortable" onClick={() => {
      if (sortKey === key) setSortDir(sortDir === 1 ? -1 : 1);
      else { setSortKey(key); setSortDir(1); }
    }}>{label}{sortKey === key ? (sortDir === 1 ? " ▲" : " ▼") : ""}</th>
  );
  const refById = Object.fromEntries(reference.map((r) => [r.id, r]));

  const submitCash = async () => {
    if (!selected || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const amt = Number(dollars);
      const signed = direction === "add" ? Math.abs(amt) : -Math.abs(amt);
      const r = await api<any>("/api/teacher/cash", {
        method: "POST",
        body: JSON.stringify({ studentId: selected.id, dollars: signed, reason, idempotencyKey: cashKey.current }),
      });
      setNotice(r.deduped ? "Already processed — duplicate ignored." : `Done. ${selected.name}'s brokerage cash was updated.`);
      cashKey.current = uid(); setConfirming(false); setDollars(""); setReason("");
      await load();
      if (profileId === selected.id) {
        const updated = await api<any>(`/api/teacher/student?studentId=${selected.id}`);
        setProfile(updated);
        setSelected((current: any) => current ? { ...current, cash_cents: updated.portfolio.cashCents } : current);
      }
    } catch (e: any) {
      if (e instanceof ApiError) setErr(e.message); else setErr(String(e.message || e));
    } finally { setBusy(false); }
  };

  const submitReverse = async () => {
    if (!reverseId || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api("/api/teacher/cash/reverse", {
        method: "POST",
        body: JSON.stringify({ entryId: reverseId, reason: reverseReason, idempotencyKey: uid() }),
      });
      setNotice("Reversal recorded. The original entry is kept for the audit trail.");
      setReverseId(""); setReverseReason("");
      load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const refreshOpenProfile = async (id = profileId) => {
    if (!id) return;
    const updated: any = await api(`/api/teacher/student?studentId=${id}`);
    setProfile(updated);
    setSelected((current: any) => current?.id === id ? { ...current, name: updated.student.name, class_id: updated.student.class_id, cash_cents: updated.portfolio.cashCents, job_title: updated.student.job_title, job_pay_cents: updated.student.job_pay_cents } : current);
  };

  const submitBankAdjustment = async () => {
    if (!profileId || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const signed = (bankDirection === "add" ? 1 : -1) * Math.abs(Number(bankDollars));
      const r = await api<any>("/api/teacher/bank/adjust", { method: "POST", body: JSON.stringify({ studentId: profileId, account: bankAccount, dollars: signed, reason: bankReason, idempotencyKey: bankKey.current }) });
      bankKey.current = uid(); setBankDollars(""); setBankReason("");
      setNotice(r.deduped ? "Already processed — duplicate ignored." : `${profile.student.name}'s ${bankAccount} balance was updated.`);
      await load(); await refreshOpenProfile();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const saveStudent = async () => {
    if (!profileId || busy) return;
    setBusy(true); setErr("");
    try {
      await api("/api/teacher/student", { method: "PATCH", body: JSON.stringify({ studentId: profileId, name: editName, classId: editClass || null }) });
      setNotice("Student profile updated."); await load(); await refreshOpenProfile();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const saveJob = async () => {
    if (!profileId || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const r = await api<any>("/api/teacher/student/job", {
        method: "POST",
        body: JSON.stringify({ studentId: profileId, jobTitle: jobTitle.trim(), jobPayDollars: jobPay.trim() === "" ? null : Number(jobPay), carPaymentDollars: carPayment.trim() === "" ? null : Number(carPayment), rentDollars: rent.trim() === "" ? null : Number(rent) }),
      });
      setNotice(r.student?.job_title ? `Job set to ${r.student.job_title}.` : "Job cleared.");
      setJobTitle(r.student?.job_title || "");
      setJobPay(r.student?.job_pay_cents == null ? "" : String(Number(r.student.job_pay_cents) / 100));
      setCarPayment(r.student?.car_payment_cents == null ? "" : String(Number(r.student.car_payment_cents) / 100));
      setRent((r.student as any)?.rent_cents == null ? "" : String(Number((r.student as any).rent_cents) / 100));
      await load(); await refreshOpenProfile();
      // Refresh catalog so a new custom title appears for classmates too.
      try {
        const cid = profile?.student?.class_id || editClass || "";
        const cat: any = await api(`/api/teacher/job-catalog${cid ? `?classId=${cid}` : ""}`);
        setJobCatalog(cat.jobs || []);
      } catch { /* ignore */ }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const submitDelete = async () => {
    if (!profileId || busy) return;
    setBusy(true); setErr("");
    try {
      const name = profile.student.name;
      await api(`/api/teacher/students/${profileId}`, { method: "DELETE", body: JSON.stringify({ confirmation: deleteConfirm }) });
      setProfileId(null); setProfile(null); setSelected(null); setNotice(`${name}'s empty account was deleted.`); await load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const toggleFreeze = async (target: any) => {
    if (!target || busy) return;
    const frozen = !(target.trading_frozen === 1);
    setBusy(true); setErr("");
    try {
      await api("/api/teacher/freeze", { method: "POST", body: JSON.stringify({ classId: target.id, frozen }) });
      setClasses((prev) => prev.map((c) => c.id === target.id ? { ...c, trading_frozen: frozen ? 1 : 0 } : c));
      setNotice(`${target.name}: trading is now ${frozen ? "closed" : "open"}.`);
      setFreezeConfirm(null);
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const cls = classes.find((c) => c.id === classId);
  const workspaceReady = loadedClassId === classId;

  const workspaceTabs = (
    <div className="pills section-tabs" role="tablist" aria-label="Workspace sections">
      <button role="tab" aria-selected={tsection === "brokerage"} className={`pill${tsection === "brokerage" ? " active" : ""}`} onClick={() => setTsection("brokerage")}>Brokerage</button>
      <button role="tab" aria-selected={tsection === "banking"} className={`pill${tsection === "banking" ? " active" : ""}`} onClick={() => setTsection("banking")}>Banking</button>
      <button role="tab" aria-selected={tsection === "class"} className={`pill${tsection === "class" ? " active" : ""}`} onClick={() => setTsection("class")}>Class</button>
    </div>
  );

  // Shared period filter (CodeWorld pattern): one pill row under the workspace
  // tabs, used by every tab — pick a period once, and roster, banking, module
  // visibility, and activity results below all follow it top to bottom.
  const periodBar = (
    <div className="period-bar" aria-busy={updating}>
      <div className="period-heading"><div className="section-kicker">Periods</div><span className="period-status" role="status">{updating ? "Updating class data…" : ""}</span></div>
      <div className="pills">
        <button className={`pill${classId === "" ? " active" : ""}`} onClick={() => setClassId("")}>All students</button>
        {classes.map((c) => (
          <button key={c.id} title={`Join code: ${c.join_code}`} className={`pill${classId === c.id ? " active" : ""}`} onClick={() => setClassId(c.id)}>
            {c.name}<span className="pill-count"> · {c.students ?? 0}</span>{c.trading_frozen ? " — frozen" : ""}
          </button>
        ))}
      </div>
      {classes.length > 0 && (
        <div className="join-codes">
          {classes.map((c) => <span key={c.id}>{c.name} code <strong>{c.join_code}</strong></span>)}
        </div>
      )}
    </div>
  );

  // Shared between the Brokerage and Banking drawer views (same panel,
  // rendered once per tab branch).
  const cashAdjustPanel = profile && selected ? (
    <div className="panel cash-panel">
      <h2>Adjust brokerage cash</h2>
      <p className="hint">Current brokerage cash: {money(profile.portfolio.cashCents)}. This is uninvested money inside the student's brokerage account—not checking or savings. Removing it never sells shares; if brokerage cash is short, the student must sell first.</p>
      <div className="row">
        <div className="field"><label>Brokerage action</label><select value={direction} onChange={(e) => { setDirection(e.target.value as any); setConfirming(false); }}><option value="add">Add brokerage cash</option><option value="remove">Remove brokerage cash</option></select></div>
        <div className="field"><label>Dollars</label><input value={dollars} onChange={(e) => { setDollars(e.target.value); setConfirming(false); }} placeholder="50.00" inputMode="decimal" /></div>
      </div>
      <div className="field" style={{ marginTop: 9 }}><label>Reason (required — student can see this)</label><textarea value={reason} onChange={(e) => { setReason(e.target.value); setConfirming(false); }} rows={2} placeholder="e.g. Transferred from ClassBank per student's signed slip." /></div>
      {!confirming
        ? <div className="row" style={{ marginTop: 9 }}><button disabled={!(Number(dollars) > 0) || reason.trim().length < 3} onClick={() => setConfirming(true)}>Review brokerage {direction === "add" ? "deposit" : "withdrawal"}</button></div>
        : <div className="confirm"><p><strong>Confirm:</strong> {direction === "add" ? "add" : "remove"} <strong>{money(Math.round(Number(dollars) * 100))}</strong> {direction === "add" ? "to" : "from"} <strong>{selected.name}</strong>?</p><p className="small">Reason: {reason}</p><div className="row"><button disabled={busy} onClick={submitCash}>Yes, record it</button><button className="ghost" onClick={() => setConfirming(false)}>Cancel</button></div></div>}
    </div>
  ) : null;

  const profileDrawer = (
    <>
      {profileId && (
        <div className="drawer-overlay" onClick={() => setProfileId(null)}>
          <div className="drawer" role="dialog" aria-modal="true" aria-label="Student account profile" onClick={(e) => e.stopPropagation()}>
            {!profile ? <LoadingState label="Loading student profile" kind="detail" /> : (
              <>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "start" }}>
                  <h2>{profile.student.name}</h2>
                  <button className="ghost" onClick={() => setProfileId(null)}>Close</button>
                </div>
                <p className="small">
                  {profile.student.email || "no email yet"} · {roster.find((s) => s.id === profileId)?.class_name || "no class"}<br />
                  joined {fmtWhen(profile.student.created_at)} · last active {fmtWhen(profile.student.last_active_at)}
                </p>
                {tsection === "brokerage" && (
                  <div className="panel">
                    <div className="panel-heading"><div><h2>Portfolio</h2><p className="hint">Cash, holdings, and what the account is worth right now.</p></div></div>
                    <div className="stat-grid">
                      <div className="stat"><div className="label">Brokerage cash</div><div className="value">{money(profile.portfolio.cashCents)}</div></div>
                      <div className="stat"><div className="label">Invested</div><div className="value">{money(profile.portfolio.investedCents)}</div></div>
                      <div className="stat"><div className="label">Account value</div><div className="value">{money(profile.portfolio.portfolioCents)}</div></div>
                      <div className="stat"><div className="label">Total return</div><div className={`value ${profile.portfolio.gainLossCents >= 0 ? "up" : "down"}`}>{money(profile.portfolio.gainLossCents)}</div></div>
                    </div>
                    {profile.portfolio.holdings.length === 0 ? (
                      <p className="small">No holdings yet — {money(profile.portfolio.cashCents)} in cash is ready to invest.</p>
                    ) : (
                      <div className="table-wrap"><table>
                        <thead><tr><th>Ticker</th><th>Shares</th><th>Avg cost</th><th>Price</th><th>Value</th><th>Gain/loss</th></tr></thead>
                        <tbody>
                          {profile.portfolio.holdings.map((h: any) => {
                            const pct = h.costBasisCents > 0 ? (h.gainLossCents / h.costBasisCents) * 100 : 0;
                            return (
                              <tr key={h.ticker}>
                                <td><strong className="ticker">{h.ticker}</strong></td>
                                <td>{h.shares.toFixed(4)}</td>
                                <td>{money(h.avgCostCents)}</td>
                                <td>{h.priceCents == null ? "—" : money(h.priceCents)}</td>
                                <td>{money(h.marketCents)}</td>
                                <td className={h.gainLossCents >= 0 ? "up" : "down"}>{money(h.gainLossCents)} <span className="small">({pct >= 0 ? "+" : ""}{pct.toFixed(1)}%)</span></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table></div>
                    )}
                    <p className="hint">Prices delayed · {profile.portfolio.quoteSource}</p>
                  </div>
                )}
                {tsection === "brokerage" && (
                  <div className="panel">
                    <h2>Investment history</h2>
                    <p className="hint">Every buy, sell, and cash adjustment on this account — newest first.</p>
                    {profile.history.length === 0 ? (
                      <p className="small">No activity yet.</p>
                    ) : (
                      <table>
                        <thead><tr><th>When</th><th>What</th><th>Cash effect</th></tr></thead>
                        <tbody>
                          {profile.history.map((e: any) => (
                            <tr key={e.id}>
                              <td className="small">{new Date(e.created_at).toLocaleString()}</td>
                              <td>{describeEntry(e)}<br /><span className="small">{entryDetail(e)}</span></td>
                              <td className={e.amount_cents >= 0 ? "up" : "down"}>{money(e.amount_cents)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
                {tsection === "brokerage" && cashAdjustPanel}
                {tsection === "class" && (() => {
                  const mods = profile.modules || [];
                  const started = mods.filter((m: any) => m.status !== "not_started").length;
                  const done = mods.filter((m: any) => m.status === "submitted").length;
                  return (
                    <div className="panel module-breakdown">
                      <div className="panel-heading"><div><h2>Modules</h2><p className="hint">{started} started · {done} of {mods.length} submitted</p></div></div>
                      {mods.length === 0 && <p className="small">No published modules for this class yet.</p>}
                      {mods.map((mod: any) => (
                        <details className="module-row" key={mod.key}>
                          <summary>
                            <span className="module-row-name">{mod.container === "banking" ? "Banking" : mod.container === "college" ? "College" : "Investing"} · Module {mod.moduleNumber} · {mod.title}</span>
                            <span className="module-row-parts">{mod.partsDone}/{mod.partsTotal} {mod.partsLabel}</span>
                            <span className={mod.status === "submitted" ? "badge-paid" : mod.status === "in_progress" ? "badge-ready" : "badge-due"}>
                              {mod.status === "submitted" ? "Submitted" : mod.status === "in_progress" ? "In progress" : "Not started"}
                            </span>
                          </summary>
                          <div className="module-row-body">
                            {mod.kind === "sort" ? <TeacherSortDetail mod={mod} /> : <TeacherMissionDetail mod={mod} />}
                          </div>
                        </details>
                      ))}
                    </div>
                  );
                })()}
                <div className="panel">
                  <h2>Student details</h2>
                  <div className="row"><div className="field grow"><label>Name</label><input value={editName} onChange={(e) => setEditName(e.target.value)} /></div><div className="field grow"><label>Class</label><select value={editClass} onChange={(e) => setEditClass(e.target.value)}><option value="">No class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div><button disabled={busy || editName.trim().length < 2} onClick={saveStudent}>Save details</button></div>
                  <p className="hint">Email is tied to Google sign-in and cannot be edited here.</p>
                </div>
                {tsection === "banking" && (<>
                <div className="panel">
                  <h2>Job</h2>
                  <p className="hint">
                    {profile.student.job_title
                      ? <>Current: <strong>{profile.student.job_title}</strong>{profile.student.job_pay_cents != null ? <> · {money(profile.student.job_pay_cents)} per paycheck</> : " · pay not set"}</>
                      : "No job assigned yet."}
                    {(() => {
                      const ref = refById[profileId];
                      return ref?.job ? <> · ClassBank says: {ref.job}</> : null;
                    })()}
                  </p>
                  <div className="row">
                    <div className="field grow">
                      <label>Job (prepopulated for this period — or type a custom title)</label>
                      <input
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="e.g. Electrician"
                        list={`job-catalog-${profileId}`}
                      />
                      <datalist id={`job-catalog-${profileId}`}>
                        {jobCatalog.map((j: any) => (
                          <option key={j.title} value={j.title} />
                        ))}
                      </datalist>
                    </div>
                    <div className="field"><label>Pay per paycheck ($)</label><input value={jobPay} onChange={(e) => setJobPay(e.target.value)} placeholder="e.g. 850.00" inputMode="decimal" /></div>
                  </div>
                  {jobCatalog.length > 0 && (
                    <div className="row" style={{ marginTop: 8, flexWrap: "wrap", gap: 6 }}>
                      {jobCatalog.slice(0, 12).map((j: any) => (
                        <button key={j.title} className="ghost" disabled={busy} onClick={() => setJobTitle(j.title)} title={j.source === "custom" ? "Custom title set earlier" : "From ClassBank snapshot"}>{j.title}</button>
                      ))}
                      {jobCatalog.length > 12 && <span className="small">+{jobCatalog.length - 12} more — type to search</span>}
                    </div>
                  )}
                  <div className="row" style={{ marginTop: 8 }}>
                    <button disabled={busy || (jobTitle.trim().length !== 0 && jobTitle.trim().length < 2)} onClick={saveJob}>Save job</button>
                    {(jobTitle.trim() || jobPay.trim()) && <button className="ghost" disabled={busy} onClick={() => { setJobTitle(""); setJobPay(""); }}>Clear job</button>}
                  </div>
                </div>
                <div className="panel">
                  <h2>Recurring expenses</h2>
                  <p className="hint">
                    Current: {(profile.student as any).rent_cents != null ? <><strong>{money((profile.student as any).rent_cents)}</strong> rent</> : "rent not set"}{" · "}{profile.student.car_payment_cents != null ? <><strong>{money(profile.student.car_payment_cents)}</strong> car</> : "car not set"}. Monthly bills use these saved amounts when recurring billing is enabled for the period.
                  </p>
                  <div className="row">
                    <div className="field"><label>Monthly rent ($)</label><input value={rent} onChange={(e) => setRent(e.target.value)} placeholder="e.g. 800.00" inputMode="decimal" /></div>
                    <div className="field"><label>Monthly car payment ($)</label><input value={carPayment} onChange={(e) => setCarPayment(e.target.value)} placeholder="e.g. 275.00" inputMode="decimal" /></div>
                  </div>
                  <div className="row" style={{ marginTop: 8 }}>
                    <button disabled={busy} onClick={saveJob}>Save expenses</button>
                    {(rent.trim() || carPayment.trim()) && <button className="ghost" disabled={busy} onClick={() => { setRent(""); setCarPayment(""); }}>Clear expenses</button>}
                  </div>
                  <p className="hint">Leave fields blank and Save to clear. Saving never touches the job above.</p>
                </div>
                <WageClaimStatus claims={profile.bank?.garnishments || []} />
                {(() => {
                  const ref = refById[profileId];
                  if (!ref) return null;
                  return (
                    <div className="panel">
                      <h2>ClassBank reference (simulated source)</h2>
                      <p className="hint">{ref.job || "No job recorded"}{ref.note ? ` · ${ref.note}` : ""}</p>
                      <div className="stat-grid">
                        <div className="stat"><div className="label">Checking</div><div className="value">{ref.checking == null ? "—" : money(ref.checking * 100)}</div></div>
                        <div className="stat"><div className="label">Savings</div><div className="value">{ref.savings == null ? "—" : money(ref.savings * 100)}</div></div>
                      </div>
                    </div>
                  );
                })()}
                {profile.bank && <div className="panel">
                  <h2>Banking</h2>
                  <p className="hint">Checking {money(profile.bank.checkingCents)} · savings {money(profile.bank.savingsCents)} · {((profile.bank.savingsInterest?.apy || 0) * 100).toFixed(2)}% APY{profile.bankInvariant && !profile.bankInvariant.ok ? " · INVARIANT BROKEN" : ""}</p>
                  <div className="cash-panel">
                    <h3>Adjust bank balance</h3>
                    <div className="row"><div className="field"><label>Account</label><select value={bankAccount} onChange={(e) => setBankAccount(e.target.value as any)}><option value="checking">Checking</option><option value="savings">Savings</option></select></div><div className="field"><label>Change</label><select value={bankDirection} onChange={(e) => setBankDirection(e.target.value as any)}><option value="add">Add money</option><option value="remove">Remove money</option></select></div><div className="field"><label>Dollars</label><input value={bankDollars} onChange={(e) => setBankDollars(e.target.value)} placeholder="50.00" inputMode="decimal" /></div></div>
                    <div className="field" style={{ marginTop: 8 }}><label>Reason (required — student can see this)</label><input value={bankReason} onChange={(e) => setBankReason(e.target.value)} placeholder="Correct starting balance" /></div>
                    <div className="row" style={{ marginTop: 8 }}><button disabled={busy || !(Number(bankDollars) > 0) || bankReason.trim().length < 3} onClick={submitBankAdjustment}>{bankDirection === "add" ? "Add to" : "Remove from"} {bankAccount}</button></div>
                  </div>
                  {(profile.bank.bills || []).length > 0 && (
                    <table><thead><tr><th>Bill</th><th>Status</th><th>Paid</th><th>Remaining</th></tr></thead><tbody>
                      {profile.bank.bills.map((b: any) => (
                        <tr key={b.id}><td><strong>{b.title}</strong><br /><span className="small">due {new Date(b.due_at).toLocaleDateString()}{b.disputes?.some((d: any) => d.status === "open") ? " · QUESTION OPEN" : ""}</span></td><td><span className={billBadge(b.status)}>{b.status}</span></td><td>{money(b.paid_cents)}</td><td>{money(b.remaining_cents)}</td></tr>
                      ))}
                    </tbody></table>
                  )}
                  {(profile.bank.recent || []).length > 0 && (
                    <table style={{ marginTop: 8 }}><thead><tr><th>When</th><th>Bank activity</th><th>Net</th></tr></thead><tbody>
                      {profile.bank.recent.slice(0, 10).map((e: any) => (
                        <tr key={e.id}><td className="small">{new Date(e.created_at).toLocaleString()}</td><td>{describeBankEntry(e)}<br /><span className="small">{e.memo || ""}</span></td><td>{money(bankEntryAmount(e))}</td></tr>
                      ))}
                    </tbody></table>
                  )}
                </div>}
                </>)}
                <div className="panel danger-zone">
                  <h2>Delete unused account</h2>
                  <p className="hint">Deletion is only available when there are no transactions, bills, payments, disputes, or paychecks. This prevents accidental loss of financial history.</p>
                  <div className="field"><label>Type {profile.student.name} to delete this empty account</label><input value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} disabled={!profile.deletion?.canDelete} /></div>
                  <div className="row" style={{ marginTop: 8 }}><button className="danger-solid" disabled={busy || !profile.deletion?.canDelete || deleteConfirm !== profile.student.name} onClick={submitDelete}>Delete empty account</button>{!profile.deletion?.canDelete && <span className="small">Protected: this account has financial history.</span>}</div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );

  // Only blank the workspace when there is genuinely nothing to show. Before,
  // ANY class switch replaced the whole screen with a skeleton until every
  // request finished; now the previous period's data stays up and the period
  // bar's own "Updating class data…" status carries the news. The roster is
  // cleared on a failed load, so an error still reaches the skeleton path.
  const nothingToShow = roster.length === 0 && classes.length === 0;
  if (!workspaceReady && nothingToShow) return <>{workspaceTabs}{periodBar}{err ? <div className="error" role="alert">{err}</div> : <LoadingState label="Loading period workspace" kind="table" />}{profileDrawer}</>;

  // The three workspace tabs used to be three early returns, so moving
  // between them tore the previous one down and refetched it from scratch.
  // Each is a Keep pane now: mounted the first time it is opened, then kept.
  const brokeragePane = (
    <>
      <div className="page-intro">
        <div><div className="eyebrow">Teacher desk</div><h2>Brokerage classroom</h2><p>Fund accounts, monitor participation, and control when students may trade.</p></div>
        <div className="teacher-summary"><strong>{roster.length}</strong><span>students shown</span></div>
      </div>
      {periodBar}
      {cls && <div className="row" style={{ marginTop: -4, marginBottom: 12 }}>
        <button className={cls.trading_frozen ? "" : "danger"} onClick={() => setFreezeConfirm(cls)}>{cls.trading_frozen ? "Reopen trading" : "Close trading"}</button>
        <span className="small">{cls.name} · {cls.trading_frozen ? "trading closed" : "trading open"}</span>
      </div>}
      {freezeConfirm && <div className="confirm" role="dialog" aria-modal="true" aria-labelledby="freeze-title"><h3 id="freeze-title">{freezeConfirm.trading_frozen ? "Reopen" : "Close"} trading?</h3><p>{freezeConfirm.name} students {freezeConfirm.trading_frozen ? "will be able to buy and sell again" : "will immediately be blocked from buying and selling"}.</p><div className="row"><button className={freezeConfirm.trading_frozen ? "" : "danger-solid"} disabled={busy} onClick={() => toggleFreeze(freezeConfirm)}>Yes, {freezeConfirm.trading_frozen ? "reopen" : "close"} trading</button><button className="ghost" onClick={() => setFreezeConfirm(null)}>Cancel</button></div></div>}
      {err && <div className="error" role="alert">{err}</div>}
      {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}

      <div className="panel">
        <h2>Roster — portfolios at a glance</h2>
        <p className="hint">See who has invested and how each account is doing. Click a student for holdings and investment history.</p>
        <div className="roster-tools"><div className="field"><label htmlFor="roster-search">Find a student</label><input id="roster-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email" /></div><span className="small">{filtered.length} result{filtered.length === 1 ? "" : "s"}</span></div>
        <div className="table-wrap"><table>
          <thead><tr>{th("Student", "name")}{th("Class", "class")}{th("Portfolio", "portfolio")}{th("Invested", "invested")}{th("Return", "return")}{th("Trades", "trades")}{th("Last active", "last")}</tr></thead>
          <tbody>
            {sorted.map((s) => {
              const ref = refById[s.id];
              const jobLabel = s.job_title || ref?.job;
              return (
                <tr key={s.id} className={selected?.id === s.id ? "selected-row" : "clickable-row"} onClick={() => openProfile(s.id)}>
                  <td><strong>{s.name}</strong><br /><span className="small">{jobLabel || s.email || "no email yet"}{jobLabel && s.email ? ` · ${s.email}` : ""}</span></td>
                  <td className="small">{s.class_name || "—"}</td>
                  <td><strong>{money(s.portfolioCents ?? 0)}</strong></td>
                  <td>{money(s.investedCents ?? 0)}</td>
                  <td className={(s.gainLossCents ?? 0) >= 0 ? "up" : "down"}>{money(s.gainLossCents ?? 0)}</td>
                  <td>{s.trades ?? 0}</td>
                  <td className="small">{fmtWhen(s.last_active_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>

      <div className="panel">
        <div className="panel-heading"><div><h2>Audit history</h2><p className="hint">Complete record for {classId ? "this class" : "all students"}. Open this only when you need to investigate or reverse an entry.</p></div><button className="ghost" onClick={() => setAuditOpen((v) => !v)}>{auditOpen ? "Hide audit" : `Open audit (${audit.length})`}</button></div>
        {auditOpen && <><div className="reversal-box"><h3>Reverse an incorrect cash adjustment</h3><p className="hint">This creates a compensating entry; it never deletes the original.</p><div className="row"><div className="field"><label>Entry id</label><input value={reverseId} onChange={(e) => setReverseId(e.target.value)} placeholder="le_…" /></div><div className="field grow"><label>Reason (required)</label><input value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} placeholder="e.g. Entered for the wrong student." /></div><button disabled={!reverseId || reverseReason.trim().length < 3 || busy} onClick={submitReverse}>Record reversal</button></div></div><div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Student</th><th>What</th><th>Detail</th><th>Cash effect</th></tr></thead>
          <tbody>
            {audit.map((e) => (
              <tr key={e.id}>
                <td className="small">{new Date(e.created_at).toLocaleString()}</td>
                <td>{e.student_name}</td>
                <td>{describeEntry(e)}<br /><span className="small">{e.id}</span></td>
                <td className="small">{entryDetail(e)}{e.actor_name ? ` · by ${e.actor_name}` : ""}{e.reverses_id ? ` · reverses ${e.reverses_id}` : ""}</td>
                <td className={e.amount_cents >= 0 ? "up" : "down"}>{money(e.amount_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table></div></>}
      </div>
    </>
  );

  return (
    <>
      {workspaceTabs}
      {/* Dimmed while a class switch is in flight, so the period you just
          left is never mistaken for the one you just picked. */}
      <div className={`teacher-workspace${workspaceReady ? "" : " switching"}`}>
        <Keep active={tsection === "brokerage"}>{brokeragePane}</Keep>
        <Keep active={tsection === "banking"}>
          {err && <div className="error" role="alert">{err}</div>}
          {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}
          <div className="banking-experience teacher-banking-experience"><TeacherBanking periodBar={periodBar} classId={classId} classes={classes} onChanged={load} onOpenStudent={(id) => void openProfile(id)} /></div>
        </Keep>
        <Keep active={tsection === "class"}>
          <TeacherClass classes={classes} classId={classId} visible={tsection === "class"} periodBar={periodBar} roster={roster} moduleProgress={moduleProgress} onOpenStudent={(id) => void openProfile(id)} onDashboardChanged={load} />
        </Keep>
      </div>
      {profileDrawer}
    </>
  );
}

function WageClaimStatus({ claims }: { claims: any[] }) {
  if (!claims?.length) return null;
  return <section className="panel wage-claim-status"><h3>Wage garnishment</h3><p className="small">Classroom rule: future paychecks repay the debt first. Any remainder reaches checking.</p>{claims.map(c => <p key={c.id}><strong>{c.title}</strong>: {money(c.paidCents)} of {money(c.amountCents)} repaid. <strong>{c.remainingCents ? `${money(c.remainingCents)} remaining` : "Paid off. Regular pay resumes."}</strong></p>)}</section>;
}

function LifeEventWheel({ classId, students, onApplied }: { classId: string; students: any[]; onApplied: () => void }) {
  const [mode, setMode] = useState("life");
  const modeRef = useRef(mode); modeRef.current = mode;
  const [options, setOptions] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [studentId, setStudentId] = useState("");
  const [angle, setAngle] = useState(0);
  const angleRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [passingIndex, setPassingIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!classId) return;
    const r = await api<any>(`/api/teacher/life-events?classId=${encodeURIComponent(classId)}&mode=${mode}`, { cache: "no-store" });
    if (modeRef.current !== mode) return;
    setOptions(r.options); setEvents(r.events);
  }, [classId, mode]);
  useEffect(() => { setStudentId(""); setResult(null); setOptions([]); setEvents([]); setError(""); void load().catch((e: any) => setError(e.message)); }, [load]);
  useEffect(() => {
    if (!presenting) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) setPresenting(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKeyDown); };
  }, [presenting, busy]);
  useEffect(() => () => { if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); void audioRef.current?.close(); }, []);

  const tick = () => {
    if (!soundOn || !audioRef.current) return;
    const context = audioRef.current;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(760, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(420, context.currentTime + .035);
    gain.gain.setValueAtTime(.045, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .045);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(); oscillator.stop(context.currentTime + .05);
  };
  const spin = async () => {
    if (!studentId || busy) return;
    setPresenting(true); setBusy(true); setError(""); setResult(null); setPassingIndex(null);
    if (soundOn) {
      try { audioRef.current ??= new AudioContext(); await audioRef.current.resume(); } catch { /* The visual spin still works when audio is unavailable. */ }
    }
    try {
      const r = await api<any>("/api/teacher/life-events/spin", { method: "POST", body: JSON.stringify({ classId, studentId, mode }) });
      // Old outcomes can be replayed without landing on an unrelated current wedge.
      if (r.event.index < 0 || r.event.index >= options.length) {
        setResult(r.event); setBusy(false); onApplied();
        void load().catch(() => setError("Result applied. Refresh to update recent spins."));
        return;
      }
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const target = ((-r.event.index * (360 / options.length) - angleRef.current) % 360 + 360) % 360 + (reducedMotion ? 0 : 2160);
      const startAngle = angleRef.current;
      const startTime = performance.now();
      let lastIndex = -1;
      let lastTick = 0;
      const animate = (now: number) => {
        const progress = reducedMotion ? 1 : Math.min(1, (now - startTime) / SPIN_DURATION);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = startAngle + target * eased;
        angleRef.current = current;
        setAngle(current);
        const index = ((Math.round(-current / (360 / options.length)) % options.length) + options.length) % options.length;
        if (index !== lastIndex) {
          lastIndex = index;
          setPassingIndex(index);
          if (now - lastTick > 55 && progress < 1) { tick(); lastTick = now; }
        }
        if (progress < 1) frameRef.current = requestAnimationFrame(animate);
        else { frameRef.current = null; setPassingIndex(null); setResult(r.event); setBusy(false); }
      };
      frameRef.current = requestAnimationFrame(animate);
      onApplied();
      void load().catch(() => setError("Result applied. Refresh the page to update the recent spins list."));
    } catch (e: any) { setError(e.message); setBusy(false); }
  };
  const selectedName = students.find((student) => student.id === studentId)?.name || "student";
  const today = new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" });
  const todayEvent = events.find((event) => event.userId === studentId && new Date(event.createdAt).toLocaleDateString("en-US", { timeZone: "America/New_York" }) === today);
  const resultCard = <div className={`life-event-result${result ? " is-revealed" : ""}`} aria-live="polite">{result ? <><span className="eyebrow">The wheel landed on</span><strong>{result.title}</strong><p>{result.description}</p>{result.newJobTitle && <p>New job: {result.newJobTitle} · {money(result.newPayCents)} per paycheck</p>}</> : <p>{busy ? "The wheel is spinning…" : "Choose a student and spin to reveal their life event."}</p>}</div>;
  return <section className="panel life-event-section" aria-label="Life event wheel">
    <div className="panel-heading"><div><div className="eyebrow">SimLife day</div><h2>{mode === "black_monday" ? "Black Monday" : "Weekly expense wheel"}</h2><p className="hint">{mode === "black_monday" ? "Choose a student for one of five equal-chance outcomes: a replacement job with fixed weekly pay, or keep their current job." : "Choose one student and spin. Eight everyday expenses and two small cash wins. Bills need to be paid from checking. One result per student per day."}</p></div></div>
    <div className="field wheel-mode"><label htmlFor="life-wheel-mode">Choose a wheel</label><select id="life-wheel-mode" value={mode} disabled={busy} onChange={e => { setMode(e.target.value); setAngle(0); angleRef.current = 0; }}><option value="black_monday">Black Monday · jobs only</option><option value="life">Weekly expenses</option></select><p className="small">{mode === "black_monday" ? "Five equally likely outcomes. Four replacement jobs with fixed weekly pay, or keep your job. No pay rankings. One Black Monday result per student per day." : "Ten equally likely results: eight bills ($25–$120) and two cash wins ($50–$75). Jobs stay the same."}</p></div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="life-event-layout">
      <WheelFace angle={angle} options={options} />
      <div className="life-event-controls">
        <div className="field"><label htmlFor="life-event-student">Student</label><select id="life-event-student" value={studentId} disabled={busy} onChange={(e) => { setStudentId(e.target.value); setResult(null); }}><option value="">Choose a student…</option>{students.map((student) => <option value={student.id} key={student.id}>{student.name}</option>)}</select></div>
        <div className="life-wheel-actions"><button className="ghost" disabled={options.length === 0} onClick={() => setPresenting(true)}>Present wheel</button><button disabled={!studentId || busy || options.length === 0} onClick={spin}>{busy ? "Spinning…" : todayEvent ? `Replay ${selectedName}'s spin` : `Spin for ${selectedName}`}</button></div>
        <p className="small">Students need an assigned job and paycheck before spinning. Bills arrive in their mailbox; nothing is withdrawn automatically.</p>
        {resultCard}
      </div>
    </div>
    {presenting && createPortal(<div className="life-wheel-stage" role="dialog" aria-modal="true" aria-label="Life event wheel presentation">
      <div className="life-wheel-stage-top"><span>SIMLIFE · CLASSROOM EVENT</span><button className="ghost" disabled={busy} onClick={() => setPresenting(false)} aria-label="Close presentation">Close ×</button></div>
      <div className="life-wheel-stage-content">
        <div className="life-wheel-stage-heading"><span className="eyebrow">{mode === "black_monday" ? "Black Monday" : "The wheel of life"}</span><h2>{studentId ? selectedName : "Who’s up next?"}</h2><p>{busy ? "Round and round…" : result ? "A new chapter begins." : "Choose a student, then give the wheel a spin."}</p></div>
        <WheelFace angle={angle} options={options} presenting />
        <div className="life-wheel-stage-bottom">
          {error && <div className="error" role="alert">{error}</div>}
          {busy ? <div className="life-wheel-passing" aria-hidden="true">{passingIndex === null ? "Here we go…" : `Passing: ${options[passingIndex]?.title || ""}`}</div> : result ? <>{resultCard}<button onClick={() => { setStudentId(""); setResult(null); }}>Next student</button></> : <>
            <div className="field"><label htmlFor="life-event-stage-student">Student</label><select id="life-event-stage-student" value={studentId} onChange={(e) => { setStudentId(e.target.value); setResult(null); }}><option value="">Choose a student…</option>{students.map((student) => <option value={student.id} key={student.id}>{student.name}</option>)}</select></div>
            <button disabled={!studentId || options.length === 0} onClick={spin}>{todayEvent ? "Replay today’s spin" : "Spin the wheel"}</button>
          </>}
          <button className="life-wheel-sound" disabled={busy} onClick={() => setSoundOn(!soundOn)} aria-pressed={soundOn}>{soundOn ? "Sound on ♪" : "Sound off"}</button>
        </div>
      </div>
    </div>, document.body)}
    {options.length > 0 && <details className="life-event-options"><summary>See the possible life events</summary><ol>{options.map((option) => <li key={option.key}><strong>{option.title}</strong> · {option.description}</li>)}</ol></details>}
    {events.length > 0 && <div className="life-event-history"><strong>Recent spins in this period</strong><div>{events.slice(0, 8).map((event) => <p className="small" key={event.id}>{students.find((student) => student.id === event.userId)?.name || "Student"} · {event.title} · {event.date}</p>)}</div></div>}
  </section>;
}

function TeacherBanking({ periodBar, classId, classes, onChanged, onOpenStudent }: {
  periodBar: React.ReactNode; classId: string; classes: any[]; onChanged: () => void; onOpenStudent: (id: string) => void;
}) {
  const [summary, setSummary] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [templates, setTemplates] = useState<any[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // Paycheck form
  const [payLabel, setPayLabel] = useState("Weekly paycheck");
  const [payDollars, setPayDollars] = useState("");
  const [payMode, setPayMode] = useState<"assigned" | "assigned_monthly" | "flat">("assigned");
  const [isPaycheck, setIsPaycheck] = useState(true);
  const [payPreview, setPayPreview] = useState<any>(null);
  const payBatch = useRef("");
  // Bill form
  const [billMode, setBillMode] = useState<"assigned_rent" | "assigned_car" | "flat">("assigned_rent");
  const [billTemplate, setBillTemplate] = useState("");
  const [billTitle, setBillTitle] = useState("Rent");
  const [billDollars, setBillDollars] = useState("");
  const [billFee, setBillFee] = useState("");
  const [billDue, setBillDue] = useState("");
  const [billSender, setBillSender] = useState("");
  const [billDocumentTitle, setBillDocumentTitle] = useState("");
  const [billDocumentBody, setBillDocumentBody] = useState("");
  const [billPreview, setBillPreview] = useState<any>(null);
  const billBatch = useRef("");
  // Per-student bill drafts (teacher reviews, then explicitly sends).
  const [billDrafts, setBillDrafts] = useState<any[]>([]);
  const [draftStudent, setDraftStudent] = useState("");
  const [draftTitle, setDraftTitle] = useState("Rent");
  const [draftDollars, setDraftDollars] = useState("");
  const [draftDue, setDraftDue] = useState(() => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
  // Template form
  const [tplTitle, setTplTitle] = useState("");
  const [tplDollars, setTplDollars] = useState("");
  const [tplFee, setTplFee] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplSender, setTplSender] = useState("");
  // Dispute inbox
  const [disputes, setDisputes] = useState<any[]>([]);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const resolveKeys = useRef<Record<string, string>>({});
  // Preloaded roster/onboarding
  const [onboardingProfiles, setOnboardingProfiles] = useState<any[]>([]);
  const [importSource, setImportSource] = useState("ClassBank migration");
  const [importCsv, setImportCsv] = useState("");
  const importKey = useRef(uid());
  const [profileAssignments, setProfileAssignments] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setErr("");
    try {
      const qs = classId ? `?classId=${classId}` : "";
      const [s, t, d, o, bd] = await Promise.all([
        api<{ students: any[] }>(`/api/teacher/bank${qs}`),
        api<{ templates: any[] }>("/api/teacher/bills/templates"),
        api<{ disputes: any[] }>(`/api/teacher/disputes${qs}`),
        api<{ profiles: any[] }>(`/api/teacher/onboarding${qs}`),
        classId ? api<{ drafts: any[] }>(`/api/teacher/bill-drafts?classId=${encodeURIComponent(classId)}`) : Promise.resolve({ drafts: [] }),
      ]);
      setSummary(s.students);
      setTemplates(t.templates);
      setDisputes(d.disputes);
      setOnboardingProfiles(o.profiles);
      setBillDrafts(bd.drafts);
      setLoaded(true);
    } catch (e: any) { setErr(e.message); }
  }, [classId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setChecked(new Set()); setPayPreview(null); setBillPreview(null); }, [classId]);

  const toggle = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const ids = [...checked];
  const allIds = summary.map((s: any) => s.id);
  const allChecked = summary.length > 0 && summary.every((s: any) => checked.has(s.id));
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set(allIds));

  const previewPay = async () => {
    setErr(""); setNotice("");
    try {
      const r = await api<any>("/api/teacher/income/preview", {
        method: "POST",
        body: JSON.stringify({ classId, studentIds: ids, label: payLabel, mode: payMode, isPaycheck, dollars: Number(payDollars) }),
      });
      payBatch.current = uid();
      setPayPreview(r);
    } catch (e: any) { setErr(e.message); }
  };
  const issuePay = async () => {
    if (!payPreview || busy) return;
    setBusy(true);
    try {
      const r = await api<any>("/api/teacher/income/issue", {
        method: "POST",
        body: JSON.stringify({ classId, studentIds: ids, label: payLabel, mode: payMode, isPaycheck, dollars: Number(payDollars), batchId: payBatch.current }),
      });
      setNotice(r.posted === 0 ? "That paycheck batch was already posted — no duplicate deposits were made." : `Issued ${money(r.totalCents)}: ${money(r.withheldCents)} repaid debt and ${money(r.depositedCents)} reached checking for ${r.posted} student${r.posted === 1 ? "" : "s"}.`);
      setPayPreview(null); setPayDollars("");
      await load(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const useTemplate = (id: string) => {
    setBillTemplate(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setBillMode("flat");
      setBillTitle(t.title);
      setBillDollars((t.amount_cents / 100).toFixed(2));
      setBillFee((t.late_fee_cents / 100).toFixed(2));
      setBillSender(t.sender || "");
      setBillDocumentTitle(t.document_title || t.title);
      setBillDocumentBody(t.document_body || t.description || "");
    }
  };

  const previewBill = async () => {
    setErr(""); setNotice("");
    try {
      const r = await api<any>("/api/teacher/bills/preview", {
        method: "POST",
        body: JSON.stringify({
          classId, studentIds: ids, templateId: billTemplate || undefined,
          title: billTitle, mode: billMode, dollars: Number(billDollars),
          lateFeeDollars: billFee === "" ? 0 : Number(billFee),
          dueAt: billDue ? `${billDue}T12:00:00Z` : "",
          sender: billSender, documentTitle: billDocumentTitle, documentBody: billDocumentBody,
        }),
      });
      billBatch.current = uid();
      setBillPreview(r);
    } catch (e: any) { setErr(e.message); }
  };
  const issueBill = async () => {
    if (!billPreview || busy) return;
    setBusy(true);
    try {
      const r = await api<any>("/api/teacher/bills/issue", {
        method: "POST",
        body: JSON.stringify({
          classId, studentIds: ids, templateId: billTemplate || undefined,
          title: billTitle, mode: billMode, dollars: Number(billDollars),
          lateFeeDollars: billFee === "" ? 0 : Number(billFee),
          dueAt: billDue ? `${billDue}T12:00:00Z` : "", batchId: billBatch.current,
          sender: billSender, documentTitle: billDocumentTitle, documentBody: billDocumentBody,
        }),
      });
      setNotice(`Issued “${billTitle}” to ${r.issued} student${r.issued === 1 ? "" : "s"} (${money(r.totalCents)} total). Students must pay from checking.`);
      setBillPreview(null); setBillTitle(""); setBillDollars(""); setBillFee(""); setBillDue(""); setBillTemplate(""); setBillSender(""); setBillDocumentTitle(""); setBillDocumentBody("");
      await load(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const createDraft = async () => {
    if (!classId || !draftStudent || !(Number(draftDollars) > 0) || !draftDue || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api("/api/teacher/bill-drafts", { method: "POST", body: JSON.stringify({
        classId, studentId: draftStudent, title: draftTitle, dollars: Number(draftDollars),
        dueAt: `${draftDue}T12:00:00Z`, sender: "SimLife Housing", documentTitle: `${draftTitle} statement`,
      }) });
      setNotice("Bill draft added. Review it below, then press Send when ready.");
      setDraftStudent(""); setDraftDollars(""); await load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const saveDraft = async (draft: any, send: boolean) => {
    if (busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api(`/api/teacher/bill-drafts/${draft.id}`, { method: "PUT", body: JSON.stringify({
        classId, studentId: draft.user_id, title: draft.title, dollars: Number(draft.dollars),
        lateFeeDollars: Number(draft.lateFeeDollars || 0), dueAt: `${draft.dueDate}T12:00:00Z`,
        sender: draft.sender, documentTitle: draft.documentTitle, documentBody: draft.documentBody,
      }) });
      if (send) {
        const result = await api<any>(`/api/teacher/bill-drafts/${draft.id}/send`, { method: "POST" });
        setNotice(result.deduped ? "That bill was already sent—no duplicate was created." : `Sent “${draft.title}” to the student's mailbox.`);
      } else setNotice("Bill draft saved.");
      await load(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const saveTemplate = async () => {
    setErr(""); setNotice("");
    try {
      await api("/api/teacher/bills/templates", {
        method: "POST",
        body: JSON.stringify({ title: tplTitle, dollars: Number(tplDollars), lateFeeDollars: tplFee === "" ? 0 : Number(tplFee), description: tplDesc, sender: tplSender, documentTitle: tplTitle, documentBody: tplDesc }),
      });
      setNotice(`Template “${tplTitle}” saved.`);
      setTplTitle(""); setTplDollars(""); setTplFee(""); setTplDesc(""); setTplSender("");
      const t = await api<{ templates: any[] }>("/api/teacher/bills/templates");
      setTemplates(t.templates);
    } catch (e: any) { setErr(e.message); }
  };

  const dueCount = summary.reduce((s, x) => s + Number(x.bills_due || 0), 0);
  const lateCount = summary.reduce((s, x) => s + Number(x.bills_late || 0), 0);
  const openDisputes = disputes.filter((d) => d.status === "open");
  const pendingProfiles = onboardingProfiles.filter((p) => p.status === "pending");

  const parseCsv = () => {
    const lines = importCsv.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) throw new Error("Paste a header row and at least one student row.");
    const split = (line: string) => {
      const cells: string[] = []; let cell = ""; let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"' && quoted && line[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = !quoted;
        else if (ch === "," && !quoted) { cells.push(cell.trim()); cell = ""; }
        else cell += ch;
      }
      cells.push(cell.trim()); return cells;
    };
    const headers = split(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const aliases: Record<string, string[]> = {
      fullName: ["name", "fullname", "student", "studentname"], jobTitle: ["job", "jobtitle"], jobPay: ["pay", "jobpay", "paycheck", "payperpaycheck"],
      checking: ["checking", "checkingbalance"], savings: ["savings", "savingsbalance"], brokerage: ["brokerage", "brokeragecash", "investment", "investmentcash"],
      carPayment: ["carpayment", "monthlycarpayment", "car"], rent: ["rent", "monthlyrent", "rentshare"],
      externalRef: ["studentid", "id", "externalref"],
    };
    const at = (cells: string[], key: string) => { const i = headers.findIndex((h) => aliases[key].includes(h)); return i < 0 ? "" : cells[i] || ""; };
    const cents = (v: string) => v.trim() === "" ? null : Math.round(Number(v.replace(/[$,]/g, "")) * 100);
    return lines.slice(1).map(split).map((cells) => ({
      fullName: at(cells, "fullName"), externalRef: at(cells, "externalRef") || null, jobTitle: at(cells, "jobTitle") || null,
      jobPayCents: cents(at(cells, "jobPay")), checkingCents: cents(at(cells, "checking")), savingsCents: cents(at(cells, "savings")),
      brokerageCents: cents(at(cells, "brokerage")), carPaymentCents: cents(at(cells, "carPayment")), rentCents: cents(at(cells, "rent")),
    }));
  };

  const importProfiles = async () => {
    if (!classId || busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      const rows = parseCsv();
      const r = await api<any>("/api/teacher/onboarding/import", { method: "POST", body: JSON.stringify({ classId, sourceLabel: importSource, importKey: importKey.current, rows }) });
      setNotice(`${r.deduped ? "Already imported" : "Imported"} ${r.count} preloaded student profile${r.count === 1 ? "" : "s"}.`);
      if (!r.deduped) importKey.current = uid();
      setImportCsv(""); await load();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const approveProfile = async (id: string) => {
    setBusy(true); setErr("");
    try { await api(`/api/teacher/onboarding/${id}/approve`, { method: "POST" }); setNotice("Profile correction approved and matched. No money was moved."); await load(); onChanged(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const assignProfile = async (id: string) => {
    const studentId = profileAssignments[id];
    if (!studentId || busy) return;
    setBusy(true); setErr("");
    try { await api(`/api/teacher/onboarding/${id}/assign`, { method: "POST", body: JSON.stringify({ studentId }) }); setNotice("Profile matched to the signed-in student. No money was moved."); await load(); onChanged(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const applyProfile = async (id: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    try { await api(`/api/teacher/onboarding/${id}/apply`, { method: "POST" }); setNotice("Approved job and opening balances posted with audit entries."); await load(); onChanged(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const resolve = async (d: any) => {
    if (busy) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      if (!resolveKeys.current[d.id]) resolveKeys.current[d.id] = uid();
      const r = await api<any>(`/api/teacher/disputes/${d.id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ resolution: replyText, idempotencyKey: resolveKeys.current[d.id] }),
      });
      setNotice(r.deduped ? "That answer was already recorded." : `Answered ${d.student_name}'s question about “${d.bill_title}.” The bill itself is unchanged.`);
      setReplyingId(null); setReplyText("");
      await load(); onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  if (!loaded) return <><div className="page-intro"><div><div className="eyebrow">Teacher desk</div><h2>Banking classroom</h2><p>Issue paychecks and bills, then watch students take responsibility for paying.</p></div></div>{periodBar}{err ? <div className="error" role="alert">{err}</div> : <LoadingState label="Loading class banking" kind="table" />}</>;

  return (
    <>
      <div className="page-intro">
        <div><div className="eyebrow">Teacher desk</div><h2>Banking classroom</h2><p>Issue paychecks and bills, then watch students take responsibility for paying.</p></div>
        <div className="teacher-summary"><strong>{summary.length}</strong><span>students · {dueCount} unpaid · {lateCount} late</span></div>
      </div>
      {periodBar}
      {err && <div className="error" role="alert">{err}</div>}
      {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}
      {!classId && <div className="notice">Choose a period above to issue paychecks or bills. Issuance is always scoped to one period.</div>}

      {classId && summary.some((s: any) => Number(s.garnishment_cents) > 0) && <div className="panel"><h2>Active wage claims</h2><p className="hint">Simplified classroom rule: paychecks repay these balances before reaching checking. Withholding stops when paid.</p>{summary.filter((s: any) => Number(s.garnishment_cents) > 0).map((s: any) => <p key={s.id}><strong>{s.name}</strong>: {money(s.garnishment_cents)} remaining</p>)}</div>}
      {classId && <LifeEventWheel key={classId} classId={classId} students={summary} onApplied={() => { void load(); onChanged(); }} />}
      {classId && <MonthlyBillingControls key={`monthly-billing:${classId}`} classId={classId} onChanged={load} />}
      {classId && <TeacherEducationControls key={`education:${classId}`} classId={classId} />}

      <div className="panel">
        <h2>Class accounts</h2>
        <p className="hint">Check students to target paychecks and bills. Unchecked students are skipped.</p>
        {checked.size > 0 && (
          <div className="row" style={{ marginBottom: 8, background: "#eef0ff", padding: 8, borderRadius: 10 }} role="toolbar" aria-label="Selected student actions">
            <span className="small"><strong>{checked.size} student{checked.size === 1 ? "" : "s"} selected</strong></span>
            <button style={{ background: "#dff2dc", borderColor: "#8fce8f", color: "#2c7a2f", borderRadius: 999, padding: "7px 13px" }} onClick={() => { setPayLabel("Bonus"); setIsPaycheck(false); setPayMode("flat"); setPayPreview(null); document.getElementById("send-paychecks")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Send bonuses</button>
            <button style={{ background: "#fbdcdc", borderColor: "#e88", color: "#b3261e", borderRadius: 999, padding: "7px 13px" }} onClick={() => { setBillMode("flat"); setBillTitle("Fine"); setBillPreview(null); document.getElementById("send-bills")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Send fines</button>
            <button style={{ background: "#dfe3ff", borderColor: "#8f9bf0", color: "#353dc6", borderRadius: 999, padding: "7px 13px" }} onClick={() => { setPayLabel("Weekly paycheck"); setIsPaycheck(true); setPayMode("assigned"); setPayPreview(null); document.getElementById("send-paychecks")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Send paychecks</button>
            <button style={{ background: "#fdf0c3", borderColor: "#e3c25a", color: "#8a6d00", borderRadius: 999, padding: "7px 13px" }} onClick={() => { setBillMode("assigned_rent"); setBillTitle("Rent"); setBillPreview(null); document.getElementById("send-bills")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Send expenses</button>
            <button className="ghost" onClick={() => setChecked(new Set())}>Clear</button>
          </div>
        )}
        <div className="table-wrap"><table>
          <thead><tr><th><input type="checkbox" aria-label="Check all students" checked={allChecked} onChange={toggleAll} style={{ width: 22, height: 22 }} /></th><th>Student</th><th>Checking</th><th>Savings</th><th>Brokerage</th><th>Bills due</th><th>Late</th></tr></thead>
          <tbody>
            {summary.map((s) => (
              <tr key={s.id} className="clickable-row" onClick={() => onOpenStudent(s.id)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${s.name}`} checked={checked.has(s.id)} onChange={() => toggle(s.id)} style={{ width: 22, height: 22, cursor: "pointer" }} /></td>
                <td><strong>{s.name}</strong><br /><span className="small">{s.class_name || "—"}</span></td>
                <td>{money(s.checking_cents)}</td>
                <td>{money(s.savings_cents)}</td>
                <td>{money(s.brokerage_cents)}</td>
                <td>{s.bills_due}</td>
                <td className={Number(s.bills_late) > 0 ? "down" : ""}>{s.bills_late}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="small">{checked.size} of {summary.length} selected</p>
      </div>

      <div className="panel onboarding-admin">
        <div className="panel-heading"><div><h2>First-login profiles</h2><p className="hint">Match identities first. Matching never moves money; use Post opening data only after you approve the migration amounts.</p></div><span className="portfolio-count">{pendingProfiles.length} need review</span></div>
        {classId ? <>
          <details>
            <summary>Import or paste a class CSV</summary>
            <p className="hint">Headers supported: Name, Job, Pay, Checking, Savings, Brokerage, Car Payment, Rent, Student ID. Blank cells stay blank.</p>
            <div className="field"><label>Source label</label><input value={importSource} onChange={(e) => setImportSource(e.target.value)} /></div>
            <div className="field" style={{ marginTop: 8 }}><label>CSV data</label><textarea rows={7} value={importCsv} onChange={(e) => setImportCsv(e.target.value)} placeholder={'Name,Job,Pay,Checking,Savings,Brokerage,Car Payment\nJordan Lee,Electrician,850,1200,300,500,275'} /></div>
            <div className="row" style={{ marginTop: 8 }}><button disabled={busy || importCsv.trim().split(/\r?\n/).length < 2} onClick={importProfiles}>Import preloaded profiles</button></div>
          </details>
          {onboardingProfiles.length === 0 ? <p className="small">No profiles imported for this class yet.</p> : <div className="table-wrap"><table>
            <thead><tr><th>Student</th><th>Job/pay</th><th>Opening balances</th><th>Car</th><th>Status</th><th /></tr></thead>
            <tbody>{onboardingProfiles.map((p) => { const proposed = p.proposed_json ? JSON.parse(p.proposed_json) : null; return <tr key={p.id}>
              <td><strong>{p.full_name}</strong><br /><span className="small">{p.source_label}</span></td>
              <td>{proposed?.jobTitle ?? p.job_title ?? "—"}<br /><span className="small">{(proposed?.jobPayCents ?? p.job_pay_cents) == null ? "pay blank" : money(proposed?.jobPayCents ?? p.job_pay_cents)}</span></td>
              <td className="small">C {((proposed?.checkingCents ?? p.checking_cents) == null) ? "—" : money(proposed?.checkingCents ?? p.checking_cents)} · S {((proposed?.savingsCents ?? p.savings_cents) == null) ? "—" : money(proposed?.savingsCents ?? p.savings_cents)} · I {((proposed?.brokerageCents ?? p.brokerage_cents) == null) ? "—" : money(proposed?.brokerageCents ?? p.brokerage_cents)}</td>
              <td>{(proposed?.carPaymentCents ?? p.car_payment_cents) == null ? "—" : money(proposed?.carPaymentCents ?? p.car_payment_cents)}</td>
              <td><span className={p.status === "claimed" || p.status === "matched" ? "badge-paid" : p.status === "pending" ? "badge-late" : "badge-due"}>{p.status === "claimed" ? "funded" : p.status}</span></td>
              <td>{p.status === "pending" && <button disabled={busy} onClick={() => approveProfile(p.id)}>Approve match</button>}{p.status === "matched" && <button disabled={busy} onClick={() => applyProfile(p.id)}>Post opening data</button>}{p.status === "unclaimed" && <div className="row"><select aria-label={`Connect ${p.full_name} to signed-in student`} value={profileAssignments[p.id] || ""} onChange={(e) => setProfileAssignments({ ...profileAssignments, [p.id]: e.target.value })}><option value="">Connect…</option>{summary.filter((s) => s.email).map((s) => <option value={s.id} key={s.id}>{s.name} · {s.email}</option>)}</select><button disabled={busy || !profileAssignments[p.id]} onClick={() => assignProfile(p.id)}>Match</button></div>}</td>
            </tr>; })}</tbody>
          </table></div>}
        </> : <p className="hint">Choose a class to import or review first-login profiles.</p>}
      </div>

      {classId && <div className="panel">
        <div className="panel-heading"><div><h2>Assigned bill drafts</h2><p className="hint">Drafts are invisible to students until you press Send. You can edit the student, amount, and due date first.</p></div><span className="portfolio-count">{billDrafts.filter((d) => d.status === "draft").length} ready</span></div>
        <div className="row">
          <div className="field grow"><label>Student</label><select value={draftStudent} onChange={(e) => setDraftStudent(e.target.value)}><option value="">Choose student…</option>{summary.filter((s) => s.email).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field grow"><label>Bill</label><input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} placeholder="Rent" /></div>
          <div className="field"><label>Dollars</label><input inputMode="decimal" value={draftDollars} onChange={(e) => setDraftDollars(e.target.value)} placeholder="800.00" /></div>
          <div className="field"><label>Due date</label><input type="date" value={draftDue} onChange={(e) => setDraftDue(e.target.value)} /></div>
          <button disabled={busy || !draftStudent || draftTitle.trim().length < 2 || !(Number(draftDollars) > 0) || !draftDue} onClick={createDraft}>Add draft</button>
        </div>
        {billDrafts.length === 0 ? <p className="small">No assigned bill drafts for this class.</p> : <div className="table-wrap"><table>
          <thead><tr><th>Student</th><th>Bill</th><th>Amount</th><th>Due</th><th>Status</th><th /></tr></thead>
          <tbody>{billDrafts.map((draft) => <BillDraftRow key={`${draft.id}:${draft.updated_at}`} draft={draft} students={summary.filter((s) => s.email)} busy={busy} onSubmit={saveDraft} />)}</tbody>
        </table></div>}
      </div>}

      <div className="panel">
        <div className="panel-heading"><div><h2>Student questions</h2><p className="hint">Bill questions from students{classId ? " in this class" : ""}. Answering never changes the bill — it only records your reply.</p></div><span className="portfolio-count">{openDisputes.length} open</span></div>
        {disputes.length === 0 && <p className="small">No questions yet. When a student questions a bill, it appears here.</p>}
        <div className="mailbox">
          {disputes.map((d) => (
            <div className="bill-card" key={d.id}>
              <div className="bill-top">
                <div><strong>{d.student_name}</strong> <span className="small">· {d.class_name || "no class"} · {d.bill_title} · {money(d.remaining_cents)} remaining · asked {new Date(d.created_at).toLocaleString()}</span></div>
                <span className={d.status === "open" ? "badge-due" : "badge-paid"}>{d.status === "open" ? "Open" : "Answered"}</span>
              </div>
              <p className="question-q"><strong>Student:</strong> {d.reason}</p>
              {d.status === "resolved" && <p className="question-a"><strong>Your answer{d.resolved_at ? ` · ${new Date(d.resolved_at).toLocaleDateString()}` : ""}:</strong> {d.resolution}</p>}
              {d.status === "open" && replyingId !== d.id && (
                <div className="row" style={{ marginTop: 8 }}><button className="ghost" onClick={() => { setReplyingId(d.id); setReplyText(""); }}>Reply and mark answered</button></div>
              )}
              {d.status === "open" && replyingId === d.id && (
                <div style={{ marginTop: 8 }}>
                  <div className="field"><label htmlFor={`reply-${d.id}`}>Your answer (the student sees this in the same letter)</label><textarea id={`reply-${d.id}`} rows={3} value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Explain the charge…" autoFocus /></div>
                  <div className="row" style={{ marginTop: 8 }}><button disabled={busy || replyText.trim().length < 2} onClick={() => resolve(d)}>Send answer</button><button className="ghost" onClick={() => { setReplyingId(null); setReplyText(""); }}>Leave open</button></div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {classId && (
        <div className="grid2">
          <div className="panel" id="send-paychecks">
            <h2>Send paychecks</h2>
            <p className="hint">Paychecks repay active wage claims first. Any remainder goes to checking.</p>
            <label className="small"><input type="checkbox" checked={isPaycheck} onChange={e => { setIsPaycheck(e.target.checked); setPayPreview(null); }} /> Apply wage garnishment (uncheck for a bonus or other deposit)</label>
            <div className="field"><label>Label</label><input value={payLabel} onChange={(e) => { setPayLabel(e.target.value); setPayPreview(null); }} placeholder="Weekly paycheck" /></div>
            <div className="field" style={{ marginTop: 8 }}><label>Pay source</label><select value={payMode} onChange={(e) => { setPayMode(e.target.value as any); setPayLabel(e.target.value === "assigned_monthly" ? "Monthly paycheck" : "Weekly paycheck"); setPayPreview(null); }}><option value="assigned">Each student's assigned weekly paycheck</option><option value="assigned_monthly">Each student's monthly pay (weekly × 52 ÷ 12)</option><option value="flat">One amount for everyone</option></select></div>
            {payMode === "flat" && <div className="field" style={{ marginTop: 8 }}><label>Dollars per student</label><input value={payDollars} onChange={(e) => { setPayDollars(e.target.value); setPayPreview(null); }} placeholder="1500.00" inputMode="decimal" /></div>}
            <div className="row" style={{ marginTop: 8 }}>
              <button disabled={(payMode === "flat" && !(Number(payDollars) > 0)) || checked.size === 0 || busy} onClick={previewPay}>Preview ({checked.size})</button>
            </div>
            {payPreview && (
              <div className="confirm">
                <p><strong>Confirm:</strong> post <strong>{money(payPreview.totalCents)}</strong> total to {payPreview.count} students labeled “{payLabel}”?</p>
                <p className="small">Debt repayment: <strong>{money(payPreview.withheldCents)}</strong>. To checking: <strong>{money(payPreview.depositedCents)}</strong>.</p>
                <p className="small">{payPreview.students.slice(0, 6).map((s: any) => `${s.name}: ${money(s.amountCents)} pay, ${money(s.withheldCents)} withheld, ${money(s.depositedCents)} deposited`).join(" · ")}{payPreview.count > 6 ? ` · +${payPreview.count - 6} more` : ""}</p>
                <div className="row"><button disabled={busy} onClick={issuePay}>Yes, post paychecks</button><button className="ghost" onClick={() => setPayPreview(null)}>Cancel</button></div>
              </div>
            )}
          </div>

          <div className="panel" id="send-bills">
            <h2>Send bills</h2>
            <p className="hint">Bills arrive in each student's mailbox. Students pay from checking — nothing is taken automatically. Use each student's assigned rent or car payment, or enter one flat amount.</p>
            <div className="field"><label>Bill source</label><select value={billMode} onChange={(e) => {
              const next = e.target.value as "assigned_rent" | "assigned_car" | "flat";
              setBillMode(next); setBillPreview(null); setBillTemplate("");
              setBillTitle(next === "assigned_rent" ? "Rent" : next === "assigned_car" ? "Car Payment" : "");
              setBillDocumentTitle(next === "assigned_rent" ? "Your Rent is Due" : next === "assigned_car" ? "Your Car Payment is Due" : "");
              setBillDocumentBody("");
            }}><option value="assigned_rent">Each student's assigned rent</option><option value="assigned_car">Each student's assigned car payment</option><option value="flat">One amount for everyone</option></select></div>
            <div className="field"><label>From template (optional)</label>
              <select value={billTemplate} onChange={(e) => useTemplate(e.target.value)}>
                <option value="">Custom bill…</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.title} — {money(t.amount_cents)}</option>)}
              </select>
            </div>
            <div className="field" style={{ marginTop: 8 }}><label>Title</label><input value={billTitle} onChange={(e) => { setBillTitle(e.target.value); setBillPreview(null); }} placeholder="Electric bill" /></div>
            <div className="row" style={{ marginTop: 8 }}>
              <div className="field grow"><label>Sender shown in mailbox</label><input value={billSender} onChange={(e) => { setBillSender(e.target.value); setBillPreview(null); }} placeholder="City Utilities" /></div>
              <div className="field grow"><label>Letter heading</label><input value={billDocumentTitle} onChange={(e) => { setBillDocumentTitle(e.target.value); setBillPreview(null); }} placeholder="Your monthly utility statement" /></div>
            </div>
            <div className="field" style={{ marginTop: 8 }}><label>Letter or statement text</label><textarea rows={4} value={billDocumentBody} onChange={(e) => { setBillDocumentBody(e.target.value); setBillPreview(null); }} placeholder="Service period, charges, contract terms, or other correspondence students should review…" /></div>
            <div className="row" style={{ marginTop: 8 }}>
              {billMode === "flat" && <div className="field"><label>Dollars</label><input value={billDollars} onChange={(e) => { setBillDollars(e.target.value); setBillPreview(null); }} placeholder="80.00" inputMode="decimal" /></div>}
              <div className="field"><label>Late fee ($)</label><input value={billFee} onChange={(e) => { setBillFee(e.target.value); setBillPreview(null); }} placeholder="15.00" inputMode="decimal" /></div>
              <div className="field"><label>Due date</label><input type="date" value={billDue} onChange={(e) => { setBillDue(e.target.value); setBillPreview(null); }} /></div>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button disabled={(billMode === "flat" && !(Number(billDollars) > 0)) || !billDue || checked.size === 0 || busy} onClick={previewBill}>Preview ({checked.size})</button>
            </div>
            {billPreview && (
              <div className="confirm">
                {billPreview.mode && billPreview.mode !== "flat" ? (
                  <><p><strong>Confirm:</strong> issue “{billPreview.title}” at each student's assigned {billPreview.mode === "assigned_rent" ? "rent" : "car payment"} ({money(billPreview.totalCents)} total to {billPreview.count} students), due {new Date(billPreview.dueAt).toLocaleDateString()}{billPreview.lateFeeCents > 0 ? `, ${money(billPreview.lateFeeCents)} late fee` : ""}?</p>
                  <p className="small">{billPreview.students.slice(0, 6).map((s: any) => `${s.name}: ${money(s.amountCents)} pay, ${money(s.withheldCents)} withheld, ${money(s.depositedCents)} deposited`).join(" · ")}{billPreview.count > 6 ? ` · +${billPreview.count - 6} more` : ""}</p></>
                ) : (
                  <p><strong>Confirm:</strong> issue “{billPreview.title}” ({money(billPreview.perStudentCents)} × {billPreview.count} students = {money(billPreview.totalCents)}), due {new Date(billPreview.dueAt).toLocaleDateString()}{billPreview.lateFeeCents > 0 ? `, ${money(billPreview.lateFeeCents)} late fee` : ""}?</p>
                )}
                <div className="row"><button disabled={busy} onClick={issueBill}>Yes, issue bills</button><button className="ghost" onClick={() => setBillPreview(null)}>Cancel</button></div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="panel">
        <h2>Bill templates</h2>
        <p className="hint">Reusable bills (rent, utilities, insurance). Issue them from “Send bills”.</p>
        <div className="row">
          <div className="field grow"><label>Title</label><input value={tplTitle} onChange={(e) => setTplTitle(e.target.value)} placeholder="Monthly rent share" /></div>
          <div className="field grow"><label>Sender</label><input value={tplSender} onChange={(e) => setTplSender(e.target.value)} placeholder="Oakwood Apartments" /></div>
          <div className="field"><label>Dollars</label><input value={tplDollars} onChange={(e) => setTplDollars(e.target.value)} placeholder="600.00" inputMode="decimal" /></div>
          <div className="field"><label>Late fee ($)</label><input value={tplFee} onChange={(e) => setTplFee(e.target.value)} placeholder="25.00" inputMode="decimal" /></div>
        </div>
        <div className="field" style={{ marginTop: 8 }}><label>Reusable letter text (optional)</label><textarea rows={3} value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Describe the charge, billing period, and any information the student should review." /></div>
        <div className="row" style={{ marginTop: 8 }}><button disabled={!(tplTitle.trim().length >= 2) || !(Number(tplDollars) > 0)} onClick={saveTemplate}>Save template</button></div>
        {templates.length > 0 && (
          <table style={{ marginTop: 8 }}><tbody>
            {templates.map((t) => (
              <tr key={t.id}><td><strong>{t.title}</strong></td><td>{money(t.amount_cents)}</td><td className="small">late fee {money(t.late_fee_cents)}</td></tr>
            ))}
          </tbody></table>
        )}
      </div>
    </>
  );
}

// ---------------- class: sector sort ----------------
//
// Placement is CLICK-TO-PLACE, not drag and drop. Students are on Chromebooks
// and phones, where HTML5 drag events are unreliable and inaccessible to
// keyboard and screen-reader users. Pick a ticker, pick a bucket. Less code,
// works everywhere, and is undoable.

// Shared frame for module cards; each activity has its own illustration.
function ModuleCover({ moduleNumber, kindLabel, submitted, art }: {
  moduleNumber?: number; kindLabel: string; submitted?: boolean; art: "overdrafts" | "payments_credit" | "bank_statement" | "sort" | "portfolio" | "etf" | "college" | "costs" | "education" | "bonds" | "checkup" | "basics" | "practice" | "direct_deposit";
}) {
  return (
    <div className={`module-cover${art === "etf" ? " module-cover-etf" : ""}`}>
      <span className="module-kind">{moduleNumber ? `Module ${moduleNumber} · ${kindLabel}` : kindLabel}</span>
      {submitted && <span className="module-complete">Submitted ✓</span>}
      <div className="module-cover-art" aria-hidden="true">
        {art === "direct_deposit" || art === "bank_statement" || art === "payments_credit" || art === "overdrafts" ? <img src={`/module-art/${art}.svg`} alt="" /> : art === "basics" ? <img src="/module-art/banking-basics.svg" alt="" /> : art === "checkup" ? <img src="/module-art/financial-checkup.svg" alt="" /> : art === "bonds" ? <img src="/module-art/bonds.svg" alt="" /> : art === "education" ? <img src="/module-art/education-decision.svg" alt="" /> : art === "costs" ? <img src="/module-art/college-costs.svg" alt="" /> : art === "college" ? <img src="/module-art/college-paths.svg" alt="" /> : art === "etf" ? <img src="/module-art/two-etf-goals.svg" alt="" /> : art === "sort" ? (
          <svg viewBox="0 0 280 132" fill="none">
            <circle cx="140" cy="32" r="18" fill="#f4e7c4" stroke="#585a3a" strokeWidth="3" />
            <text x="140" y="39" textAnchor="middle" fontSize="20" fill="#585a3a" style={{ fontFamily: "var(--serif)", fontWeight: 600 }}>$</text>
            <path d="M140 54v14m0 0-5-5m5 5 5-5" stroke="#585a3a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="48" y="74" width="52" height="50" rx="10" fill="#eeefe5" stroke="#585a3a" strokeWidth="2.5" />
            <rect x="114" y="74" width="52" height="50" rx="10" fill="#f4e7c4" stroke="#585a3a" strokeWidth="2.5" />
            <rect x="180" y="74" width="52" height="50" rx="10" fill="#f5e9e6" stroke="#585a3a" strokeWidth="2.5" />
            <circle cx="74" cy="99" r="7" stroke="#585a3a" strokeWidth="2.5" />
            <path d="M140 92l8 14h-16z" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <rect x="200" y="92" width="14" height="14" rx="2" stroke="#585a3a" strokeWidth="2.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 280 132" fill="none">
            <path d="M140 66 140 16A50 50 0 0 1 187.55 50.55Z" fill="#f4e7c4" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M140 66 187.55 50.55A50 50 0 0 1 169.39 106.45Z" fill="#eeefe5" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M140 66 169.39 106.45A50 50 0 0 1 110.61 106.45Z" fill="#f5e9e6" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M140 66 110.61 106.45A50 50 0 0 1 92.45 50.55Z" fill="#e3e8d4" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M140 66 92.45 50.55A50 50 0 0 1 140 16Z" fill="#e8dfc8" stroke="#585a3a" strokeWidth="2.5" strokeLinejoin="round" />
            <circle cx="196" cy="98" r="16" fill="#f4e7c4" stroke="#585a3a" strokeWidth="3" />
            <text x="196" y="104" textAnchor="middle" fontSize="17" fill="#585a3a" style={{ fontFamily: "var(--serif)", fontWeight: 600 }}>$</text>
            <circle cx="140" cy="66" r="6" fill="#fffefb" stroke="#585a3a" strokeWidth="2.5" />
          </svg>
        )}
      </div>
    </div>
  );
}

// Shared chrome for every Class-tab detail page: back link, mono eyebrow with
// the stable module number, serif title, one-line description. Module 1 (sort)
// and Module 2 (mission) read as one product because they share this header.
function ModuleHead({ moduleNumber, kind, title, detail, onBack }: {
  moduleNumber?: number; kind: string; title?: string; detail?: React.ReactNode; onBack: () => void;
}) {
  return (
    <header className="module-head">
      <button className="class-back" onClick={onBack}>← Modules</button>
      {title && <>
        <div className="eyebrow">{moduleNumber ? `Module ${moduleNumber} · ${kind}` : kind}</div>
        <h2>{title}</h2>
        {detail && <p className="module-detail">{detail}</p>}
      </>}
    </header>
  );
}

function ClassSection({ onOpenInvesting, onCareerChanged }: { onOpenInvesting: () => void; onCareerChanged: () => void }) {
  const [activities, setActivities] = useState<any[] | null>(null);
  const [posts, setPosts] = useState<any[] | null>(null);
  const [open, setOpen] = useState<{ kind: "sort" | "mission" | "etf" | "college" | "costs" | "education" | "bonds" | "checkup" | "basics" | "practice" | "direct_deposit"; id: string; moduleNumber?: number } | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const [activityResult, postResult] = await Promise.all([
        api<any>("/api/class/activities"), api<any>("/api/class/posts"),
      ]);
      setActivities(activityResult.activities); setPosts(postResult.posts);
    }
    catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const close = useCallback(() => { setOpen(null); void load(); }, [load]);
  if (open?.kind === "sort") return <SortActivity id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;
  if (open?.kind === "mission") return <PortfolioMission id={open.id} moduleNumber={open.moduleNumber} onBack={close} onOpenInvesting={onOpenInvesting} />;
  if (open?.kind === "etf") return <EtfMission id={open.id} moduleNumber={open.moduleNumber} onBack={close} onOpenInvesting={onOpenInvesting} />;
  if (open?.kind === "practice") return <BankingPractice key={open.id} id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;
  if (open?.kind === "basics") return <BankingBasics key={open.id} id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;
  if (open?.kind === "checkup") return <FinancialCheckup key={open.id} id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;
  if (open?.kind === "bonds") return <BondAssignment id={open.id} moduleNumber={open.moduleNumber} onBack={close} onOpenInvesting={onOpenInvesting} />;

  if (open?.kind === "education") return <EducationAssignment id={open.id} moduleNumber={open.moduleNumber} onBack={close} onApplied={onCareerChanged} />;
  if (open?.kind === "costs") return <CollegeCostsAssignment id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;
  if (open?.kind === "college") return <CollegeAssignment id={open.id} moduleNumber={open.moduleNumber} onBack={close} />;

  const announcements = posts?.filter((post) => post.kind === "announcement") ?? [];
  const missions = posts?.filter((post) => post.kind === "portfolio_mission") ?? [];
  const etfMissions = posts?.filter((post) => post.kind === "etf_mission") ?? [];
  const practicePosts=posts?.filter(post=>post.kind === "banking_practice")??[];
  const basicsPosts = posts?.filter(post => post.kind === "banking_basics") ?? [];
  const checkupPosts = posts?.filter(post => post.kind === "financial_checkup") ?? [];
  const bondMissions = posts?.filter((post) => post.kind === "bond_mission") ?? [];
  const collegePosts = posts?.filter(post => post.kind === "college_pathways") ?? [];
  const modules = [
    ...practicePosts.map(post=>({kind:"practice" as const,moduleNumber:post.moduleNumber,createdAt:post.createdAt,data:post})),
    ...basicsPosts.map(post => ({kind:"basics" as const,moduleNumber:post.moduleNumber,createdAt:post.createdAt,data:post})),
    ...checkupPosts.map(post => ({kind:"checkup" as const,moduleNumber:post.moduleNumber,createdAt:post.createdAt,data:post})),
    ...collegePosts.map(post => ({ kind: "college" as const, moduleNumber: post.moduleNumber, createdAt: post.createdAt, data: post })),
    ...missions.map((post) => ({ kind: "mission" as const, moduleNumber: post.moduleNumber, createdAt: post.createdAt, data: post })),
    ...etfMissions.map((post) => ({ kind: "etf" as const, moduleNumber: post.moduleNumber, createdAt: post.createdAt, data: post })),
    ...bondMissions.map((post) => ({ kind: "bonds" as const, moduleNumber: post.moduleNumber, createdAt: post.createdAt, data: post })),
    ...(activities ?? []).map((activity) => ({ kind: "sort" as const, moduleNumber: activity.moduleNumber, createdAt: activity.createdAt, data: activity })),
  ].sort((a, b) => Number(a.moduleNumber || 999) - Number(b.moduleNumber || 999) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const empty = activities?.length === 0 && posts?.length === 0;

  return (
    <div className="class-section">
      <div className="page-intro">
        <div>
          <div className="eyebrow">Class</div>
          <h2>Your class assignments</h2>
          <p>Browse your assignments below. Open a module to continue your saved work.</p>
        </div>
      </div>
      {err && <div className="error" role="alert">{err}</div>}
      {(activities === null || posts === null) && !err && <LoadingState label="Loading class modules" kind="modules" />}
      {announcements.length > 0 && <section className="class-announcements" aria-label="Announcements">
        <div className="section-kicker">From your teacher</div>
        {announcements.map((post) => <article className="class-announcement" key={post.id}><span aria-hidden="true">✦</span><div><strong>{post.title}</strong><p>{post.body}</p></div></article>)}
      </section>}
      {empty && (
        <div className="panel"><p className="hint">Nothing posted yet. Check back after class.</p></div>
      )}
      {activities !== null && posts !== null && (["banking", "investing", "college"] as const).map(route => {
        const visibleModules = modules.filter(m => route === "banking" ? ["checkup","basics","practice"].includes(m.kind) : route === "college" ? m.kind === "college" : m.kind !== "college" && m.kind !== "checkup" && m.kind !== "basics" && m.kind !== "practice");
        if (!visibleModules.length) return null;
        return <section className="class-module-section" key={route} aria-label={route === "banking" ? "Banking" : route === "college" ? "Is College Right for Me?" : "Investing"}>
          <div className="class-module-section-heading"><span className="eyebrow">{route === "banking" ? "Your money" : route === "college" ? "Education & career" : "Portfolio & markets"}</span><h3>{route === "banking" ? "Banking" : route === "college" ? "Is College Right for Me?" : "Investing"}</h3><p>{route === "banking" ? "Review your account and practice everyday money skills." : route === "college" ? "Research the options. Compare their financial and academic trade-offs." : "Learn about stocks, ETFs, interest rates and bonds through your own portfolio."}</p></div>
      <div className="module-grid">
        {visibleModules.map((module) => module.kind === "practice" ? (()=>{const post=module.data;return <button key={`post:${post.id}`} className="module-card" onClick={()=>setOpen({kind:"practice",id:post.id,moduleNumber:post.moduleNumber})}><ModuleCover moduleNumber={post.moduleNumber} kindLabel="Banking practice" submitted={!!post.submittedAt} art={post.spec?.practice==="overdrafts"?"overdrafts":post.spec?.practice==="payments_credit"?"payments_credit":post.spec?.practice==="bank_statement"?"bank_statement":"direct_deposit"}/><div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p><span className={post.submittedAt?"badge-paid":"badge-due"}>{post.submittedAt?"Submitted":post.hasDraft?"Draft saved":"Practice activity"}</span></div></button>;})() : module.kind === "basics" ? (() => {const post=module.data;return <button key={`post:${post.id}`} className="module-card" onClick={()=>setOpen({kind:"basics",id:post.id,moduleNumber:post.moduleNumber})}><ModuleCover moduleNumber={post.moduleNumber} kindLabel="Banking basics" submitted={!!post.submittedAt} art="basics"/><div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p><span className={post.submittedAt?"badge-paid":"badge-due"}>{post.submittedAt?"Submitted":post.hasDraft?"Draft saved":"5 quick questions"}</span></div></button>;})() : module.kind === "checkup" ? (() => {const post=module.data;return <button key={`post:${post.id}`} className="module-card" onClick={()=>setOpen({kind:"checkup",id:post.id,moduleNumber:post.moduleNumber})}><ModuleCover moduleNumber={post.moduleNumber} kindLabel="Financial checkup" submitted={!!post.submittedAt} art="checkup"/><div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p><span className={post.submittedAt?"badge-paid":"badge-due"}>{post.submittedAt?"Submitted":post.hasDraft?"Draft saved":"5 short questions"}</span></div></button>;})() : module.kind === "college" ? (() => { const post = module.data; return <button key={`post:${post.id}`} className="module-card" onClick={() => setOpen({ kind: post.spec?.responseVersion === 4 ? "education" : post.spec?.responseVersion === 3 ? "costs" : "college", id: post.id, moduleNumber: post.moduleNumber })}>
          <ModuleCover moduleNumber={post.moduleNumber} kindLabel="College & career" submitted={!!post.submittedAt} art={post.spec?.responseVersion === 4 ? "education" : post.spec?.responseVersion === 3 ? "costs" : "college"} />
          <div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p><span className={post.submittedAt ? "badge-paid" : "badge-due"}>{post.submittedAt ? "Submitted" : post.hasDraft ? "Draft saved" : post.hasEarlierSubmission ? "Earlier work saved · revised assignment" : "Not started"}</span></div>
        </button>; })() : module.kind === "bonds" ? (() => { const post = module.data; return <button key={`post:${post.id}`} className="module-card" onClick={()=>setOpen({kind:"bonds",id:post.id,moduleNumber:post.moduleNumber})}>
          <ModuleCover moduleNumber={post.moduleNumber} kindLabel="Interest & bonds" submitted={!!post.submittedAt} art="bonds" />
          <div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p><div className="module-progress-line"><span>5 quick questions</span><span>{post.mission?.bonds.length??0} bond ETFs held</span></div><span className={post.submittedAt?"badge-paid":"badge-due"}>{post.submittedAt?"Submitted":post.hasDraft?"Draft saved":"Not submitted"}</span></div>
        </button>; })() : module.kind === "etf" ? (() => { const post = module.data; const m = post.mission;
          const status = post.submittedAt ? "Submitted" : m.met ? "Ready to submit" : m.etfs.length ? "In progress" : "Not started";
          return <button key={`post:${post.id}`} className="module-card" onClick={() => setOpen({ kind: "etf", id: post.id, moduleNumber: post.moduleNumber })}>
            <ModuleCover moduleNumber={post.moduleNumber} kindLabel="ETF mission" submitted={!!post.submittedAt} art="etf" />
            <div className="module-card-body"><h3>{post.title}</h3><p>{post.summary}</p>
              <div className="module-progress-line"><span>{Math.min(m.qualifyingEtfs.length, 2)}/2 ETFs held</span><span>{m.etfs.length} ETFs total</span></div>
              <span className={status === "Submitted" ? "badge-paid" : status === "Ready to submit" ? "badge-ready" : "badge-due"}>{status}</span>
            </div>
          </button>;
        })() : module.kind === "mission" ? (() => { const post = module.data; const m = post.mission;
          const status = post.submittedAt ? "Submitted" : m.met ? "Ready to submit" : m.counts.companies === 0 ? "Not started" : "In progress";
          return (
          <button key={`post:${post.id}`} className="module-card" onClick={() => setOpen({ kind: "mission", id: post.id, moduleNumber: post.moduleNumber })}>
            <ModuleCover moduleNumber={post.moduleNumber} kindLabel="Portfolio mission" submitted={!!post.submittedAt} art="portfolio" />
            <div className="module-card-body">
              <h3>{post.title}</h3><p>{post.summary}</p>
              <div className="module-progress-line">
                <span>{m.counts.companies}/{m.targets.minCompanies} companies</span>
                <span>{m.counts.sectors}/{m.targets.minSectors} sectors</span>
              </div>
              <span className={status === "Submitted" ? "badge-paid" : status === "Ready to submit" ? "badge-ready" : "badge-due"}>{status}</span>
            </div>
          </button>
        ); })() : (() => { const a = module.data; return (
          <button key={`sort:${a.id}`} className="module-card" onClick={() => setOpen({ kind: "sort", id: a.id, moduleNumber: a.moduleNumber })}>
            <ModuleCover moduleNumber={a.moduleNumber} kindLabel="Sector practice" submitted={a.attempts > 0} art="sort" />
            <div className="module-card-body">
              <h3>{a.title}</h3><p>Sort every ticker into the sector its business belongs to.</p>
              <div className="module-progress-line">
                <span>{a.tokenCount} companies</span>
                <span>{a.bucketCount} sectors</span>
              </div>
              {a.attempts === 0
                ? (a.hasDraft
                  ? <span className="badge-due">Draft saved</span>
                  : <span className="badge-due">Not started</span>)
                : <span className="badge-paid">Submitted</span>}
            </div>
          </button>
          ); })())}
      </div></section>;
      })}
    </div>
  );
}

const COLLEGE_PATH_FIELDS = [
  ["name", "Path name", "Example: community college, then transfer"],
  ["goal", "Career or opportunity", "What could this path lead to?"],
  ["training", "Education or training", "What qualification, program, or training would you need?"],
  ["advantages", "Two advantages for you", "Consider your interests, opportunities, flexibility, and support."],
  ["drawbacks", "Two costs or drawbacks", "Consider money, time, location, or things you would give up."],
  ["questions", "What you still need to know", "What would you need to find out before choosing this path?"],
] as const;
function CollegeResponseReview({ response }: { response: any }) {
  if (response.version === 4) return <div className="college-response-review"><p><strong>Chosen path:</strong> {EDUCATION_PATHS.find(p => p.id === response.routeId)?.title || "Not chosen"}</p><p><strong>Reason:</strong> {response.reason || "No answer yet"}</p></div>;
  if (response.version === 3) return <CollegeCostsReview response={response} />;
  if (response.version === 2) return <CollegeResearchReview response={response} />;
  return <div className="college-response-review"><div className="college-review-paths">{(response.paths || []).map((path: any, index: number) => <div key={index}><h4>Path {index === 0 ? "A" : "B"}: {path.name}</h4>{COLLEGE_PATH_FIELDS.slice(1).map(([key, label]) => <p key={key}><strong>{label}:</strong> {path[key]}</p>)}</div>)}</div><p><strong>Leaning:</strong> {response.leaning === "undecided" ? "Still exploring" : `Path ${response.leaning}`}. {response.reason}</p><p><strong>This week’s next step:</strong> {response.nextStep}</p></div>;
}
function CollegeResearchReview({ response }: { response: any }) {
  return <div className="college-response-review">{COLLEGE_ROUTES.map((route, index) => { const answer = response.routes?.[index]; if (!answer) return null;
    return <section className="college-review-route" key={route.id}><h4>{route.title} · {collegeInstitution(answer, index)}</h4>
      {COLLEGE_RESEARCH_TOPICS.map(topic => <p key={topic.id}><strong>{topic.title}:</strong> {answer.research?.[topic.id]?.program} — {answer.research?.[topic.id]?.figure}<br />{answer.research?.[topic.id]?.source}</p>)}
      <div className="college-review-paths">{answer.programs?.filter((program: any) => Object.values(program).some(value => typeof value === "string" && value.trim())).map((program: any, i: number) => <div key={i}><h4>{i === 0 ? "Financially promising" : "Financially challenging"}</h4>{COLLEGE_PROGRAM_FIELDS.map(([key, label]) => <p key={key}><strong>{label}:</strong> {program[key]}</p>)}</div>)}</div>
    </section>;
  })}<h4>Two paths that fit me</h4><p>{response.reflection}</p>{response.previousWork && <details><summary>Earlier worksheet answers</summary><CollegeResponseReview response={response.previousWork} /></details>}</div>;
}
function CollegeExplorer({ response }: { response: any }) {
  const choices = COLLEGE_ROUTES.flatMap((route, i) => COLLEGE_RESEARCH_TOPICS.map(topic => ({ id: `${i}:${topic.id}`, route: route.title, topic: topic.title, answer: response.routes[i].research[topic.id] })));
  const [left, setLeft] = useState("0:highPay");
  const [right, setRight] = useState("1:highPay");
  return <section className="panel college-explorer"><span className="eyebrow">Unlocked after submission</span><h3>Explore your researched paths</h3><p>Put two of your submitted findings side by side. These figures come from your research; check that they describe comparable workers and employment measures.</p>
    <div className="college-explorer-selects">{[[left, setLeft], [right, setRight]].map(([value, setter], i) => <div className="field" key={i}><label htmlFor={`explorer-${i}`}>Compare option {i === 0 ? "A" : "B"}</label><select id={`explorer-${i}`} value={value as string} onChange={e => (setter as (value: string) => void)(e.target.value)}>{choices.map(choice => <option key={choice.id} value={choice.id}>{choice.route} · {choice.topic} · {choice.answer.program}</option>)}</select></div>)}</div>
    <div className="college-program-grid">{[left, right].map((value, i) => { const choice = choices.find(c => c.id === value)!; return <article className="college-program-card" key={i}><span className="eyebrow">Option {i === 0 ? "A" : "B"} · {choice.route}</span><h4>{choice.answer.program}</h4><p><strong>{choice.topic}:</strong> {choice.answer.figure}</p><p><strong>Sources:</strong> {choice.answer.source}</p></article>; })}</div>
    <p className="small">Compare earning potential and employment prospects separately, then consider which paths fit your interests and strengths.</p>
  </section>;
}
function CollegeCostsReview({ response }: { response: CollegeCostsResponse }) {
  return <div className="college-response-review">{COLLEGE_ROUTES.map((route, index) => {
    const answer = response.routes[index];
    if (!answer) return null;
    return <section className="college-review-route" key={route.id}><h4>{route.title} · {collegeInstitution(answer, index)}</h4>
      {COLLEGE_COST_FIELDS.map(([key, label]) => <p key={key}><strong>{label}:</strong> {answer[key]}</p>)}<p><strong>Source:</strong> {answer.source}</p>
    </section>;
  })}<h4>What did you learn about the cost of education after high school?</h4><p>{response.reflection}</p></div>;
}
function CollegeCostsAssignment({ id, moduleNumber, onBack }: { id: string; moduleNumber?: number; onBack: () => void }) {
  const [post, setPost] = useState<any>(null);
  const [response, setResponse] = useState<CollegeCostsResponse>(emptyCollegeCosts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const confirmation = useRef(uid());
  const draftKey = useRef("");
  const autosave = useModuleDraft<any>(`/api/class/posts/${id}/draft`);
  useEffect(() => {
    let alive = true;
    api<any>(`/api/class/posts/${id}`).then(data => {
      if (!alive) return;
      draftKey.current = `simlife-college-costs:${data.studentId}:${id}`;
      const latest = data.draft && (!data.submission || data.draft.updatedAt > data.submission.createdAt) ? data.draft : null;
      let saved = latest?.response ?? data.submission?.response ?? data.initialResponse ?? emptyCollegeCosts();
      try {
        const local = JSON.parse(localStorage.getItem(draftKey.current) || "null");
        if (local?.response?.version === 3 && local.updatedAt > (latest?.updatedAt || data.submission?.createdAt || "")) saved = local.response;
      } catch { /* The account draft remains available. */ }
      setResponse(autosave.restore(data.studentId, saved, latest?.updatedAt || data.submission?.createdAt || "")); setPost(data); setSubmittedAt(data.submission?.createdAt ?? null);
    }).catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id]);
  const update = (next: CollegeCostsResponse) => {
    setResponse(next); confirmation.current = uid();
    setNotice(""); autosave.change(next);
    try { localStorage.setItem(draftKey.current, JSON.stringify({ response: next, updatedAt: new Date().toISOString() })); }
    catch { /* Account autosave remains available. */ }
  };
  const changeRoute = (index: number, next: CostRoute) => update({ ...response, routes: response.routes.map((route, i) => i === index ? next : route) });
  const save = async (submit: boolean) => {
    setBusy(true); setError("");
    try {
      await autosave.beforeSubmit();
      const result = await api<any>(`/api/class/posts/${id}/${submit ? "submit" : "draft"}`, { method: submit ? "POST" : "PUT", body: JSON.stringify({ response, idempotencyKey: confirmation.current }) });
      if (submit) {
        autosave.submitted(); setSubmittedAt(result.submittedAt); setNotice("Your school-cost research is submitted.");
        try { localStorage.removeItem(draftKey.current); } catch { /* Already saved to the account. */ }
      } else setNotice("Draft saved to your account.");
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  if (!post) return <div className="class-section"><ModuleHead kind="College & career" onBack={onBack} />{error ? <div className="error" role="alert">{error}</div> : <LoadingState label="Loading school-cost assignment" kind="detail" />}</div>;
  return <div className="class-section college-assignment college-costs-assignment" onBlurCapture={() => void autosave.flush()}>
    <ModuleHead moduleNumber={moduleNumber} kind="Is College Right for Me?" title={post.title} detail={post.summary} onBack={onBack} />
    <section className="panel college-brief"><div><span className="eyebrow">Your task</span><h3>Visit the website. Find the yearly cost.</h3>
      <p>Your school choices carry over from the last assignment. You can change them below.</p>
      <ol><li>Open the school’s cost-of-attendance page.</li><li>Copy the three yearly figures and the source link.</li><li>Explain what you learned about the cost.</li></ol>
      <p className="small">Use Georgia resident/in-state prices where available. Use the same living arrangement across schools where possible. Use one academic year, not one semester, and the latest year listed.</p>
    </div><img src="/module-art/college-costs.svg" alt="" /></section>
    {submittedAt && <div className="notice">Submitted {new Date(submittedAt).toLocaleString()}. You can update your answers and submit again.</div>}
    {COLLEGE_ROUTES.map((route, index) => { const answer = response.routes[index]; return <section className="panel college-cost-school" key={route.id} aria-labelledby={`cost-title-${route.id}`}>
      <div className="college-cost-heading"><span className="college-route-number">{index + 1}</span><div><span className="eyebrow">{route.title}</span><h3 id={`cost-title-${route.id}`}>{collegeInstitution(answer, index) || "Choose your school"}</h3></div><span className={collegeCostRouteDone(answer) ? "badge-paid" : "badge-due"}>{collegeCostRouteDone(answer) ? "Complete" : "To do"}</span></div>
      <div className="college-cost-school-choice"><div className="field"><label htmlFor={`cost-school-${route.id}`}>School</label><select id={`cost-school-${route.id}`} value={answer.institution} disabled={busy} onChange={e => changeRoute(index, { ...answer, institution: e.target.value })}><option value="default">{route.institution}</option><option value="other">Other — choose my own school</option></select></div>
      {answer.institution === "other" && <div className="field"><label htmlFor={`cost-other-${route.id}`}>School name</label><input id={`cost-other-${route.id}`} value={answer.otherInstitution} maxLength={6000} disabled={busy} onChange={e => changeRoute(index, { ...answer, otherInstitution: e.target.value })} /></div>}</div>
      <p className="college-cost-link"><a href={answer.institution === "default" ? COLLEGE_COST_LINKS[index] : `https://www.google.com/search?q=${encodeURIComponent(`${answer.otherInstitution} official cost of attendance`)}`} target="_blank" rel="noreferrer">{answer.institution === "default" ? "Find school costs" : "Search for your school’s cost page"} ↗</a></p>
      {answer.institution === "default" && <p className="college-field-hint">{index === 1 ? "Choose the Perimeter College figures, not the Atlanta campus." : index === 3 ? "Look under Price of Attendance for the catalog or program cost sheets. Use a full-year estimate." : "Look for the published Cost of Attendance table."}</p>}
      <div className="college-cost-figures">{COLLEGE_COST_FIELDS.map(([key, label]) => <div className="field" key={key}><label htmlFor={`cost-${route.id}-${key}`}>{label}</label><div className="college-dollar-input"><span aria-hidden="true">$</span><input id={`cost-${route.id}-${key}`} inputMode="decimal" placeholder="0.00" value={answer[key]} disabled={busy} onChange={e => changeRoute(index, { ...answer, [key]: e.target.value })} /></div></div>)}</div>
      <p className="college-field-hint">Other expenses = books, supplies, housing, food, transportation, and personal expenses from the school’s estimate. If only tuition and total are listed, subtract tuition and fees from the total. You do not need to research living expenses separately.</p>
      <div className="field college-cost-source"><label htmlFor={`cost-source-${route.id}`}>Source link</label><input id={`cost-source-${route.id}`} type="url" placeholder="https://…" value={answer.source} maxLength={6000} disabled={busy} onChange={e => changeRoute(index, { ...answer, source: e.target.value })} /></div>
    </section>; })}
    <section className="panel college-next-step"><span className="eyebrow">One last question</span><h3>What did you learn?</h3><div className="field"><label htmlFor="cost-reflection">What did you learn about the cost of education after high school?</label><textarea id="cost-reflection" rows={3} maxLength={6000} value={response.reflection} disabled={busy} onChange={e => update({ ...response, reflection: e.target.value })} /></div></section>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="module-action-bar college-action-bar"><div><strong>{response.routes.filter(collegeCostRouteDone).length}/4 schools completed · {response.reflection.trim() ? "Reflection added" : "Reflection to do"}</strong><p role="status">{autosave.status || notice || "Your work saves automatically. Submit when you’re finished."}</p></div><div className="row"><button className="ghost" disabled={busy} onClick={() => save(false)}>Save draft</button><button disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : submittedAt ? "Submit updated answers" : "Submit research"}</button></div></div>
  </div>;
}

function CollegeAssignment({ id, moduleNumber, onBack }: { id: string; moduleNumber?: number; onBack: () => void }) {
  const [post, setPost] = useState<any>(null);
  const [response, setResponse] = useState<CollegeResearchResponse>(emptyCollegeResearch);
  const [submittedWork, setSubmittedWork] = useState<any>(null);
  const [earlierWork, setEarlierWork] = useState<any>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const confirmation = useRef(uid());
  const draftKey = useRef("");
  const autosave = useModuleDraft<any>(`/api/class/posts/${id}/draft`);
  useEffect(() => {
    let alive = true;
    api<any>(`/api/class/posts/${id}`).then(data => {
      if (!alive) return;
      draftKey.current = `simlife-college:v2:${data.studentId}:${id}`;
      const previous = data.draft?.response?.version !== 2 && data.draft?.response || data.submission?.response?.version !== 2 && data.submission?.response || null;
      let saved = data.draft?.response?.version === 2 ? data.draft.response : data.submission?.response?.version === 2 ? data.submission.response : { ...emptyCollegeResearch(), ...(previous ? { previousWork: previous } : {}) };
      try {
        const local = JSON.parse(localStorage.getItem(draftKey.current) || "null");
        if (local?.response?.version === 2 && local.updatedAt > (data.draft?.updatedAt || data.submission?.createdAt || "")) saved = local.response;
        if (!previous) { const old = JSON.parse(localStorage.getItem(`simlife-college:${data.studentId}:${id}`) || "null"); if (old?.response?.paths) { saved = { ...saved, previousWork: old.response }; setEarlierWork(old.response); } }
      } catch { /* Account drafts remain available without device storage. */ }
      setEarlierWork(previous || saved.previousWork || null);
      setPost(data); setResponse(autosave.restore(data.studentId, saved, data.draft?.updatedAt || data.submission?.createdAt || ""));
      if (data.submission?.response?.version === 2) { setSubmittedAt(data.submission.createdAt); setSubmittedWork(data.submission.response); }
      if (data.draft?.response?.version === 2) setNotice("Your saved research draft is ready to continue.");
    }).catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [id]);
  const update = (next: CollegeResearchResponse) => {
    setResponse(next); setNotice(""); autosave.change(next); confirmation.current = uid();
    try { localStorage.setItem(draftKey.current, JSON.stringify({ response: next, updatedAt: new Date().toISOString() })); }
    catch { /* Account autosave remains available. */ }
  };
  const changeRoute = (index: number, next: RouteAnswer) => update({ ...response, routes: response.routes.map((route, i) => i === index ? next : route) });
  const save = async (submit: boolean) => {
    setBusy(true); setError("");
    try {
      await autosave.beforeSubmit();
      const result = await api<any>(`/api/class/posts/${id}/${submit ? "submit" : "draft"}`, { method: submit ? "POST" : "PUT", body: JSON.stringify({ response, idempotencyKey: confirmation.current }) });
      if (submit) { autosave.submitted(); setSubmittedAt(result.submittedAt); setSubmittedWork(response); try { localStorage.removeItem(draftKey.current); } catch { /* Already saved on server. */ } setNotice("Research submitted. Your comparison explorer is now unlocked below."); }
      else setNotice("Draft saved to your account. Continue on another device whenever you need.");
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  if (!post) return <div className="class-section"><ModuleHead kind="College & career" onBack={onBack} />{error ? <div className="error" role="alert">{error}</div> : <LoadingState label="Loading college assignment" kind="detail" />}</div>;
  return <div className="class-section college-assignment" onBlurCapture={() => void autosave.flush()}>
    <ModuleHead moduleNumber={moduleNumber} kind="Is College Right for Me?" title={post.title} detail={post.summary} onBack={onBack} />
    <section className="panel college-brief"><div><span className="eyebrow">Research first</span><h3>Four routes. One research task.</h3><ol><li>Use independent sources to research higher and lower pay and stronger and weaker employment prospects within each route.</li><li>Record the major, program, or career, a published figure, what it measures, and the source.</li><li>Explain two paths that make financial and academic sense for you.</li></ol><p className="small">A lower-paying career can still make sense for you. Consider earning potential, employment prospects, and personal fit together.</p></div><img src="/module-art/college-paths.svg" alt="" /></section>
    <section className="panel college-research-guide"><h3>Where to research</h3><p><a href="https://www.newyorkfed.org/research/college-labor-market" target="_blank" rel="noreferrer">New York Fed: bachelor’s majors</a> · <a href="https://www.bls.gov/ooh/" target="_blank" rel="noreferrer">BLS: occupations, pay, training & job outlook</a> · <a href="https://collegescorecard.ed.gov/" target="_blank" rel="noreferrer">College Scorecard: schools & program outcomes</a></p><p className="small">Starting pay, early-career pay, and overall median pay describe different workers. Job growth, unemployment, and placement are different measures; identify which you use. If a figure is unavailable, document what you checked and use the closest relevant career evidence.</p></section>
    {earlierWork && <details className="panel college-earlier-work"><summary>Your earlier worksheet answers are preserved</summary><p>This assignment has been revised. Complete the four-route research below; you can still refer to your earlier answers.</p><CollegeResponseReview response={earlierWork} /></details>}
    {submittedAt && <div className="notice">Research submitted {new Date(submittedAt).toLocaleString()}. You can revise and resubmit. The explorer uses your last submitted answers.</div>}
    {COLLEGE_ROUTES.map((route, index) => { const answer = response.routes[index]; const ready = collegeRouteDone(answer); return <details className="panel college-route-worksheet" key={route.id} open={index === 0 ? true : undefined}>
      <summary><span className="college-route-number">{index + 1}</span><span><strong>{route.title}</strong><small>{collegeInstitution(answer, index) || "Choose an institution"}</small></span><span className={ready ? "badge-paid" : "badge-due"}>{ready ? "Complete" : "Research"}</span></summary>
      <div className="college-route-content"><p>{route.hint}</p><div className="field"><label htmlFor={`school-${route.id}`}>Institution to investigate</label><select id={`school-${route.id}`} value={answer.institution} disabled={busy} onChange={e => changeRoute(index, { ...answer, institution: e.target.value })}><option value="default">{route.institution}</option><option value="other">Other — choose my own institution</option></select></div>
      {answer.institution === "other" ? <div className="field college-other-school"><label htmlFor={`other-${route.id}`}>Name of your institution</label><input id={`other-${route.id}`} value={answer.otherInstitution} maxLength={6000} disabled={busy} onChange={e => changeRoute(index, { ...answer, otherInstitution: e.target.value })} /></div> : <p><a href={route.url} target="_blank" rel="noreferrer">Visit {route.institution} ↗</a></p>}
      <div className="college-stage-heading"><span className="eyebrow">Independent research</span><h3>What do the broader outcomes show?</h3><p>Compare programs or careers within this route. Your examples do not have to be offered at the selected school. Aim for the highest/lowest outcomes you can support with your sources.</p></div>
      {COLLEGE_RESEARCH_TOPICS.map(topic => <div className="college-research-item" key={topic.id}><h4>{topic.title}</h4><p className="small">{topic.hint}</p><div className="college-research-fields">{([["program", "Major / program / career"], ["figure", "Published figure & what it measures"], ["source", "Independent source link(s)"]] as const).map(([key, label]) => <div className="field" key={key}><label htmlFor={`${route.id}-${topic.id}-${key}`}>{label}</label><textarea id={`${route.id}-${topic.id}-${key}`} rows={3} maxLength={6000} disabled={busy} value={answer.research[topic.id][key]} onChange={e => changeRoute(index, { ...answer, research: { ...answer.research, [topic.id]: { ...answer.research[topic.id], [key]: e.target.value } } })} /></div>)}</div></div>)}
      </div></details>; })}
    <section className="panel college-next-step"><span className="eyebrow">Final reflection</span><h3>Two paths that fit you</h3><div className="field"><label htmlFor="college-reflection">Describe two specific paths that make financial and academic sense for you.</label><p className="college-field-hint">Use your research to compare earning potential, employment prospects, and fit with your interests and strengths. Explain why you would consider each.</p><textarea id="college-reflection" rows={6} maxLength={6000} disabled={busy} value={response.reflection} onChange={e => update({ ...response, reflection: e.target.value })} /></div></section>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="module-action-bar college-action-bar"><div><strong>{response.routes.filter(collegeRouteDone).length}/4 routes researched · {response.reflection.trim() ? "Reflection added" : "Reflection to do"}</strong><p role="status">{autosave.status || notice || "Your work saves automatically. Submit to unlock the comparison explorer."}</p></div><div className="row"><button className="ghost" disabled={busy} onClick={() => save(false)}>Save draft</button><button disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : submittedAt ? "Submit updated research" : "Submit research"}</button></div></div>
    {submittedWork ? <CollegeExplorer response={submittedWork} /> : <section className="panel college-explorer-lock"><span className="eyebrow">Your next step</span><h3>Comparison explorer</h3><p>Complete and submit your research to unlock a tool for comparing the programs you found.</p></section>}
  </div>;
}

function LeaderboardSection() {
  const [boardState, setBoardState] = useState<{ key: string; data: any } | null>(null);
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const boardCache = useRef(new Map<string, any>());
  const [sort, setSort] = useState<"percent" | "stable" | "gross">("percent");
  const [period, setPeriod] = useState<"3" | "4">("3");
  const key = `${period}:${sort}`;
  const board = boardState?.key === key ? boardState.data : boardCache.current.get(key) ?? null;
  const err = errorState?.key === key ? errorState.message : "";
  // Server-side ordering is the source of truth for each view.
  useEffect(() => {
    let cancelled = false;
    let retry: number | undefined;
    const load = () => api<any>(`/api/class/leaderboard?period=${period}&sort=${sort}`, { cache: "no-store" })
      .then((result) => {
        if (cancelled) return;
        // Saved standings are useful immediately. Background quote refreshes
        // must not hide them behind a three-second polling cycle.
        boardCache.current.set(key, result);
        setBoardState({ key, data: result });
        setPendingKey(result.refreshing ? key : null);
        setErrorState(null);
        if (result.refreshing) retry = window.setTimeout(load, 3000);
      })
      .catch((e: any) => { if (!cancelled) setErrorState({ key, message: e.message }); });
    void load();
    return () => { cancelled = true; window.clearTimeout(retry); };
  }, [period, sort, key]);
  return (
    <div className="leaderboard-section">
      <div className="page-intro">
        <div>
          <div className="eyebrow">Class</div>
          <h2>Leaderboard</h2>
          <p>Compare portfolio returns, sectors, and concentration across 3rd and 4th period.</p>
        </div>
      </div>
      <div className="pills leaderboard-periods" role="group" aria-label="Choose a period">
        <button className={`pill${period === "3" ? " active" : ""}`} aria-pressed={period === "3"} onClick={() => setPeriod("3")}>3rd Period</button>
        <button className={`pill${period === "4" ? " active" : ""}`} aria-pressed={period === "4"} onClick={() => setPeriod("4")}>4th Period</button>
      </div>
      <Leaderboard board={board} err={err} sort={sort} onSort={setSort} refreshing={pendingKey === key} />
    </div>
  );
}

// Quiet table, percent
// only, sectors and largest position beside the return so concentration is
// visible at a glance (LEADERBOARD_PLAN.md §4). Stable gains is a filter+sort:
// only students up at least the bar with enough history, steadiest first —
// an empty answer is fine and says so without drama.
function Leaderboard({ board, err, sort, onSort, refreshing }: {
  board: any | null; err: string;
  sort: "percent" | "stable" | "gross"; onSort: (s: "percent" | "stable" | "gross") => void; refreshing: boolean;
}) {
  const fmtBp = (bp: number) => `${bp >= 0 ? "+" : "-"}${(Math.abs(bp) / 100).toFixed(2)}%`;
  const barPct = board ? (board.stableMinReturnBp / 100).toFixed(2) : "1.50";
  const leaders = (board?.entries ?? []).slice(0, 3);
  const gross=sort==='gross';
  const resultValue=(entry:any)=>gross?Number(entry.gainCents||0):entry.returnBp;
  const resultText=(entry:any)=>gross?`${entry.gainCents>0?'+':''}${money(entry.gainCents)}`:fmtBp(entry.returnBp);
  return (
    <section className="class-leaderboard" aria-label="Leaderboard">
      <div className="leaderboard-hero">
        <div className="leaderboard-hero-copy">
          <span className="eyebrow">The market board</span>
          <h3>{gross ? "Most money made" : sort === "stable" ? "Steady hands." : "Who’s climbing?"}</h3>
          <p>{gross ? "Dollars earned since a fresh starting point, including gains and losses on sold investments." : sort === "stable" ? "Students with consistent gains rise here." : "Ranked by portfolio return, with sectors and concentration in view."}</p>
        </div>
        <div className="leaderboard-hero-stat"><strong>{board?.entries.length ?? "—"}</strong><span>{sort === "stable" ? "qualifying investors" : "investors ranked"}</span></div>
        <div className="leaderboard-hero-stat"><strong>{board?.asOfDate ? board.asOfDate.slice(5) : "—"}</strong><span>latest snapshot</span></div>
      </div>
      {(leaders.length > 0 || (!board && !err)) && <div className="leaderboard-podium" aria-label="Top investors">
        {leaders.map((entry: any, index: number) => <div className={`leaderboard-podium-card place-${index + 1}`} key={`${entry.name}:${index}`}>
          <span className="leaderboard-place">{["①", "②", "③"][index]} · {index === 0 ? "Top investor" : `Place ${index + 1}`}</span>
          <strong>{entry.name}{entry.self ? " (you)" : ""}</strong>
          <span className={`leaderboard-podium-return ${resultValue(entry) >= 0 ? "up" : "down"}`}>{resultText(entry)}</span>
          <small>{entry.sectorsHeld ?? "—"} sectors · {entry.holdingsCount} holdings</small>
        </div>)}
        {!board && !err && <div className="leaderboard-podium-card loading-podium"><Skeleton className="skeleton-label" /><Skeleton className="skeleton-title" /><Skeleton className="skeleton-value" /><Skeleton className="skeleton-line short" /></div>}
      </div>}
      {gross?<div className="gross-gain-note"><strong>{board?.startsAt?`Fresh round opened ${new Date(board.startsAt).toLocaleDateString('en-US',{timeZone:'America/New_York',month:'long',day:'numeric',year:'numeric'})}`:'Preparing a fresh starting point'}</strong><p>Each student starts at $0 from their first refreshed portfolio valuation in this round. Deposits, paycheck transfers and withdrawals do not count as profit. Selling keeps any gain or loss in your score. Earlier investment results stay on the percentage boards.</p><p className="small">Dollar gains reward money earned; students investing different amounts can have different opportunities to earn. Your account balance and starting balance are not shown.</p></div>:<p className="hint">Returns include gains and losses from investments you have sold, plus changes in current holdings and brokerage cash. Green current holdings do not erase earlier losses. The percentage adjusts for deposits and withdrawals, so it can differ from your dollar gain divided by total deposits.</p>}
      <div className="leaderboard-status">
        {(board?.refreshing || refreshing) && <p className="leaderboard-updating" role="status"><span className="status-dot" /> Updating with current portfolio prices…</p>}
        {board?.refreshError && <p className="hint">{board.refreshError}</p>}
      </div>
      <div className="leaderboard-head">
        <div className="pills" role="group" aria-label="Sort the leaderboard">
          <button className={`pill${sort === "percent" ? " active" : ""}`} aria-pressed={sort === "percent"} onClick={() => onSort("percent")}>Percent gain</button>
          <button className={`pill${sort === "stable" ? " active" : ""}`} aria-pressed={sort === "stable"} onClick={() => onSort("stable")}>Stable gains</button>
          <button className={`pill${gross ? " active" : ""}`} aria-pressed={gross} onClick={() => onSort("gross")}>Gross Gain</button>
        </div>
        {board?.asOfDate && <span className="small">As of {board.asOfDate}</span>}
      </div>
      {err && <div className="error" role="alert">{err}</div>}
      {!board && !err && <LoadingState label="Loading period standings" kind="table" />}
      {board && !board.asOfDate && !board.refreshing && (
        <div className="panel"><p className="hint" style={{ margin: 0 }}>{gross?"The fresh round is waiting for a fully priced portfolio refresh. Everyone begins at $0 when their starting valuation is captured.":"No standings yet. Check back when current prices are available."}</p></div>
      )}
      {board?.asOfDate && sort === "stable" && (
        <p className="hint">At least +{barPct}% across 5 snapshot days, 3 sectors, and no stock above 40% of invested holdings. Steadiest daily path first.</p>
      )}
      {board?.asOfDate && sort === "stable" && board.entries.length === 0 && (
        <div className="panel"><p className="hint" style={{ margin: 0 }}>Nobody meets all the Stable gains criteria yet. Check the return, snapshot days, sectors, and largest position above.</p></div>
      )}
      {board?.asOfDate && board.entries.length > 0 && (
        <div className="table-wrap">
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>#</th><th>Student</th><th>{gross?"Gross Gain ($)":"Return"}</th>
                {sort === "stable" && <th>Volatility</th>}
                <th>Sectors</th><th title="Share of invested holdings in the largest stock">Largest position</th><th>Holdings</th>
              </tr>
            </thead>
            <tbody>
              {board.entries.map((e: any, i: number) => (
                <tr key={`${e.name}:${i}`} className={e.self ? "is-self" : undefined}>
                  <td><span className={`leaderboard-rank rank-${Math.min(i + 1, 3)}`}>{i + 1}</span></td>
                  <td>{e.name}{e.self ? " (you)" : ""}</td>
                  <td className={`lb-return ${resultValue(e) >= 0 ? "up" : "down"}`}>{resultText(e)}</td>
                  {sort === "stable" && <td>{e.volBp == null ? "—" : `±${(e.volBp / 100).toFixed(2)}%/day`}</td>}
                  <td>{e.sectorsHeld ?? "—"}</td>
                  <td>{e.topPositionBp == null ? "—" : `${Math.round(e.topPositionBp / 100)}%`}</td>
                  <td>{e.holdingsCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Module 2 — portfolio mission, checked against current holdings only.
//
// The old page showed the whole assignment at once: a hero, three big steps,
// a form full of empty dropdowns, and a cryptic evidence sidebar — a wall that
// overwhelmed even the teacher. The rethought page answers one question at a
// time: (1) what is the assignment, (2) where do I stand against its goals,
// checked live against my real portfolio, (3) write it up once the evidence is
// there. The write-up is LOCKED until every goal is met, so nobody faces four
// empty textboxes before they have done the trading that makes them answerable.
interface EtfDirectoryFund { ticker: string; name: string; breadth: string; what: string }

function EtfDirectory({ onOpenInvesting }: { onOpenInvesting: () => void }) {
  const [funds, setFunds] = useState<EtfDirectoryFund[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || funds) return;
    let cancelled = false;
    setError("");
    api<{ funds: EtfDirectoryFund[] }>("/api/etfs").then((result) => {
      if (!cancelled) setFunds(result.funds);
    }).catch((e: any) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [open, funds, attempt]);
  const groups = [
    { title: "Broad market", breadth: "BROAD" },
    { title: "Growth, dividends, and other tilts", breadth: "TILTED" },
    { title: "Sector funds", breadth: "SECTOR" },
    { title: "Single asset and leveraged funds", breadth: "SINGLE_ASSET" },
  ];
  return <details className="panel etf-directory" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><span><strong>Explore ETFs on SimLife</strong><small>Browse tickers, fund names, and what they cover</small></span><span className="etf-directory-chevron" aria-hidden="true">⌄</span></summary>
    <div className="etf-directory-content">
      <p className="hint">Use a ticker below in Investing to look up the fund and buy it. Bitcoin and Ethereum funds count toward this module’s two-ETF goal. Gold and leveraged single-company funds do not.</p>
      <button className="ghost" onClick={onOpenInvesting}>Open Investing →</button>
      {error ? <div className="error" role="alert">{error} <button className="ghost" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div> : !funds ? <LoadingState label="Loading available ETFs" kind="cards" /> : groups.map((group) => {
        const items = funds.filter((fund) => fund.breadth === group.breadth);
        return items.length > 0 && <section className="etf-directory-group" key={group.breadth} aria-label={group.title}>
          <h4>{group.title}<span>{items.length} funds</span></h4>
          <ul>{items.map((fund) => <li key={fund.ticker} className={fund.ticker === "XLE" ? "etf-directory-energy" : undefined}>
            <div className="etf-directory-fund-head"><strong>{fund.ticker}</strong>{fund.ticker === "XLE" && <span className="sector-chip now">Energy</span>}</div>
            <span className="etf-directory-fund-name">{fund.name}</span><p>{fund.what}</p>
          </li>)}</ul>
        </section>;
      })}
    </div>
  </details>;
}

function PortfolioMission({ id, moduleNumber, onBack, onOpenInvesting }: {
  id: string; moduleNumber?: number; onBack: () => void; onOpenInvesting: () => void;
}) {
  const [post, setPost] = useState<any>(null);
  const [picks, setPicks] = useState([{ ticker: "", thesis: "" }, { ticker: "", thesis: "" }, { ticker: "", thesis: "" }]);
  const [reflection, setReflection] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState("");
  const key = useRef(uid());
  const hydrated = useRef(false);
  const autosave = useModuleDraft<any>(`/api/class/posts/${id}/draft`);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (opts?.silent) setRefreshing(true);
    try {
      const result = await api<any>(`/api/class/posts/${id}`, { cache: "no-store" });
      setPost(result);
      // Hydrate the form from the stored write-up once. A silent refresh while
      // the student is typing must never overwrite what they are working on.
      if (!hydrated.current) {
        const latest = result.draft && (!result.submission || result.draft.updatedAt > result.submission.createdAt) ? result.draft : null;
        const saved = autosave.restore(result.studentId, latest?.response ?? result.submission?.response ?? { picks: [{ ticker: "", thesis: "" }, { ticker: "", thesis: "" }, { ticker: "", thesis: "" }], reflection: "" }, latest?.updatedAt || result.submission?.createdAt || "");
        setPicks(saved.picks); setReflection(saved.reflection);
      }
      hydrated.current = true;
    } catch (e: any) { if (!opts?.silent) setErr(e.message); }
    finally { setRefreshing(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  // Trading happens in another section or tab — re-check evidence when the
  // student comes back, so goals tick over without a manual reload.
  useEffect(() => {
    const onFocus = () => { if (!busy) void load({ silent: true }); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load, busy]);

  if (err && !post) return <div className="class-section"><ModuleHead kind="Portfolio mission" onBack={onBack} /><div className="error" role="alert">{err}</div></div>;
  if (!post) return <div className="class-section"><ModuleHead kind="Portfolio mission" onBack={onBack} /><LoadingState label="Loading portfolio mission" kind="detail" /></div>;

  const mission = post.mission;
  const t = mission.targets;
  const options = mission.companies.map((holding: any) => holding.ticker) as string[];
  const updatePick = (index: number, changes: any) => { const next = picks.map((pick, i) => i === index ? { ...pick, ...changes } : pick); setPicks(next); autosave.change({ picks: next, reflection }); };

  // Both goals use the live portfolio, regardless of earlier trades.
  const goals = [
    {
      done: mission.checks.companies,
      label: `Hold ${t.minCompanies} companies`,
      detail: mission.checks.companies
        ? `${mission.counts.companies} of ${t.minCompanies} held.`
        : `${mission.counts.companies} of ${t.minCompanies} held — buy ${t.minCompanies - mission.counts.companies} more individual companies.`,
    },
    {
      done: mission.checks.sectors,
      label: `Cover ${t.minSectors} sectors`,
      detail: mission.checks.sectors
        ? `${mission.counts.sectors} of ${t.minSectors} sectors represented — one bad year in one industry can no longer take the whole account.`
        : `${mission.counts.sectors} of ${t.minSectors} sectors. Look at which industries you already own, then buy where you have a gap.`,
    },
  ];
  const progress = (
    Math.min(1, mission.counts.companies / t.minCompanies) +
    Math.min(1, mission.counts.sectors / t.minSectors)
  ) / 2;

  const submitted = !!post.submission;
  const chosen = picks.map((pick) => pick.ticker.trim().toUpperCase()).filter(Boolean);

  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await autosave.beforeSubmit();
      await api(`/api/class/posts/${id}/submit`, { method: "POST", body: JSON.stringify({ response: { picks, reflection }, idempotencyKey: key.current }) });
      autosave.submitted();
      key.current = uid();   // a fresh key so a resubmit is its own submission
      hydrated.current = false;
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="class-section module-page" onBlurCapture={() => void autosave.flush()}>
      <ModuleHead moduleNumber={moduleNumber} kind="Portfolio mission" title={post.title} detail={post.summary} onBack={onBack} />
      <p className="module-autosave" role="status">{autosave.status || "Your work saves automatically."}</p>
      {err && <div className="error" role="alert">{err}</div>}
      {submitted && (
        <div className="notice" role="status" aria-live="polite">
          <strong>Submitted ✓ · {new Date(post.submission.createdAt).toLocaleString()}</strong>{" "}
          Your teacher received a snapshot of your holdings plus your write-up. You can keep editing and update it if you change your mind.
        </div>
      )}

      <section className="panel">
        <div className="section-kicker">The assignment</div>
        <p className="mission-brief-body">{post.body}</p>
        <div className="mission-holdings" aria-label="Current stock holdings and sectors">
          <strong>Stocks you hold now · {mission.counts.companies}</strong>
          <p className="small">These are the stocks counted toward your goals. A sector counts once even when several stocks share it.</p>
          {mission.companies.length ? (
            <div className="mission-holdings-list">
              {mission.companies.map((holding: any) => (
                <div className="mission-holding" key={holding.ticker}>
                  <strong>{holding.ticker}</strong>
                  <span>{holding.sector}</span>
                </div>
              ))}
            </div>
          ) : <p className="small">No individual company stocks held yet.</p>}
          {mission.uncounted?.length > 0 && (
            <p className="small mission-uncounted">Also held but not counted: {mission.uncounted.map((holding: any) => `${holding.ticker} (${holding.reason})`).join(", ")}. Ask your teacher if a stock needs sector data.</p>
          )}
        </div>
      </section>

      <section className="panel goals-card" aria-label="Where you stand">
        <div className="panel-heading">
          <div>
            <h3>Where you stand</h3>
            <p className="hint">Checked against your live SimLife portfolio — nothing on this list is typed in. Trade, then Refresh.</p>
          </div>
          <div className="goals-score" aria-label={`${mission.counts.companies} of ${t.minCompanies} stocks and ${mission.counts.sectors} of ${t.minSectors} sectors`}>
            <div><strong>{mission.counts.companies}/{t.minCompanies}</strong><span>stocks</span></div>
            <div><strong>{mission.counts.sectors}/{t.minSectors}</strong><span>sectors</span></div>
          </div>
        </div>
        <div className="goal-bar"><div style={{ width: `${progress * 100}%` }} /></div>
        <ol className="goal-list">
          {goals.map((goal) => (
            <li className={`goal-item${goal.done ? " done" : ""}`} key={goal.label}>
              <span className="goal-tick" aria-hidden="true">{goal.done ? "✓" : "○"}</span>
              <div>
                <div className="goal-label">{goal.label}<span className="sr-only">{goal.done ? " — done" : " — not yet"}</span></div>
                <div className="goal-detail">{goal.detail}</div>
              </div>
            </li>
          ))}
        </ol>
        {mission.sectors.length > 0 && (
          <div className="goal-sectors">
            <div>
              <span className="small">Sectors you hold now</span>
              <div className="sector-chip-row">
                {mission.sectors.map((sector: string) => <span className="sector-chip now" key={sector}>{sector}</span>)}
              </div>
            </div>
          </div>
        )}
        <div className="row goals-actions">
          <button onClick={onOpenInvesting}>Open Investing →</button>
          <button className="ghost mission-refresh" disabled={refreshing} onClick={() => void load({ silent: true })}>{refreshing ? "Refreshing…" : "Refresh"}</button>
          <span className="small">Buys and sells update these goals as soon as you come back to this page.</span>
        </div>
      </section>

      <section className="panel">
        <div className="section-kicker">Explain what you built</div>
        <>
            <p className="hint">Choose three stocks you currently hold. Explain what each business does and how the mix of sectors affects your risk.</p>
            {picks.map((pick, index) => (
              <div className="explain-pick" key={index}>
                <div className="pick-head">
                  <span className="pick-no" aria-hidden="true">{index + 1}</span>
                  <select value={pick.ticker} onChange={(e) => updatePick(index, { ticker: e.target.value })} aria-label={`Stock ${index + 1} holding`}>
                    <option value="">Choose a stock you currently hold…</option>
                    {options.map((ticker) => (
                      <option key={ticker} value={ticker} disabled={chosen.includes(ticker) && pick.ticker !== ticker}>
                        {ticker} · {mission.companies.find((c: any) => c.ticker === ticker)?.sector}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea rows={3} value={pick.thesis} onChange={(e) => updatePick(index, { thesis: e.target.value })}
                  placeholder="What does this business do, and how does its sector contribute to your portfolio?" />
              </div>
            ))}
            <div className="field reflect-field">
              <label>How does your current mix of sectors affect your risk?</label>
              <textarea rows={5} value={reflection} onChange={(e) => { setReflection(e.target.value); autosave.change({ picks, reflection: e.target.value }); }}
                placeholder="Explain how your current stocks spread risk across sectors…" />
            </div>
        </>
      </section>

      <div className="module-action-bar">
        <div>
          <strong>{mission.met ? (submitted ? "Update your submission" : "Evidence complete") : `${mission.counts.companies}/${t.minCompanies} stocks · ${mission.counts.sectors}/${t.minSectors} sectors`}</strong>
          <span>You can submit your current work at any time. Your teacher can review your answers and portfolio goals.</span>
        </div>
        <button disabled={busy} onClick={submit}>
          {busy ? "Submitting…" : submitted ? "Update submission" : "Submit mission"}
        </button>
      </div>
    </div>
  );
}

function EtfMission({ id, moduleNumber, onBack, onOpenInvesting }: {
  id: string; moduleNumber?: number; onBack: () => void; onOpenInvesting: () => void;
}) {
  const [post, setPost] = useState<any>(null);
  const [gapTicker, setGapTicker] = useState("");
  const [convictionTicker, setConvictionTicker] = useState("");
  const [gapExplanation, setGapExplanation] = useState("");
  const [convictionExplanation, setConvictionExplanation] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState("");
  const key = useRef(uid());
  const hydrated = useRef(false);
  const autosave = useModuleDraft<any>(`/api/class/posts/${id}/draft`);
  const updateAnswer = (changes: Record<string, string>) => {
    const next = { gapTicker, convictionTicker, gapExplanation, convictionExplanation, ...changes };
    setGapTicker(next.gapTicker); setConvictionTicker(next.convictionTicker);
    setGapExplanation(next.gapExplanation); setConvictionExplanation(next.convictionExplanation);
    autosave.change(next);
  };
  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const result = await api<any>(`/api/class/posts/${id}`, { cache: "no-store" });
      setPost(result);
      if (!hydrated.current) {
        const latest = result.draft && (!result.submission || result.draft.updatedAt > result.submission.createdAt) ? result.draft : null;
        const r = autosave.restore(result.studentId, latest?.response ?? result.submission?.response ?? {}, latest?.updatedAt || result.submission?.createdAt || "");
        setGapTicker(r.gapTicker || ""); setConvictionTicker(r.convictionTicker || "");
        setGapExplanation(r.gapExplanation || [r.gapArea, r.gapFit].filter(Boolean).join("\n\n"));
        setConvictionExplanation(r.convictionExplanation || [r.convictionArea, r.convictionFit, r.convictionChallenge].filter(Boolean).join("\n\n"));
      }
      hydrated.current = true;
    } catch (e: any) { setErr(e.message); }
    finally { setRefreshing(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onFocus = () => { void load(true); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);
  if (!post) return <div className="class-section"><ModuleHead kind="ETF mission" onBack={onBack} />{err ? <div className="error" role="alert">{err}</div> : <LoadingState label="Loading ETF mission" kind="detail" />}</div>;
  const mission = post.mission;
  const ready = mission.met && gapTicker && convictionTicker && gapTicker !== convictionTicker
    && mission.qualifyingEtfs.some((fund: any) => fund.ticker === gapTicker)
    && mission.qualifyingEtfs.some((fund: any) => fund.ticker === convictionTicker)
    && gapExplanation.trim() && convictionExplanation.trim();
  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await autosave.beforeSubmit();
      await api(`/api/class/posts/${id}/submit`, { method: "POST", body: JSON.stringify({
        response: { gapTicker, convictionTicker, gapExplanation, convictionExplanation }, idempotencyKey: key.current,
      }) });
      autosave.submitted(); key.current = uid(); hydrated.current = false; await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  return <div className="class-section module-page etf-mission-page" onBlurCapture={() => void autosave.flush()}>
    <ModuleHead moduleNumber={moduleNumber} kind="ETF mission" title={post.title} detail={post.summary} onBack={onBack} />
    <p className="module-autosave" role="status">{autosave.status || "Your work saves automatically."}</p>
    {err && <div className="error" role="alert">{err}</div>}
    {post.submission && <div className="notice" role="status"><strong>Submitted ✓ · {new Date(post.submission.createdAt).toLocaleString()}</strong> Your teacher can review both ETF choices and your explanations.</div>}
    <section className="panel"><div className="section-kicker">The assignment</div><p className="mission-brief-body">{post.body}</p>
      <p className="hint">The two ETFs must be different current holdings. Broad, sector, thematic, Bitcoin, and Ethereum funds count. Gold and leveraged single-company funds do not. Check each fund’s holdings and risks before choosing.</p>
    </section>
    <EtfDirectory onOpenInvesting={onOpenInvesting} />
    <section className="panel goals-card" aria-label="ETF evidence"><div className="panel-heading"><div><h3>Where you stand</h3><p className="hint">Checked against the ETFs you hold now. Trades update after Refresh.</p></div><div className="goals-score"><strong>{Math.min(mission.qualifyingEtfs.length, 2)}/2</strong><span>ETFs held</span></div></div>
      <ol className="goal-list"><li className={`goal-item${mission.met ? " done" : ""}`}><span className="goal-tick" aria-hidden="true">{mission.met ? "✓" : "○"}</span><div><div className="goal-label">Hold two different ETFs</div><div className="goal-detail">One addresses an area with little exposure; the other backs an area you want to emphasize.</div></div></li></ol>
      {mission.etfs.length > 0 && <div className="mission-holdings"><strong>ETFs you hold now</strong><div className="mission-holdings-list">{mission.etfs.map((fund: any) => <div className="mission-holding" key={fund.ticker}><strong>{fund.ticker}</strong><span>{fund.breadth === "BROAD" ? "Broad" : fund.breadth.toLowerCase().replace("_", " ")} · {fund.what}</span></div>)}</div></div>}
      <div className="row goals-actions"><button onClick={onOpenInvesting}>Open Investing →</button><button className="ghost" disabled={refreshing} onClick={() => void load(true)}>{refreshing ? "Refreshing…" : "Refresh"}</button></div>
    </section>
    <section className="panel etf-goal-card" aria-labelledby="etf-gap-title"><div className="etf-goal-head"><span className="etf-goal-number">01</span><div><h3 id="etf-gap-title">Fill a gap</h3><p>Choose an area your portfolio barely covers, then find an ETF that adds it.</p></div></div>
      <div className="etf-goal-fields"><div className="field"><label htmlFor="etf-gap-pick">Pick your ETF</label><select id="etf-gap-pick" value={gapTicker} onChange={(e) => updateAnswer({ gapTicker: e.target.value })}><option value="">Choose an ETF you hold…</option>{mission.qualifyingEtfs.map((fund: any) => <option value={fund.ticker} key={fund.ticker} disabled={fund.ticker === convictionTicker}>{fund.ticker} · {fund.what}</option>)}</select></div>
      <div className="field"><label htmlFor="etf-gap-explain">Explain your choice</label><p className="etf-field-help">What do you hold little or none of? Explain what this fund owns, how it fills that gap, and what risk remains.</p><textarea id="etf-gap-explain" rows={5} value={gapExplanation} onChange={(e) => updateAnswer({ gapExplanation: e.target.value })} placeholder="My portfolio has little exposure to… I chose this ETF because…" /></div></div>
    </section>
    <section className="panel etf-goal-card etf-goal-conviction" aria-labelledby="etf-conviction-title"><div className="etf-goal-head"><span className="etf-goal-number">02</span><div><h3 id="etf-conviction-title">Back an idea</h3><p>Choose a different area where you have a reasoned investment idea.</p></div></div>
      <div className="etf-goal-fields"><div className="field"><label htmlFor="etf-conviction-pick">Pick your second ETF</label><select id="etf-conviction-pick" value={convictionTicker} onChange={(e) => updateAnswer({ convictionTicker: e.target.value })}><option value="">Choose a different ETF you hold…</option>{mission.qualifyingEtfs.map((fund: any) => <option value={fund.ticker} key={fund.ticker} disabled={fund.ticker === gapTicker}>{fund.ticker} · {fund.what}</option>)}</select></div>
      <div className="field"><label htmlFor="etf-conviction-explain">Explain your choice</label><p className="etf-field-help">Why do you want more exposure? Describe what this fund owns, its overlap and risks, and evidence that would make you reconsider.</p><textarea id="etf-conviction-explain" rows={5} value={convictionExplanation} onChange={(e) => updateAnswer({ convictionExplanation: e.target.value })} placeholder="I want more exposure to… This ETF fits because… I would reconsider if…" /></div></div>
    </section>
    <div className="module-action-bar"><div><strong>{mission.met ? "Two ETFs verified" : `${mission.qualifyingEtfs.length}/2 ETFs held`}</strong><span>{ready ? "Your teacher receives your current ETF holdings and both explanations." : "You can submit your current work at any time, even with unanswered questions."}</span></div><button disabled={busy} onClick={submit}>{busy ? "Submitting…" : post.submission ? "Update submission" : "Submit mission"}</button></div>
  </div>;
}

function SortActivity({ id, moduleNumber, onBack }: { id: string; moduleNumber?: number; onBack: () => void }) {
  const [act, setAct] = useState<any>(null);
  const [placements, setPlacements] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<any>(null);
  const [saved, setSaved] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const key = useRef(uid());
  const autosave = useModuleDraft<Record<string, string>>(`/api/class/activities/${id}/draft`, "POST", "placements");

  // Drag state. POINTER EVENTS, not HTML5 drag-and-drop: pointer events fire
  // for mouse, touch and pen alike, so the same code works on a Chromebook
  // trackpad and a phone. HTML5 `draggable` does not fire on touch at all,
  // which would leave any student on a phone unable to do the assignment.
  const [drag, setDrag] = useState<{ ticker: string; x: number; y: number; moved: boolean } | null>(null);
  const bucketRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const trayRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const a = await api<any>(`/api/class/activities/${id}`);
        setAct(a);
        const last = a.attempts?.[0];
        const draft = a.draft && (!last || a.draft.updatedAt > last.createdAt) ? a.draft : null;
        setPlacements(autosave.restore(a.studentId, draft?.placements ?? last?.placements ?? {}, draft?.updatedAt || last?.createdAt || ""));
        if (last) setSubmitted({ attemptNo: last.attemptNo, submittedAt: last.createdAt });
        if (draft) setSaved({ savedAt: draft.updatedAt });
      } catch (e: any) { setErr(e.message); }
    })();
  }, [id]);

  const zoneAt = useCallback((x: number, y: number): string | null => {
    for (const [name, el] of Object.entries(bucketRefs.current)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return name;
    }
    const tray = trayRef.current?.getBoundingClientRect();
    if (tray && x >= tray.left && x <= tray.right && y >= tray.top && y <= tray.bottom) return "__tray__";
    return null;
  }, []);

  const onPointerDown = (ticker: string) => (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ ticker, x: e.clientX, y: e.clientY, moved: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    // A few pixels of slop so a tap is not mistaken for a drag.
    const moved = drag.moved || Math.abs(e.clientX - drag.x) > 6 || Math.abs(e.clientY - drag.y) > 6;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
    if (moved) setHover(zoneAt(e.clientX, e.clientY));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const { ticker, moved } = drag;
    const zone = moved ? zoneAt(e.clientX, e.clientY) : null;
    setDrag(null); setHover(null);
    if (moved) {
      if (zone === "__tray__") unplace(ticker);
      else if (zone) { assign(ticker, zone); }
      else unplace(ticker);
      return;
    }
    // Not a drag: treat as a tap. Tap a chip then a bucket also works, which is
    // what keyboard and screen-reader users get via the buttons.
    if (placements[ticker]) unplace(ticker);
    else setPicked(picked === ticker ? null : ticker);
  };

  const assign = (ticker: string, bucket: string) => {
    const next = { ...placements, [ticker]: bucket }; setPlacements(next); autosave.change(next);
    setPicked(null);
  };
  const unplace = (ticker: string) => {
    const next = { ...placements }; delete next[ticker]; setPlacements(next); autosave.change(next);
    setPicked(null);
  };

  if (err && !act) return <div className="class-section"><ModuleHead kind="Sector practice" onBack={onBack} /><div className="error" role="alert">{err}</div></div>;
  if (!act) return <div className="class-section"><ModuleHead kind="Sector practice" onBack={onBack} /><LoadingState label="Loading sector practice" kind="detail" /></div>;

  const unplaced = act.tokens.filter((t: any) => !placements[t.ticker]);
  const allPlaced = unplaced.length === 0;
  const placedCount = act.tokens.length - unplaced.length;

  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await autosave.beforeSubmit();
      const r = await api<any>(`/api/class/activities/${id}/submit`, {
        method: "POST", body: JSON.stringify({ placements, idempotencyKey: key.current }),
      });
      autosave.submitted(); setSubmitted(r);
      setSaved(null);
      key.current = uid();   // a fresh key so a resubmit is its own submission
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const save = async () => {
    if (saving || busy) return;
    setSaving(true); setErr("");
    try {
      await autosave.beforeSubmit();
      const r = await api<any>(`/api/class/activities/${id}/draft`, {
        method: "POST", body: JSON.stringify({ placements }),
      });
      setSaved(r);
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(false); }
  };

  const chip = (t: any, placed: boolean) => {
    return (
      <button key={t.ticker}
        className={`ticker-chip${placed ? " placed" : ""}${picked === t.ticker ? " picked" : ""}${drag && drag.ticker === t.ticker && drag.moved ? " dragging" : ""}`}
        aria-pressed={picked === t.ticker}
        onPointerDown={onPointerDown(t.ticker)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { setDrag(null); setHover(null); }}>
        {t.ticker}
      </button>
    );
  };

  return (
    <div className="class-section">
      <ModuleHead moduleNumber={moduleNumber} kind="Sector practice" title={act.title} detail={act.prompt} onBack={onBack} />
      {err && <div className="error" role="alert">{err}</div>}

      {submitted && (
        <div className="notice" role="status" aria-live="polite">
          <strong>Submitted{submitted.submittedAt ? ` · ${new Date(submitted.submittedAt).toLocaleString()}` : ""}.</strong>{" "}
          Your teacher will check it. You can move companies and submit again if you need to change it.
        </div>
      )}
      {!submitted && saved && (
        <div className="frozen" role="status" aria-live="polite">
          <strong>Progress saved{saved.savedAt ? ` · ${new Date(saved.savedAt).toLocaleString()}` : ""}.</strong>{" "}
          Not submitted yet — finish sorting and hit Submit when you are done.
        </div>
      )}

      <div ref={trayRef} className={`panel sort-tray${hover === "__tray__" ? " over" : ""}`}>
        <h3>{unplaced.length ? `Still to sort — ${unplaced.length}` : "All sorted"}</h3>
        {unplaced.length === 0
          ? <p className="hint">Every company is in a category. Hit Submit when you are done.</p>
          : <div className="chip-row">{unplaced.map((t: any) => chip(t, false))}</div>}
        <p className="small">Drag a company into a category — or tap it, then tap the category.</p>
      </div>

      <div className="bucket-grid">
        {act.buckets.map((b: string) => {
          const inHere = act.tokens.filter((t: any) => placements[t.ticker] === b);
          return (
            <div key={b}
              ref={(el) => { bucketRefs.current[b] = el; }}
              className={`panel bucket${picked ? " targetable" : ""}${hover === b ? " over" : ""}`}>
              <button className="bucket-head" disabled={!picked} onClick={() => picked && assign(picked, b)}>
                <h3>{b}</h3>
                <span className="small">{picked ? `Put ${picked} here` : `${inHere.length} placed`}</span>
              </button>
              <div className="chip-row">
                {inHere.map((t: any) => chip(t, true))}
                {inHere.length === 0 && <span className="small">drop here</span>}
              </div>
            </div>
          );
        })}
      </div>

      {drag?.moved && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>{drag.ticker}</div>
      )}

      <p className="module-autosave" role="status">{autosave.status || "Your placements save automatically."}</p>
      <div className="module-action-bar">
        <div>
          <strong>
            {submitted
              ? `Submitted · ${submitted.submittedAt ? new Date(submitted.submittedAt).toLocaleString() : ""}`
              : saved
                ? `Draft saved · ${saved.savedAt ? new Date(saved.savedAt).toLocaleString() : ""}`
                : `${placedCount} of ${act.tokens.length} placed`}
          </strong>
          <span>
            {submitted
              ? `Submission ${submitted.attemptNo} — your teacher will check it. Move companies and submit again if you change your mind.`
              : allPlaced
                ? "Every company is in a category — submit when you are happy with it."
                : `${placedCount} of ${act.tokens.length} placed. You can submit your current work at any time.`}
          </span>
        </div>
        <div className="row">
          <button className="ghost" disabled={saving || busy || placedCount === 0} onClick={save}>
            {saving ? "Saving…" : "Save draft"}
          </button>
          <button disabled={busy} onClick={submit}>
            {busy ? "Submitting…" : submitted ? "Submit again" : "Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------- teacher: class activity results ----------------

function TeacherModuleVisibility({ classId, refreshKey, onChanged }: { classId: string; refreshKey: number; onChanged: () => void }) {
  const [modules, setModules] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoaded(false); setErr("");
    const [postResult, moduleResult] = await Promise.all([
      api<any>("/api/teacher/class-posts"),
      classId ? api<any>(`/api/teacher/classes/${classId}/modules`) : Promise.resolve({ modules: [], hidden: [] }),
    ]);
    setDrafts(postResult.posts.filter((post: any) => post.status === "draft" && post.kind !== "announcement" && (!classId || !post.classId || post.classId === classId)));
    setModules(moduleResult.modules); setHidden(new Set(moduleResult.hidden)); setLoaded(true);
  }, [classId]);
  useEffect(() => { load().catch((e: any) => setErr(e.message)); }, [load, refreshKey]);

  const save = async (next: Set<string>) => {
    const previous = hidden;
    setHidden(next); setBusy(true); setSaved(false); setErr("");
    try {
      const result = await api<any>(`/api/teacher/classes/${classId}/modules`, {
        method: "PUT", body: JSON.stringify({ hidden: [...next] }),
      });
      setHidden(new Set(result.hidden)); setSaved(true); onChanged();
      window.setTimeout(() => setSaved(false), 1600);
    } catch (e: any) { setHidden(previous); setErr(e.message); }
    finally { setBusy(false); }
  };
  const toggle = (key: string) => {
    const next = new Set(hidden);
    next.has(key) ? next.delete(key) : next.add(key);
    void save(next);
  };
  const setAll = (show: boolean) => void save(show ? new Set() : new Set(modules.map((module) => module.key)));

  return <div className="panel module-visibility-desk">
    <div className="panel-heading"><div><h2>Modules shown to this period</h2><p className="hint">Untick a module to remove it from those students' Class page. Their saved work and submissions stay intact.</p></div>{classId && <div className="row"><button className="ghost" disabled={busy || modules.length === 0} onClick={() => setAll(true)}>Show all</button><button className="ghost" disabled={busy || modules.length === 0} onClick={() => setAll(false)}>Hide all</button></div>}</div>
    {!classId && <p className="small">Choose a period above to manage what its students can see.</p>}
    {err && <div className="error" role="alert">{err}</div>}
    {classId && !loaded && !err && <LoadingState label="Loading module visibility" kind="panel" />}
    {classId && loaded && modules.length === 0 && <p className="small">No published modules yet. Publish a sector sort or assignment first.</p>}
    {classId && modules.length > 0 && (["banking", "investing", "college"] as const).map(route => <section className="module-route-visibility" key={route}><h3>{route === "banking" ? "Banking" : route === "college" ? "Is College Right for Me?" : "Investing"}</h3><div className="module-visibility-grid">{modules.filter(module => module.container === route).map((module) => <label key={module.key} className={hidden.has(module.key) ? "module-hidden" : ""}><input type="checkbox" checked={!hidden.has(module.key)} disabled={busy} onChange={() => toggle(module.key)} /><span><strong>Module {module.moduleNumber}</strong>{module.title}<small>{module.kind === "sort" ? "Sector practice" : module.postKind === "banking_practice" ? "Banking practice" : module.postKind === "banking_basics" ? "Banking basics" : module.postKind === "financial_checkup" ? "Financial checkup" : module.postKind === "college_pathways" ? "College & career" : module.postKind === "bond_mission" ? "Interest & bonds" : module.postKind === "etf_mission" ? "ETF mission" : "Portfolio mission"}</small></span></label>)}</div></section>)}
    {classId && loaded && <div className="module-save-state" aria-live="polite">{busy ? "Saving…" : saved ? "Saved ✓" : `${modules.length - hidden.size} shown · ${hidden.size} hidden`}</div>}
    {loaded && drafts.length > 0 && <div className="module-draft-list"><strong>Upcoming assignment drafts</strong><p className="small">Drafts are already hidden from students. Publish one when you're ready; it will then appear in the numbered module list above, where each period can show or hide it.</p>{drafts.map((post) => <div className="module-draft-row" key={post.id}><span><b>{post.title}</b><small>{post.kind === "etf_mission" ? "ETF assignment" : "Portfolio assignment"} · {post.classId ? "one period" : "every period"} · draft</small></span><button className="ghost" onClick={() => { const desk = document.querySelector<HTMLDetailsElement>(".class-post-desk"); if (desk) { desk.open = true; desk.scrollIntoView({ behavior: "smooth", block: "start" }); } }}>Manage draft</button></div>)}</div>}
  </div>;
}

function TeacherClassPosts({ classes, defaultClassId, onModulesChanged }: { classes: any[]; defaultClassId: string; onModulesChanged: () => void }) {
  const [posts, setPosts] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<"" | "announcement" | "portfolio_mission" | "etf_mission">("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [scope, setScope] = useState(defaultClassId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => { setPosts((await api<any>("/api/teacher/class-posts")).posts); setLoaded(true); }, []);
  useEffect(() => { load().catch((e: any) => setErr(e.message)); }, [load]);
  useEffect(() => { if (open) setScope(defaultClassId); }, [defaultClassId, open]);

  const start = (kind: "announcement" | "portfolio_mission" | "etf_mission") => {
    setOpen(kind); setErr(""); setNotice("");
    if (kind === "portfolio_mission") {
      setTitle("Build a five-sector portfolio");
      setSummary("Hold at least six individual stocks across at least five sectors, then explain how your portfolio is diversified.");
      setBody("Build a portfolio that currently holds at least six individual stocks across at least five different sectors. You may buy and sell as you choose; only your current holdings count. Multiple stocks in the same sector count as one sector. ETFs do not count toward the six-stock target.");
    } else if (kind === "etf_mission") {
      setTitle("Use two ETFs for two portfolio goals");
      setSummary("Fill a gap in your portfolio and back an investing idea with two different ETFs.");
      setBody("Identify a sector or investing area where you currently have little or no exposure. Hold one ETF that adds that exposure and explain how it helps. Then identify a different area where you have a reasoned investment idea. Hold a second, different ETF that increases your exposure to that idea. Explain what each fund owns, how it fits your goal, overlap, fees, and risks. For your second idea, describe evidence that would make you reconsider it. Only your current ETF holdings count; there is no minimum purchase amount.");
    } else { setTitle(""); setSummary(""); setBody(""); }
  };
  const createPost = async () => {
    setBusy(true); setErr(""); setNotice("");
    try {
      const created = await api<any>("/api/teacher/class-posts", { method: "POST", body: JSON.stringify({
        kind: open, classId: scope || null, title, summary, body,
        heroUrl: open === "etf_mission" ? "/module-art/two-etf-goals.svg" : open === "portfolio_mission" ? "/module-art/balanced-portfolio.svg" : null,
        spec: open === "portfolio_mission" ? { minCompanies: 6, minSectors: 5 } : {},
      }) });
      setOpen(""); await load(); onModulesChanged(); setNotice(`Draft “${created.title}” created.`);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const status = async (id: string, next: string) => {
    setBusy(true); setErr(""); setNotice("");
    try {
      await api(`/api/teacher/class-posts/${id}/status`, { method: "POST", body: JSON.stringify({ status: next }) });
      await load(); onModulesChanged(); setNotice(next === "published" ? "Posted to students." : next === "archived" ? "Post archived." : "Post returned to draft.");
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const published = posts.filter((post) => post.status === "published").length;
  const drafts = posts.filter((post) => post.status === "draft").length;
  return <details className="panel class-post-desk">
    <summary className="class-post-summary"><span><strong>Create & publish</strong><small>Announcements, portfolio and ETF assignments</small></span><span className="small">{loaded ? `${published} live · ${drafts} draft` : <Skeleton className="skeleton-label" />}</span></summary>
    <div className="class-post-body">
    <div className="panel-heading"><div><h2>Assignments & announcements</h2><p className="hint"><strong>Announcements</strong> are messages only. <strong>Portfolio and ETF assignments</strong> become numbered modules with completion evidence.</p></div><div className="row"><button className="ghost" onClick={() => start("announcement")}>New announcement</button><button onClick={() => start("portfolio_mission")}>New portfolio assignment</button><button onClick={() => start("etf_mission")}>New ETF assignment</button></div></div>
    {err && <div className="error">{err}</div>}{notice && <div className="notice">{notice}</div>}
    {!loaded && !err && <LoadingState label="Loading class posts" kind="panel" />}
    {open && <div className="class-post-form">
      <div className="grid2"><div className="field"><label>Title</label><input value={title} onChange={(e) => setTitle(e.target.value)} /></div><div className="field"><label>Who gets it</label><select value={scope} onChange={(e) => setScope(e.target.value)}><option value="">Every class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div></div>
      {open !== "announcement" && <div className="field"><label>Card summary</label><textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></div>}
      <div className="field"><label>{open === "announcement" ? "Message" : "Mission brief"}</label><textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      {open === "portfolio_mission" && <p className="hint">Built-in evidence: 6 current stocks · 5 current sectors · three research explanations · final reflection.</p>}
      {open === "etf_mission" && <p className="hint">Built-in evidence: two different current ETF holdings · an explanation of how each serves its goal.</p>}
      <div className="row"><button disabled={busy || title.trim().length < 2 || body.trim().length < 2} onClick={createPost}>Save draft</button><button className="ghost" onClick={() => setOpen("")}>Cancel</button></div>
    </div>}
    {posts.length > 0 && <div className="class-post-list">{posts.map((post) => <div className="class-post-row" key={post.id}><div><span className="small">{post.kind === "announcement" ? "Announcement · message only" : post.kind === "banking_practice" ? "Banking practice · numbered module" : post.kind === "banking_basics" ? "Banking basics · numbered module" : post.kind === "financial_checkup" ? "Financial checkup · numbered module" : post.kind === "bond_mission" ? "Bond assignment · numbered module" : post.kind === "college_pathways" ? "College assignment" : post.kind === "etf_mission" ? "ETF assignment · numbered module" : "Portfolio assignment · numbered module"} · {post.classId ? classes.find((c) => c.id === post.classId)?.name || "One class" : "Every class"}</span><strong>{post.title}</strong></div><span className={post.status === "published" ? "badge-paid" : "badge-due"}>{post.status}</span><div className="row">{post.status !== "published" && <button disabled={busy} onClick={() => status(post.id, "published")}>Publish</button>}{post.status === "published" && <button className="ghost" disabled={busy} onClick={() => status(post.id, "draft")}>Unpublish</button>}{post.status !== "archived" && <button className="ghost" disabled={busy} onClick={() => status(post.id, "archived")}>Archive</button>}</div></div>)}</div>}
    </div>
  </details>;
}

function TeacherClass({ classes, classId, periodBar, roster, moduleProgress, onOpenStudent, onDashboardChanged, visible = true }: {
  classes: any[];
  classId: string;
  visible?: boolean;
  periodBar: React.ReactNode;
  roster: any[];
  moduleProgress: { modules: any[]; students: Record<string, { assigned: number; started: number; completed: number }> };
  onOpenStudent: (id: string) => void;
  onDashboardChanged: () => void;
}) {
  const [activities, setActivities] = useState<any[]>([]);
  const [activitiesLoaded, setActivitiesLoaded] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [dataState, setDataState] = useState<{ key: string; value: any } | null>(null);
  const dataRequest = useRef(0);
  const dataKey = `${selected}:${classId}`;
  const data = dataState?.key === dataKey ? dataState.value : null;
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("Put each ticker in its sector.");
  const [activityClass, setActivityClass] = useState("");
  const [bucketsText, setBucketsText] = useState([
    "Consumer Discretionary", "Consumer Staples", "Information Technology",
    "Health Care", "Financials", "Utilities",
  ].join("\n"));
  const [tickersText, setTickersText] = useState("NKE\nSBUX\nCOST\nPG\nNVDA\nAAPL\nAMZN\nJNJ\nJPM\nBAC\nNEE\nDUK");
  const [moduleRevision, setModuleRevision] = useState(0);
  const [studentQuery, setStudentQuery] = useState("");

  const loadActivities = useCallback(async (preferId?: string) => {
    const r = await api<any>("/api/teacher/activities");
    setActivities(r.activities);
    setActivitiesLoaded(true);
    setSelected((current) => preferId || current || r.activities[0]?.id || "");
  }, []);
  useEffect(() => { loadActivities().catch((e: any) => setErr(e.message)); }, [loadActivities]);

  const load = useCallback(async () => {
    const request = ++dataRequest.current;
    if (!selected) { setDataState(null); return; }
    setBusy(true);
    try {
      const result = await api<any>(`/api/teacher/activities/${selected}/progress${classId ? `?classId=${classId}` : ""}`);
      if (request === dataRequest.current) setDataState({ key: `${selected}:${classId}`, value: result });
    } catch (e: any) { if (request === dataRequest.current) setErr(e.message); }
    finally { if (request === dataRequest.current) setBusy(false); }
  }, [selected, classId]);
  useEffect(() => { void load(); }, [load]);

  const lines = (value: string) => value.split(/[\n,]+/).map((part) => part.trim()).filter(Boolean);
  const create = async () => {
    setBusy(true); setErr(""); setNotice("");
    try {
      const act = await api<any>("/api/teacher/activities", {
        method: "POST",
        body: JSON.stringify({
          classId: activityClass || null,
          title, prompt,
          buckets: lines(bucketsText),
          tokens: lines(tickersText).map((ticker) => ({ ticker: ticker.toUpperCase() })),
          status: "draft",
        }),
      });
      await loadActivities(act.id);
      setComposing(false); setTitle("");
      setNotice(`Draft “${act.title}” created. Review it, then publish when ready.`);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const changeStatus = async (status: "draft" | "published" | "archived") => {
    if (!selected) return;
    setBusy(true); setErr(""); setNotice("");
    try {
      await api(`/api/teacher/activities/${selected}/status`, {
        method: "POST", body: JSON.stringify({ status }),
      });
      await loadActivities(selected); await load(); setModuleRevision((value) => value + 1); onDashboardChanged();
      setNotice(status === "published" ? "Activity published to students." : status === "archived" ? "Activity archived." : "Activity returned to draft.");
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const act = data?.activity;
  const tickers: string[] = act ? act.tokens.map((t: any) => String(t.ticker)) : [];
  const started = (data?.students ?? []).filter((s: any) => s.attempts > 0);
  const perfect = started.filter((s: any) => s.bestCorrect === s.total);

  const csv = () => {
    if (!data) return;
    const head = ["Student", "Submissions", "SubmittedAt", "Best", "Total", ...tickers];
    const lines = [head.join(",")];
    for (const s of data.students) {
      const cells = tickers.map((t) => {
        if (!s.bestPlacements) return "";
        const placed = s.bestPlacements[t];
        if (!placed) return "";
        return placed === data.answerKey[t] ? "correct" : placed;
      });
      lines.push([`"${s.name}"`, s.attempts, s.lastAt ? `"${s.lastAt}"` : "", s.bestCorrect ?? "", s.total ?? "", ...cells].join(","));
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${act.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="teacher-class">
      <div className="page-intro">
        <div>
          <div className="eyebrow">Teacher desk</div>
          <h2>Class progress</h2>
          <p>Choose a period, set its modules, then scan student progress.</p>
        </div>
        <div className="row">
          {data && <div className="teacher-summary"><strong>{started.length}</strong><span>of {data.students.length} started</span></div>}
          <button className="ghost" onClick={() => { setComposing((open) => !open); setActivityClass(classId); setErr(""); }}>{composing ? "Close sort creator" : "Create sector sort"}</button>
        </div>
      </div>

      {periodBar}

      {err && <div className="error" role="alert">{err}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      {/* A game belongs to one class, so it needs one chosen. Say so rather
          than rendering nothing and looking broken. */}
      {classId
        ? <TeacherBeanMarket key={`bm-${classId}`} classId={classId} visible={visible} />
        : <div className="panel"><h2>Bean Market</h2><p className="hint">Pick a class above to start or run a live game.</p></div>}
      <TeacherModuleVisibility classId={classId} refreshKey={moduleRevision} onChanged={onDashboardChanged} />

      <div className="panel class-module-roster">
        <div className="panel-heading"><div><h2>Student progress</h2><p className="hint">{classId ? `${classes.find((c) => c.id === classId)?.name || "This period"} students only.` : "All periods."} Click a student to see every module, submission, and piece of evidence.</p></div><div className="teacher-summary"><strong>{roster.length}</strong><span>students</span></div></div>
        <div className="roster-tools"><div className="field"><label htmlFor="class-roster-search">Find a student</label><input id="class-roster-search" value={studentQuery} onChange={(e) => setStudentQuery(e.target.value)} placeholder="Search name or email" /></div></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Student</th><th>Class</th><th>Assigned</th><th>Started</th><th>Submitted</th><th>Last active</th></tr></thead>
          <tbody>
            {roster.filter((student) => `${student.name} ${student.email || ""}`.toLowerCase().includes(studentQuery.trim().toLowerCase())).map((student) => {
              const progress = moduleProgress.students[student.id] ?? { assigned: 0, started: 0, completed: 0 };
              return <tr key={student.id} className="clickable-row" onClick={() => onOpenStudent(student.id)}>
                <td><strong>{student.name}</strong><br /><span className="small">{student.email || "no email yet"}</span></td>
                <td className="small">{student.class_name || "—"}</td>
                <td><strong>{progress.assigned}</strong></td>
                <td>{progress.started}/{progress.assigned}</td>
                <td><span className={progress.completed === progress.assigned && progress.assigned > 0 ? "badge-paid" : "badge-due"}>{progress.completed}/{progress.assigned}</span></td>
                <td className="small">{fmtWhen(student.last_active_at)}</td>
              </tr>;
            })}
            {roster.length === 0 && <tr><td colSpan={6} className="small">No students in this view.</td></tr>}
          </tbody>
        </table></div>
      </div>

      {composing && (
        <div className="panel activity-composer">
          <div className="panel-heading"><div><h2>New sector sort</h2><p className="hint">The answer key comes from the ticker directory. New activities stay private until you publish them.</p></div><span className="badge-due">Draft</span></div>
          <div className="grid2">
            <div className="field"><label htmlFor="new-act-title">Title</label><input id="new-act-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sector sort — Week 2" /></div>
            <div className="field"><label htmlFor="new-act-class">Who gets it</label><select id="new-act-class" value={activityClass} onChange={(e) => setActivityClass(e.target.value)}><option value="">Every class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          </div>
          <div className="field"><label htmlFor="new-act-prompt">Directions</label><textarea id="new-act-prompt" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></div>
          <div className="grid2">
            <div className="field"><label htmlFor="new-act-buckets">Categories — one per line</label><textarea id="new-act-buckets" rows={8} value={bucketsText} onChange={(e) => setBucketsText(e.target.value)} /></div>
            <div className="field"><label htmlFor="new-act-tickers">Tickers — one per line</label><textarea id="new-act-tickers" rows={8} value={tickersText} onChange={(e) => setTickersText(e.target.value)} /></div>
          </div>
          <div className="row"><button disabled={busy || title.trim().length < 2 || lines(bucketsText).length < 2 || lines(tickersText).length < 2} onClick={create}>{busy ? "Saving…" : "Save draft"}</button><span className="small">You can publish it from the activity controls below.</span></div>
        </div>
      )}

      <div className="module-results-heading">
        <div className="section-kicker">One module at a time</div>
        <h2>Sector-sort results</h2>
        <p className="hint">This section is the class-wide breakdown for the selected sector-sort assignment. Portfolio-assignment evidence is in each student's progress drawer above.</p>
      </div>

      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <div className="field grow">
          <label htmlFor="act-pick">Activity</label>
          <select id="act-pick" value={selected} onChange={(e) => setSelected(e.target.value)}>
            {!activitiesLoaded && <option value="">Loading activities…</option>}
            {activitiesLoaded && activities.length === 0 && <option value="">No activities yet — run npm run seed:sort</option>}
            {activities.map((a) => <option key={a.id} value={a.id}>{a.title}{a.status !== "published" ? ` (${a.status})` : ""}</option>)}
          </select>
        </div>
        {data && <button className="ghost" onClick={csv} style={{ alignSelf: "end" }}>Export CSV</button>}
      </div>

      {act && (
        <div className="activity-publish-bar">
          <div><strong>{act.title}</strong> <span className={act.status === "published" ? "badge-paid" : "badge-due"}>{act.status}</span><div className="small">{activities.find((a) => a.id === act.id)?.classId ? classes.find((c) => c.id === activities.find((a) => a.id === act.id)?.classId)?.name || "One class" : "Every class"}</div></div>
          <div className="row">
            {act.status !== "published" && <button disabled={busy} onClick={() => changeStatus("published")}>Publish</button>}
            {act.status === "published" && <button className="ghost" disabled={busy} onClick={() => changeStatus("draft")}>Unpublish</button>}
            {act.status !== "archived" && <button className="ghost" disabled={busy} onClick={() => changeStatus("archived")}>Archive</button>}
          </div>
        </div>
      )}

      {busy && !data && <LoadingState label="Loading activity results" kind="table" />}

      {data && (
        <>
          <div className="cards" style={{ marginTop: 14 }}>
            <div className="card"><div className="label">Submitted</div><div className="value">{started.length}</div><div className="sub">of {data.students.length} students</div></div>
            <div className="card"><div className="label">All correct</div><div className="value">{perfect.length}</div><div className="sub">got every company right</div></div>
            <div className="card"><div className="label">Not submitted</div><div className="value">{data.students.length - started.length}</div><div className="sub">no submission yet</div></div>
          </div>

          <div className="panel" style={{ marginTop: 14 }}>
            <h2>Which companies the class misfiled</h2>
            <p className="hint">Ranked by how often it was put in the wrong category. The last column is where they put it — that is the misconception, not just the miss.</p>
            <div className="table-wrap"><table>
              <thead><tr><th>Company</th><th>Correct category</th><th>Got it wrong</th><th>Most common wrong answer</th></tr></thead>
              <tbody>
                {data.misses.filter((m: any) => m.attempts > 0).map((m: any) => (
                  <tr key={m.ticker}>
                    <td><strong className="ticker">{m.ticker}</strong></td>
                    <td className="small">{data.answerKey[m.ticker] || "—"}</td>
                    <td>{m.wrong} of {m.attempts}</td>
                    <td className="small">{m.commonWrongBucket || "—"}</td>
                  </tr>
                ))}
                {data.misses.every((m: any) => m.attempts === 0) && <tr><td colSpan={4} className="small">No submissions yet.</td></tr>}
              </tbody>
            </table></div>
          </div>

          <div className="panel" style={{ marginTop: 14 }}>
            <h2>Every student</h2>
            <p className="hint">Latest submission shown with teacher checking. ✓ correct · ✕ wrong category · blank means they never placed it.</p>
            <div className="table-wrap"><table className="sort-grid">
              <thead>
                <tr>
                  <th>Student</th><th>Subs</th><th>Submitted</th><th>Best</th>
                  {tickers.map((t) => <th key={t} className="tick-col">{t}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.students.map((s: any) => (
                  <tr key={s.userId}>
                    <td>{s.name}</td>
                    <td className="small">{s.attempts || "—"}</td>
                    <td className="small">{s.lastAt ? new Date(s.lastAt).toLocaleString() : "—"}</td>
                    <td>{s.bestCorrect == null ? <span className="small">—</span> : <strong>{s.bestCorrect}/{s.total}</strong>}</td>
                    {tickers.map((t) => {
                      const placed = s.bestPlacements?.[t];
                      const correct = placed && placed === data.answerKey[t];
                      return (
                        <td key={t} className={`cell ${!placed ? "cell-none" : correct ? "cell-ok" : "cell-bad"}`}
                          title={!placed ? `${s.name}: ${t} not placed` : `${s.name}: ${t} → ${placed}${correct ? "" : ` (should be ${data.answerKey[t]})`}`}>
                          {!placed ? "" : correct ? "✓" : "✕"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </>
      )}

      <TeacherClassPosts classes={classes} defaultClassId={classId} onModulesChanged={() => { setModuleRevision((value) => value + 1); onDashboardChanged(); }} />
    </div>
  );
}

function BillDraftRow({ draft, students, busy, onSubmit }: { draft: any; students: any[]; busy: boolean; onSubmit: (draft: any, send: boolean) => void }) {
  const [form, setForm] = useState({
    id: draft.id, user_id: draft.user_id, title: draft.title, dollars: (Number(draft.amount_cents) / 100).toFixed(2),
    lateFeeDollars: (Number(draft.late_fee_cents) / 100).toFixed(2), dueDate: String(draft.due_at).slice(0, 10),
    sender: draft.sender || "", documentTitle: draft.document_title || "", documentBody: draft.document_body || "",
  });
  const sent = draft.status === "sent";
  return <tr>
    <td><select disabled={sent || busy} aria-label={`Student for ${draft.title}`} value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>{students.map((s) => <option value={s.id} key={s.id}>{s.name}</option>)}</select></td>
    <td><input disabled={sent || busy} aria-label={`Title for ${draft.student_name}`} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></td>
    <td><input className="compact-money" disabled={sent || busy} aria-label={`Amount for ${draft.student_name}`} inputMode="decimal" value={form.dollars} onChange={(e) => setForm({ ...form, dollars: e.target.value })} /></td>
    <td><input disabled={sent || busy} aria-label={`Due date for ${draft.student_name}`} type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></td>
    <td><span className={sent ? "badge-paid" : "badge-due"}>{sent ? "sent" : "draft"}</span></td>
    <td>{sent ? <span className="small">In mailbox</span> : <div className="row"><button className="ghost" disabled={busy} onClick={() => onSubmit(form, false)}>Save</button><button disabled={busy || !(Number(form.dollars) > 0) || !form.dueDate || form.title.trim().length < 2} onClick={() => onSubmit(form, true)}>Send</button></div>}</td>
  </tr>;
}
