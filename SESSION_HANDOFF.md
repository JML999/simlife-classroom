# SimLife Investing — Session Handoff

## What works (verified 2026-09-10, all local)

- **Isolated app** in `simlife-investing/` — own package, ports (web 3100, api
  4101), session cookie (`sl_session`), env (`SIMLIFE_*`), database
  (SQLite file locally, Postgres via `SIMLIFE_DATABASE_URL` in deploy).
- **Auth**: district Google sign-in via `google-auth-library`
  `verifyIdToken` (not tokeninfo), domain restriction, server-side
  teacher/student roles. Demo login works locally, returns **404 in
  production** (verified: `demoEnabled:false`, `index.html:200`).
- **Ledger**: integer cents, micro-shares, immutable append-only entries with
  price/qty/timestamps/source; idempotency keys; average-cost basis.
- **Teacher controls**: add/remove cash (reason + confirm required), safe
  reversal (compensating entry, double-reversal blocked), per-class
  freeze/reopen, roster, full audit log.
- **Student**: ticker search, cached delayed quotes with timestamps,
  fractional buys (shares or dollars), sell partial/all, holdings with
  per-holding + total gain/loss, complete history. "SIMULATED" labels throughout.
- **Full QA workflow passed live**: +$500 cash → buy $585 VOO → mock price
  $585→$620 → +$35 gain shown → sell all ($620) → −$200 cash removal →
  −$5,000 overdraw correctly rejected (422) → freeze blocks buys (423) →
  reopen → student blocked from teacher endpoints (403) → reversal +$200 →
  double reversal rejected. Cash ended at $1,535.00, invariant holds.
- **15/15 automated tests pass** (`npm test`); **typecheck clean**;
  **production build succeeds**; prod boot serves `dist/` with demo disabled.

## What remains mocked

- Market data: `MockQuoteProvider` default (fixed classroom prices; demo-only
  `POST /api/demo/quote` override for "what if it goes up?" — 404 in prod).
- Demo users/class (`DEMO1`) are fictional and dev-only.
- No ClassBank link yet — teacher cash adjustment is the manual bridge.

## What requires credentials (not yet done — needs your approval)

- Own Supabase/Postgres project → `SIMLIFE_DATABASE_URL` (local SQLite works until then).
- Google OAuth client id → `SIMLIFE_GOOGLE_CLIENT_ID` (+ authorized origin
  for the deployed URL); `SIMLIFE_TEACHER_EMAILS`, `SIMLIFE_SESSION_SECRET`.
- Optional: `SIMLIFE_QUOTE_PROVIDER=stooq` for free delayed live quotes (no
  key). See `MARKET_DATA.md` before projecting live prices (terms check).
- No deployment made, no paid services created.

## Known risks / follow-ups

- Single-teacher assumption (same as CodeWorld): teacher endpoints check role,
  not class ownership. Scope per-teacher before a second teacher arrives.
- Average-cost basis only; quotes delayed by design; no charts (intentional).
- Layout checked at code level (responsive grid, 760px breakpoint) — verify
  once on a real Chromebook; no headless browser was available here.
- `node:sqlite` prints an ExperimentalWarning on boot — harmless, no action.

## Exact commands

```bash
cd /Users/justinlee/Desktop/_Active/ths_textbook/simlife-investing
cp .env.example .env   # first time only (gitignored)
npm install
npm run seed           # demo teacher + class (DEMO1) + 4 fictional students
npm run dev            # http://127.0.0.1:3100  (api :4101)
npm test               # 15 accounting/authorization tests
npm run typecheck; npm run build; npm start  # prod equivalents
```

## Update 2026-09-10 (afternoon)

- Google OAuth live (`SIMLIFE_GOOGLE_CLIENT_ID` set); domain lock temporarily
  blank for testing — **restore `tcitys.org` before students use it**.
- financeWRLD (Supabase, ca-central-1) wired as `SIMLIFE_DATABASE_URL`;
  3rd + 4th period rosters seeded (42 students at $0); smoke-tested cash
  add + reversal on Postgres.
- Teacher dashboard upgraded (CodeWorld patterns, SimLife scheme): All/class
  pills, sortable roster (cash, portfolio, gain/loss, trades, last active),
  per-student profile drawer with ClassBank reference snapshot, cash
  totals, and full history. `users.last_active_at` heartbeat added.
- Tests hardened: suite now deletes `SIMLIFE_DATABASE_URL` so it can never
  run against the real DB (it leaked 8 rows once; removed via cascade).
- Local dev now reads/writes financeWRLD. Demo accounts still exist there;
  delete before go-live, then `SIMLIFE_DEMO_AUTH=false`.

## Evidence codeworld/ was not changed

`git -C ../codeworld status --short` and `git diff --stat` both empty after
every phase (final check 2026-09-10). No files under `codeworld/` were
written; its `.env` was never opened. `SIMLIFE_DATABASE_URL` never references
`DATABASE_URL`.

---

## Class tab / first module (2026-09-21)

The Class tab and its first module (sector sort) are described in
`CLASS_MODULE_STATUS.md` — what is built, what was actually verified in a
browser, and what is explicitly NOT yet verified. Read that before changing
anything under `server/sorting.ts` or the Class parts of `src/App.tsx`.

Related design docs: `CLASS_TAB_PLAN.md`, `MODULE_WEEK2_BALANCED_PORTFOLIO.md`,
`LEADERBOARD_PLAN.md`.

---

## Update 2026-09-22 — submit model, drafts, Modules + Module 2 live

Commits on `origin/main` (all pushed, Render auto-deploys):
`17b97be` class tab + sector data · `92ad5ba` drag-drop sort + teacher
dashboard · `726f01f` submit-for-teacher-check (no scores shown to students)
· `137469b` Save-for-later draft next to Submit · `6115741` dynamic class
feed + portfolio mission · `5848fb8` "Your field guide" → "Modules",
Module 2 mission seed, per-class hide checkboxes.

Student model now: **Save** (partial OK, server draft, "Draft saved" badge,
resume across devices) → **Submit** (requires all placed, teacher checks it).
Grading never leaves the server for students; drafts are never submissions and
never shown on the teacher portal. Submit clears the draft.

Teacher model: Class page has **"Modules shown to this class"** — per-class
checkbox grid (CodeWorld pattern: store hidden set, save whole state at once,
Show all / Hide all). Hidden = presentation-only; progress + submissions kept.
Module numbers are chronological and stable when something is hidden.

Live prod state (verified 2026-09-22 via read-only query + seed runs):
- Module 1: sector sort `sact_gVYh5qvdjwnv_IHs` (published, class=null).
- Module 2: "Build a five-sector portfolio" `cpost_QnyDY8gXb8gPpQsK`
  (published, class=null) — seeded with `npm run seed:mission`. Pushing code
  does NOT create it; the seed must be run against the target DB (idempotent).
- `class_hidden_modules` exists live, hidden set empty (nothing hidden).
- `npm run seed:sort` was run against prod 2026-09-21; `seed:mission` 2026-09-22.

Health: **91/91 tests pass**, client + server typecheck clean, `npm run build`
clean. Working tree clean.

Still open:
1. Browser check for hide/unhide (interrupted by usage limit): untick Module 2
   for one class, confirm student loses it, re-tick, confirm it returns as
   Module 2 (not renumbered).
2. `CLASS_MODULE_STATUS.md` is stale (says 81 tests, Module 2 "not built").
   Update or delete it.
3. `npm run dev` reads/writes PROD Supabase (`.env` sets
   `SIMLIFE_DATABASE_URL`). Unset it for a local SQLite sandbox.
4. Old browser-verified gaps in `CLASS_MODULE_STATUS.md` (drag over empty
   space, reload mid-sort with drafts now, no-class student, teacher class
   filter, concurrent submits) — still unverified against production.

---

## Update 2026-09-22 (evening) — Module 2 guided flow, Class tab polish

Changes (working tree, not yet committed at time of writing):
- `src/App.tsx`: shared `ModuleHead` chrome (back link, mono eyebrow
  "Module N · kind", serif title); ClassSection opens modules via
  `{kind, id, moduleNumber}`; module cards unified (both `.module-card`,
  mission card shows `{goalsMet}/{goalCount} goals` + status badge).
- `PortfolioMission` rewritten as goals-first guided flow: assignment
  panel → "Where you stand" 5-goal checklist (plain-English next actions,
  progress bar, start-vs-now sector chips, Open Investing / Refresh) →
  write-up locked until `mission.met` → sticky `.module-action-bar`.
  Mission now allows resubmission (consistent with Module 1). Targets /
  evidence spec unchanged — pedagogy kept.
- `SortActivity` takes `moduleNumber`, uses `ModuleHead`, sticky action
  bar with "N of 12 placed / Draft saved / Submitted" status copy.
- `src/styles.css`: retired `.mission-hero`, `.mission-layout`,
  `.mission-step`, `.step-no`, `.research-pick`, `.mission-evidence`,
  `.sticky-card`, `.mission-check`, `.wide`, `.mission-submit-bar`;
  added `.module-head`, `.class-back`, `.module-detail`, `.module-page`,
  `.module-action-bar`, `.mission-brief-body`, `.mission-basket`,
  `.goals-*`, `.sector-chip` (+`.now`), `.explain-lock`, `.explain-pick`,
  `.pick-*`, `.reflect-field`, `.word-count`, `.sr-only`.
  `.module-card-body` set to `var(--sans)` (was inheriting mono from
  global `button` rule).
- `server/seed-portfolio-mission.ts`: now an **upsert** keyed on title —
  UPDATE summary/body/spec/hero_url if the row exists (never touches
  status/class scope/submissions), else create. Run against prod DB to
  ship the new copy: `npm run seed:mission`.

Verification (sandbox, local SQLite, mock quotes — never prod):
- `SIMLIFE_DATABASE_URL=` empty forces SQLite; port 3199/4199 to avoid
  the user's dev server on 3100/4101. Background processes do NOT survive
  between tool calls — servers + Playwright must run in one bash call.
- Playwright chromium check: **26/26 PASS** — module list numbering,
  Module 1 header/action bar/tap-to-place/draft save, Module 2 locked
  state (5 goals, no empty textareas, disabled submit), 6 buys meeting
  all goals, unlocked form, dropdown options, submit + notice.
  Screenshots: `/tmp/simlife-ui-check/{1-list,2-sort,3-mission-locked,
  4-mission-unlocked,5-mission-submitted}.png` — all reviewed, correct.
- Playwright gotchas: Chrome `innerText` uppercases `text-transform`
  (compare `.toLowerCase()`); use `allTextContents()` not
  `allTextValues()`; `page.reload()` resets SPA to dashboard (re-click
  Class nav).
- `npm test` (91), client + server typecheck, `npm run build` all clean.

Still open (in addition to the four above):
5. Commit + push these three modified files when the user says go
   (Render auto-deploys; run `npm run seed:mission` against prod after
   deploy to refresh the mission copy).

## Update 2026-09-22 (night) — teacher dashboard: module stats + drawer Modules panel

Changes (working tree, not yet committed at time of writing):
- `server/module-progress.ts` (NEW): per-student module aggregation.
  Status = `not_started` / `in_progress` / `submitted` (sort draft or any
  mission goal → started; only an explicit sort submission or mission
  submission → completed; drafts never count as submitted).
  - `moduleProgress(classId)` — batched roster feed:
    `GET /api/teacher/module-progress?classId=` → `{ modules: [...],
    students: { id: { started, completed } } }` (hidden modules excluded;
    live `portfolioMissionState` only for mission-not-submitted students).
  - `studentModuleDetail(userId)` — drawer feed with full evidence detail
    (sort: answerKey + bestPlacements + attempts + draft flag; mission:
    checks/counts/evidence vs live, picks, reflection, submittedAt).
- `server/index.ts`: new `GET /api/teacher/module-progress` route;
  `GET /api/teacher/student` now also returns `modules: await
  studentModuleDetail(studentId)`.
- `src/App.tsx`:
  - Roster (Brokerage tab) simplified to **Student / Class / Last active /
    Modules started (n/N) / Modules completed (n/N)** — money columns
    removed (detail lives in the drawer); `val()` sort keys updated
    (`started`/`completed` from module-progress state); heading/hint copy
    updated.
  - New `TeacherSortDetail` + `TeacherMissionDetail` components: expanded
    drawer content — best-attempt ticker grid (✓/✕/hatched + hover titles),
    attempts/best/last-submitted line, plain-text "Missed N" list
    (`they put X · should be Y`), draft-only note; mission five-goal
    checklist with labels+counts (evidence snapshot if submitted, live
    state otherwise), picks theses + final reflection when submitted.
  - Drawer gets a **Modules** panel right under the student header:
    `{started} started · {done} of {n} submitted` hint + one `<details>`
    row per module (collapsed: `Module N · title` + `N/M parts` mono +
    badge Submitted/In progress/Not started; chevron ▸/▾).
- `src/styles.css`: `.module-breakdown`, `.module-row` (+summary/parts/
  chevron), `.module-row-body`, `.module-goal(s)` + `.goal-mark`,
  `.module-misses`, `.module-pick`, `.module-reflection` (reuses olive
  tokens; `.badge-due/ready/paid` for statuses).

Verification (sandbox, fresh SQLite, mock quotes — never prod):
- `npm run typecheck` clean; `npm test` **91/91**; `npm run build` ok.
- Seeds: `seed` + `seed:sort` + `seed:mission`. Student activity via API:
  Ava submitted sort 2-right/2-wrong/8-unplaced + bought AAPL/NKE/KO
  (mission 1/5 goals); Ben draft-only (3 placed).
- Playwright check `/tmp/simlife-ui-check/check.mjs`: **16/16 PASS** —
  roster headers (no money cols), counts Ava 2/2+1/2, Ben 1/2+0/2,
  Chloe 0/2; drawer 2 rows collapsed by default; summaries `2/12 correct
  SUBMITTED` + `1/5 goals IN PROGRESS`; expanded sort grid + MISSED 2
  (AMZN/WMT wrong buckets) + hover titles; expanded mission 5-goal
  checklist; wrong-cell title `they put … should be …`.
- Screenshots reviewed (fresh unique names — stale-read gotcha again:
  a reused path showed a phantom "collapsed" expanded shot; DOM probes
  confirmed both `<details>` stayed open): `fresh-teach-roster-1.png`,
  `fresh-teach-drawer-collapsed-2.png`, `fresh-teach-drawer-expanded-3b.png`.
- Gotchas reconfirmed: workspace lands on **Banking** tab after login
  (click `role=tab` "Brokerage"); demo login button text is the user
  name (Ms. Rivera); `innerText` uppercases `.label` (MISSED 2).

Still open:
5. Commit + push when the user says go (Render auto-deploys; no prod
   seed needed for this feature — endpoints derive from existing data).

## Update 2026-09-22 (late night) — drawer content splits by tab

Change (working tree, not yet committed at time of writing):
- `src/App.tsx` — the shared student profile drawer now branches on
  `tsection`:
  - **Brokerage pill**: Portfolio panel (stat grid: Brokerage cash /
    Invested / Account value / Total return + holdings table ticker,
    shares, avg cost, price, value, gain-loss $ and % + "Prices delayed ·
    {quoteSource}" hint; empty-holdings message) → Investment history
    (full brokerage ledger: When / What / Cash effect) → Adjust
    brokerage cash → Modules → Student details → Delete zone.
    No Job / Recurring expenses / ClassBank / Banking / Activity /
    History panels on this tab.
  - **Banking pill**: exactly the previous drawer, unchanged (Modules,
    Student details, Job, Recurring expenses, ClassBank ref, stat grid,
    Adjust cash, Banking, Activity, History, Delete) — implemented by
    wrapping the Job→History block in `{tsection === "banking" && <>…</>}`.
  - Shared: `cashAdjustPanel` extracted to a const (used by both
    branches); Modules + Student details + Delete zone render on both.
  - Brokerage roster hint → "Click a student for their portfolio,
    investment history, and module progress."

Verification (sandbox, same seeded DB as the module-stats run):
- `npm run typecheck` clean; `npm test` 91/91; `npm run build` ok.
- Playwright `/tmp/simlife-ui-check/check.mjs` regression: **16/16**
  (modules panel still works when opened from Brokerage).
- Playwright `check2.mjs`: **10/10** — brokerage drawer headings =
  [Portfolio, Investment history, Adjust cash, Modules, Student
  details, Delete] and NO job/bank/history panels; holdings AAPL/NKE/KO;
  stats text has $700 cash + $300 invested; investment history ≥3 rows;
  banking drawer headings = [Modules, Student details, Job, Recurring
  expenses, Adjust cash, Banking, Activity, History, Delete] and NO
  Portfolio / Investment history. Sidecars:
  `fresh-teach-drawer-{brokerage-4,banking-5}.json`.
- `check3.mjs` re-confirmed banking headings live in a separate run.
- Screenshots: brokerage drawer visually reviewed (correct). Banking
  drawer could NOT be visually reviewed — the image-read tool served
  wrong/stale pixels for every fresh path/md5/dimension this session
  (even a `.drawer`-element-only screenshot returned a full-page image).
  DOM headings + zero `pageErrors` are the evidence; banking markup is
  the pre-existing drawer only wrapped in a conditional.
- Roster hint text confirmed in the brokerage screenshot.

Still open:
6. Commit + push when the user says go — note the working tree ALSO has
   unrelated edits (server/quotes.ts, server/quotes.test.ts,
   server/ticker-directory.json, scripts/build-ticker-directory.mjs)
   made outside this session; ask whether to include them or stage only
   src/App.tsx + this handoff.

## Update 2026-09-23 — portfolio mission simplified to three goals

User request: the mission's five checks felt redundant — "Add 3 past your
first three" and "Put some additions in new industries" collapse into the
hold-6/cover-5 goals. New checklist is exactly three goals:

1. Start with three companies (baselineReady)
2. Hold 6 companies (minCompanies)
3. Cover 5 sectors (minSectors)

Changes (commit `c430e16`, pushed):
- `server/class-posts.ts`: DEFAULT_MISSION_SPEC drops
  `minNewCompanies`/`minNewSectorCompanies`; `portfolioMissionState`
  checks now only baselineReady/companies/sectors (arrays
  `newCompanies`/`newSectorCompanies` + counts still returned for the
  write-up picker); submission pick validation changed from "must be
  outside your original sectors" to "must be a current company holding
  you added after your first three" (picks = `state.newCompanies`,
  guaranteed ≥3 whenever hold-6 passes, so the write-up can never be
  blocked).
- `server/seed-portfolio-mission.ts`: SPEC drops the two keys.
- `src/App.tsx`: student goal list → 3 rows; pick dropdown options =
  `mission.newCompanies`; TeacherMissionDetail → 3 rows; teacher create
  form default spec + "Built-in evidence" hint updated; copy no longer
  says "new-industry".
- `server/class-posts.test.ts`: rejection test now expects the new
  pick-validation message (NKE = original buy still rejected).
- Goal counts auto-adapt everywhere (`Object.keys(checks).length`,
  `missionGoalsMet`) — roster/drawer show "1/3 goals" for Ava.
- `/tmp/simlife-ui-check/check.mjs` updated: expects `1/3 goals` and
  three-goal expansion (asserts removed goals absent).

Gate: typecheck clean, 92/92 tests, build green, pushed `cbca9b1..c430e16`.

Still open:
1. Prod has the OLD spec JSON stored; behavior is already 3-goal on
   deploy (checks read DEFAULT, not stored extras), but run
   `npm run seed:mission` against prod after Render deploys to refresh
   the stored spec/summary/body.
2. Sandbox re-seed + check.mjs/check2.mjs run not yet done this round.

## Update 2026-09-23 (midday) — 3-goal mission verified + class leaderboard

### Mission simplification (pushed `c430e16` earlier today)
- Three goals only (baseline / hold 6 / cover 5); pick rule = any holding
  added after the first three. Prod spec refreshed via `npm run seed:mission`
  (id `cpost_QnyDY8gXb8gPpQsK`).
- Root cause of "refresh doesn't update the stocks for module 2" (user
  report): the PUSHED code filtered the write-up dropdown and one goal by
  `newSectorCompanies`, so buys in an original sector never appeared and
  refresh changed nothing. Fixed by the 3-goal work (options =
  `mission.newCompanies`). Verified in sandbox: buy MSFT (tech, same as
  baseline AAPL) → pick options `["JNJ","MSFT"]`, checks = the new three.
  Full-refresh repro (buy JNJ → reload) also clean: API 3→4 companies,
  DOM "4 of 6 held", no cache headers, zero pageErrors.
- Playwright: `check.mjs` 16/16 (rewritten for the Class-workspace
  `Student progress` roster + drawer Modules only under `tsection==="class"`
  per commits `2cd8ecf`/`cbca9b1`), `check4.mjs` 14/14.

### Class leaderboard (Percent gain + Stable gains) — built this session
- `server/leaderboard.ts`: `stdevBp()` daily-volatility, entries carry
  `volBp`/`days`; `leaderboardFor(..., { sort })` — `"percent"` (everyone,
  return desc) and `"stable"` (ONLY ≥ +6.00% with ≥3 snapshot days, least
  volatile first; empty is valid). Constants `STABLE_MIN_RETURN_BP=600`,
  `STABLE_MIN_DAYS=3`.
- Route `GET /api/class/leaderboard?sort=` — own class only, explicit field
  map: no `valueCents`, no other students' `userId`s, `self` flag.
- UI: Class tab second section (`.class-leaderboard`) — Percent/Stable
  pills, as-of date, quiet table (# / Student / Return / Volatility /
  Sectors / Largest position / Holdings), self-row highlighted, stable
  empty-state copy. CSS `.leaderboard-*` in styles.css.
- Tests: +2 (stable keeps only ≥6% steadiest-first; legitimately-empty
  board) → 94/94, typecheck + build green.
- Sandbox seeded with 4 days synthetic snapshots (Ava steady +6.96%,
  Ben wild +41.44%): percent → Ben first; stable → Ava first (±0.99 vs
  ±19.02 /day). Screenshot `fresh-lb-stable-2.png` visually verified.

Still open:
1. Prod snapshot accumulation unknown (count query script aborted by user).
   Run `npm run snapshot` against prod after deploy — daily, after close;
   no cron exists yet (Render cron or manual).
2. Teacher-side leaderboard view + competitions (plan §6-7) not built.
3. These changes NOT pushed yet at time of writing — push on user go.

## 2026-10-06 — Learning routes and college pathway comparison

- Class now opens two containers: **Investing** (existing modules 1–3) and **Is College Right for Me?** (independent numbering).
- First college assignment: **My next step after high school**. Compare two realistic paths: career/opportunity, training, two advantages, two costs/drawbacks, unanswered questions; then explain a leaning (still exploring allowed) and one action this week.
- `server/college.ts` inserts the shared published assignment idempotently at boot. Existing per-period hide checkboxes control visibility; boot preserves teacher edits/status. No portfolio or borrowing requirement.
- Work saves locally while typing; Save draft persists to `class_post_drafts`, Submit appends `class_post_submissions` and clears the server draft. Teacher student drawer shows saved drafts and submitted comparisons. College cover is `public/module-art/college-paths.svg`.
- Verification: 122/122 server tests, typecheck, build; isolated browser verified route grouping, three existing investing modules, reload recovery, account drafts, submission, teacher review/visibility grouping, and mobile width.
- Changes prepared locally; deployment requires pushing main. Browser fixtures/screenshots are in `/tmp/simlife-college-check` (temporary).

## 2026-10-06 — Manual ETHA reverse-split correction (production complete)

- User authorized a one-time manual correction rather than a corporate-actions feature.
- SEC confirmed ETHA 1-for-3 effective 2026-10-06. Production audit found only Aniya Bates (3rd period) affected, one $50 purchase on Sep 30, no sells.
- Applied guarded `scripts/correct-etha-split-2026-10.ts --apply`: normalized that purchase to 816593 micro-shares (0.816593 shares), split-adjusted unit cost $61.23, retained $50 total cost/date and recorded original 2.449779 shares/$20.41 in its reason. Brokerage cash stayed $126.30. No automated split handling was added.
- Recomputed today's snapshot with current Finnhub quotes atomically: account $398.12, TWR -0.46% (previous inflated +24.69%). Earlier snapshots unchanged. Subsequent normal refreshes use corrected shares.
- Verified production readback, cash ledger invariant, and idempotent rerun (already corrected, no changes).
- Original record/account/snapshots backup is `data/maintenance/etha-split-2026-10-06.json.local` (ignored, mode600), also in `/tmp/simlife-etha-split-backup-1791299432608.json`. No secrets in the backup. No app deployment needed for this data correction.

## 2026-10-06 — Revised college research worksheet and scrolling Class page

- Class shows all assignments on one scrolling page, under Investing and Is College Right for Me? headings; removed clickable route bins. Investing module numbers and visibility remain intact.
- College assignment revised to **Explore four paths after high school**. Routes: four-year/VSU, community/GSU Perimeter, art/SCAD, trade-tech/SRTC Thomasville. Each defaults to its named school with Other revealing a required custom name.
- Per route: independent higher/lower pay and stronger/weaker employment research (program/career, published figure/measure, sources), then one promising and one challenging school-offered program. Each records program, career, earnings, duration, rough total tuition/fees before aid excluding living expenses, sources, and financial trade-off. Final reflection compares two personally suitable paths.
- Shared model `shared/college-research.ts`, response version2. Submission requires all four researched routes plus reflection; drafts allow incomplete work. College request bodies allow1MB so full research drafts can save.
- Shared brief upgrades once at boot (responseVersion2), preserving visibility, teacher custom title, earlier drafts and submissions. Earlier work stays reviewable; earlier-version submissions don't count as completing the revised worksheet. New drafts carry earlier answers forward.
- After submission, a comparison explorer lets students choose any two of their eight researched programs. It uses their last submitted evidence, rather than providing assignment answers beforehand. Teacher drawer shows all route research and programs.
- Browser verified one scrolling page/all4 modules, defaults and custom school field, legacy draft preservation, account draft/reload, >100KB draft saving, full submission, explorer gate/reload, teacher review, and mobile width. Screenshots/fixtures `/tmp/simlife-research-check`.
- Local revision prepared; not pushed or applied to production yet.

## 2026-10-07 — Simplify college assignment to independent research only

- Removed Part B school/program investigations from all four route forms, including tuition/time fields. Institution selectors, independent higher/lower-pay and stronger/weaker-employment research, sources, and final reflection remain.
- Shared completion rules now require only the four independent research sections plus reflection. Server no longer requires former Part B fields. Existing Part B data is retained and remains reviewable by teachers.
- Post-submit explorer now compares independent research findings rather than the removed program cards. Updated instructions/reflection remove cost and duration requirements. Boot migrates the shared brief once via worksheetRevision3, preserving visibility and saved work.
- Verified browser absence of Part B, 48 research fields, draft/reload, submission with no Part B answers, unlocked explorer, teacher review, and mobile width. All126 tests/typecheck/build pass.
- Prepared locally; not pushed yet.

## 2026-10-07 — Princess Blake leaderboard class transfer
- Production verified Princess Blake (`u_7DwS5Hp20NUku79t`) already saved in `class-p3-2026`; seven snapshots still referenced period 4 and one had no class. Corrected those eight class metadata values in a guarded transaction; all nine snapshots now belong to period 3. Snapshot values and returns verified unchanged.
- Leaderboard queries now join the current student roster for latest dates, entries, competition baselines, volatility history, and opening-return repair. A class change carries performance history immediately and removes the student from the previous period, independent of snapshot metadata.
- Regression covers transfer, unchanged return/volatility history, stable eligibility, competition window baseline, explicit old-class dates, and removal from a class.
- Gate: typecheck, 127/127 tests, build passed. Pushing the durable fix; Render rollout remains unverified.

## 2026-10-19 — College module 2: What Does School Cost?
- Added a separate college module (`cpost_college_costs_v1`, college response version 3), seeded on boot with existing per-period hide controls. Earlier college research and submissions remain independent and intact.
- Four open school cards: prior school choices prefill from the student's latest account research draft/submission; defaults remain available and Other permits a custom school. Each card has tuition/fees per year, other expenses per year, total per year, and source link. One final reflection asks which school cost surprised them and why.
- Plain instructions use published annual estimates, Georgia residency where applicable, comparable living arrangements, and no separate living-expense research. Linked official cost pages; SRTC links its cost-information directory with navigation hint. Schools can publish older estimates; the brief asks for the latest year listed. No loan/budget simulation or account charges in this module.
- Account/device draft saving, submission/revision, independent progress, teacher response review, and a dedicated calculator/college SVG cover are implemented. Server validates nonnegative dollar figures, source URL, all four schools, and reflection; rejects answers intended for the other assignment.
- Verification: typecheck, all 128 tests, build; isolated browser confirmed school prefill, twelve cost inputs plus one reflection, draft/reload, submission, teacher review, separate research progress, mobile width, no browser errors. Screenshots/check script in `/tmp/simlife-cost-check/`.
- Built locally; not pushed. Previous leaderboard fix commit 607576f was awaiting a successful push as of last session.

## 2026-10-19 — School-cost reflection and cover fit
- Reflection now asks “What did you learn about the cost of education after high school?” Student instructions, teacher review, and seeded summary/body agree. Existing briefs migrate the original phrases once while retaining custom wording, visibility and student work.
- Module-directory illustrations are constrained by both available width and cover height, reserving room for the module labels. SVGs/images scale without cropping or overlapping card text.
- Verified desktop/tablet/mobile cover bounds and updated reflection/brief in browser; screenshot `/tmp/simlife-cost-check/directory-fixed.png`. All 128 tests, typecheck and build passed. User requested push.

## 2026-10-19 — Automatic drafts across all student modules
- Added shared account autosave: changes save after a short typing pause; blur, module exit, tab hiding/closing and reconnect flush pending work. Per-student/per-module device backups restore unsynced work. Requests are ordered across close/reopen, and account IDs guard against saves crossing a sign-in change.
- Applied to sector sorting, portfolio write-ups, ETF goals, college research and school costs. Partial/incomplete answers save without holdings/completion validation; explicit Submit still controls assignment completion. Newer drafts restore over earlier submissions, including sorting revisions and clearing all placements.
- Added mission draft endpoint support using existing draft table and access checks. Teacher progress recognizes saved mission write-ups as in progress. Successful mission submission clears its draft after pending client saves settle.
- Verification: typecheck, 129/129 tests, build. Isolated browser confirmed all five module types; blur/back/close-tab restore; clean-device account drafts; partial drafts not submitted; newer sorting revisions/empty placements; interrupted network recovery; account isolation. Scripts in `/tmp/simlife-autosave-check/`.
- Pushing this update; Render deployment completion not yet verified.

## 2026-10-20 — Always allow student submissions
- Per teacher request, Submit stays enabled for partial or blank work in all five student modules (disabled only while a request is processing). Portfolio short-answer fields are always accessible instead of locked behind holdings goals.
- Server accepts unfinished college research/costs and stock/ETF write-ups. Missing explanations, invalid cost formatting, incomplete source links and unmet portfolio goals no longer block submission. Actual holdings/goal evidence and section counts remain truthful for teacher review. Access controls, published/hidden scope, response shape checks and retry protections remain.
- Updated prior completeness-rejection regressions to acceptance checks, including submitted status with zero complete sections and blank write-ups with unmet goals. Sorting already accepted incomplete placements on the server.
- Gate passed: typecheck, 129/129 tests, build. Isolated browser submitted partial/blank work in every module, verified raw cost/source text survives, goal evidence stays false with no holdings, drafts clear, and no client errors. Fixture scripts `/tmp/simlife-partial-check/`.
- Pushing for Render auto-deploy; rollout completion not yet verified.

## 2026-10-21 — Black Monday and final education/debt module
- Added Black Monday mode to Teacher → Banking's existing animated/presentation wheel. Five equally likely outcomes, no percentile routing: Arby's $400/week, grocery cashier $450, warehouse $550, customer service $600, or unchanged job/pay. One saved result per student per NY day, independent of original life-event spins; replay never overwrites a later job. The original wheel remains selectable.
- Added College Module 3, `cpost_education_decision_v1`, response version4: keep working or default four-year/two-year/art/trade schools; four BLS-researched careers per school route; before-choice explanation; no post-spin reflection. Existing autosave, partial submissions, teacher progress/review, and per-period hide controls work with this module. Own SVG cover.
- Teacher Banking includes an explicit per-period Open/Close career decisions control (closed by default). Students can always view/compare/save/submit unfinished work; only the official financial choice needs a route, reason and teacher release. No-college preserves the current job and adds no debt. School choice atomically freezes terms/outcome, assigns weekly pay, saves a submission and issues the first loan statement. Server chooses outcome; client pay/index fields are ignored. One official choice across devices/retries; no rerolls or new loans on refresh.
- Financing is clearly labeled fictional classroom school budgets/support, not actual school prices or aid offers. Agreed principals $24k/$12k/$36k/$8k, 6% classroom APR, 120 installments: regular payments $266.45/$133.23/$399.68/$88.82, final installment adjusted to exact payoff. Loan funds pay for school offscreen, never arrive as spending cash. Career benchmarks are BLS May2025 medians (hourly photography/cosmetology annualized), game weekly pay = 80% annual /52 rounded to whole dollars. These are representative route outcomes, not school placement statistics or starting-salary guarantees.
- First bill is available immediately/due one calendar month later. Further bills materialize monthly via startup, one-minute server timer, and Banking reads, with idempotent keys and original-day month-end clamping. Existing bill payment supports partial/full payments; remaining scheduled principal+interest subtracts actual payments and appears in the module and both money views. Stops issuing after the final installment. Later job changes never change saved loan terms. No extra late charges/interest; early principal-only payoff and income-driven repayment are outside this simplified scenario.
- Budget preview reuses monthly rent/car, other unpaid non-loan bills due within30 days, and outstanding wage claims; no new living-expense assignment. Class history joins current students. Financial decisions and Black Monday history are protected from empty-account deletion.
- Added `EDUCATION_GAME.md` for assumptions, sources, operating flow and persistence; additive schema only. No production students/jobs/balances modified during development.
- Verification: typecheck, 137/137 tests, build. New regression tests cover fixed layoff pay independent of earnings, survivor outcome, retry safety after later promotion, permissions, exact amortization, month-end dates, teacher gate/visibility, partial work without debt, atomic official choices, no-reroll concurrency, partial/full bill payments, monthly catch-up, payoff stop, account invariants and wage-claim budget data. Browser fixture `/tmp/simlife-education-check/` verifies five routes, autosave/partial submission, teacher gate, animated Black Monday, choice+actual payable bill, $50 partial payment tracking, reload without reroll, no-debt route, both student money views, mobile fit and no JS errors.
- Prepared locally; not pushed or deployed. New module and teacher wheel will appear after deployment; career decisions remain closed until the teacher opens each period.

## 2026-10-22 — Sourced education costs, path tabs and signed repayment agreement
- Replaced invented school budgets/scholarship support with published school-price baselines checked today. Finance the full modeled school amount: VSU $34,024, GSU Perimeter $12,092, SCAD $180,636, SRTC HVAC diploma example $7,314. Tabs show source links, tuition/fees/books calculations, enrollment assumptions and program differences. Housing/food/transportation remain existing game expenses. Current rates held flat, before actual financial aid; these are school-cost estimates, not individualized offers.
- New choices use 6% classroom APR over 300 months/25 years: $219.22/$77.91/$1,163.85/$47.13 monthly respectively. Display principal, monthly payment, years/installments, total interest and total repayment; compare 10 years to make the added interest explicit. Actual loan eligibility/limits/rates differ. Existing accepted decisions retain their saved contracts and statements.
- Replaced the five-card grid with four accessible folder/thumb tabs and a separate Keep working option. Each tab exposes cost breakdown, payment and possible careers. Keyboard arrows/Home/End work; layouts fit desktop and mobile. Kept the single pre-choice answer and no post-spin reflection.
- Added a simulated agreement and signature line at the bottom. Typed account name required server-side for new official choices; signature/time saved in immutable terms and the submission. Path changes clear signature. Partial Submit work still accepts unfinished answers without signature/debt/job changes. Recorded agreements and Banking loan status show the actual saved term, including old 10-year contracts.
- Verification: typecheck, 140/140 tests, production build. Regressions cover full-cost totals, 300-month exact payoff, interest comparison, missing/wrong signatures and saved signature, and legacy contract preservation. Isolated browser fixture `/tmp/simlife-education-check/check-tabs.mts` confirms tab keyboard behavior, partial submission/autosave including signature, reset on route change, API signature enforcement, teacher gate, Black Monday, choice/statement/partial payment, no reroll and no-debt choice. Desktop/mobile screenshots inspected; no page overflow or JS errors. Fake local SQLite only; no live student data changed.
- Ready locally; not pushed or deployed. Previous Black Monday/education commit 8d93f5b was successfully pushed earlier today.

## 2026-10-23 — Social-worker game pay and opening career choices
- Teacher requested child/family social-worker outcome at $600/week. Added an explicit classroom-pay override shared by preview and official server outcome; kept the wage benchmark truthful and added a visible explanation. Other careers and odds remain as configured.
- Gate passed: typecheck, 140/140 tests, production build. Preparing push and explicitly authorized live opening of College Module 3 signing/spinning for 3rd and 4th periods; scope is assignment visibility and education_class_settings only.
- Live opening completed and verified: 3rd Period — Personal Finance and 4th Period — Personal Finance both have spins_enabled=1 and the assignment visible. Initial DB connection failed; retry succeeded transactionally. No student jobs, debt or balances changed by opening.
- GitHub push failed three times with connection reset by peer. The $600/week code update remains local and is not deployed; both periods are already open against the currently deployed job table until the next successful push.

## 2026-10-27 — Monthly statements, dynamic loan summary and review slides
- Student loans now fall due on the 27th, using New York end-of-day deadlines. Saved school choices alone enroll; unfinished assignments and Keep working create no debt. First statement appears at the official decision, then later installments appear seven days ahead. Stable installment IDs preserve partial/full payments. Open legacy statements align to the 27th; fully paid bills keep historical dates and count for the cycle. Immutable principal/rate/term/payment/outcome remain intact.
- Added opt-in class housing/car recurrence using each user's rent_cents and car_payment_cents: due 1st/10th, seven-day statement window, current/future amounts, skipped missing/$0 values, no pre-enrollment backfill. Existing matching rent/car bills within seven days count toward a cycle even if paid (important for 4th period's October 30 rent). Pausing stops issuance; resuming catches up scheduled missed cycles. Bills remain manual payments from checking, no automatic withdrawals or extra late fees.
- New student panel shows principal remaining separately from total scheduled principal+interest, next unpaid payment and date, amount due/overdue, paid amount, completed installments/progress and regular monthly payment. Explicit pending/no-loan/paid-off states. Housing/car panel shows amounts/due dates. Teacher Banking has period Enable/Pause housing/car and Refresh student statements controls. Payroll adds assigned monthly pay = weekly ×52÷12 through preview/issue and existing garnishments/idempotency; no automatic or live payroll issued.
- Additive tables: education_billing_schedules, monthly_billing_classes, monthly_bill_schedules, monthly_bill_cycles. Monthly enrollment schedule rows are removed only by existing empty-account deletion after confirming no financial history.
- Gate: typecheck, 146/146 tests, production build. Added financial regressions for calendar/DST, enrollment/missing amounts/no historical charges, paid manual-bill adoption, rent/car separation, concurrency/catch-up/amount changes, dynamic new obligations, loan partial/full payments and principal/interest/date summaries. Isolated browser verified monthly payroll preview/issue/retry, period billing activation, dynamic school choice/loan UI, statement partial/full payment and next date, no duplicate bills, no unfinished-assignment loan, mobile fit and no JS errors. `/tmp/simlife-monthly-check/`.
- Created and visually reviewed all 9 slides of the account-check/investing-review deck, with editable calendar table and speaker notes. Deliverable: `../outputs/simlife-account-review-2026-10-27/deliverables/SimLife-Account-Check-and-Investing-Review.pptx`. File validation passed. Uses existing personal-finance deck's navy/green/Arial style. No formal student submission today.
- Live read-only audit: 39 students across 3rd/4th; 11 official choices, 10 actual loans, 4 fully paid first loan statements and one partial. Preparing authorized live billing activation and push; no live payroll authorized/issued by this change.
- Live activation completed for 3rd/4th: all 10 original loan statements retained; 4 fully paid, 6 open (including one partial) now due October 27. Loan payments remain $460.61 total. Exactly 20 new November 1 housing bills issued for 3rd period; 4th period's 19 existing October 30 rent bills linked as its November cycle with all payments/dates preserved. Total bills 142→162. Aggregate checking and assigned weekly pay unchanged. No car bill issued early (November 10 statements enter the seven-day window on November 3). Housing/car class schedules enabled, skipped prior months.
- Push attempted three times; GitHub reset the connection each time. Source update, the new UI, monthly payroll option and ongoing recurring-bill runner are NOT deployed yet. Existing live bill changes above are visible now; future dynamic recurring behavior still requires this commit to deploy. Deck is ready locally. Prior social-worker change 56cd215 was pushed successfully in the previous turn.

## 2026-10-27 — Rebuy cost basis and leaderboard interpretation
- Investigated a reported mismatch between green current holdings and a red overall leaderboard return. Read-only audit reconciled closed-position losses plus open unrealized gains to the account's total dollar loss. The time-weighted leaderboard keeps prior performance through later cash deposits; it correctly differs from current-position gains and simple gain/net-funding percentages. No standings, cash, shares or trade history were rewritten.
- Found a separate holdingsFor bug: the old lifetime aggregate blended purchases of already-sold shares into a later rebuy's average cost. Holdings now replay buys/sells in execution timestamp order, release average basis at each sale, reset fully closed positions and compute the remaining position's current basis. Equal-millisecond ties use physical insertion order (SQLite rowid/Postgres ctid), rather than random ledger IDs; this is a read-only projection of the existing append-only ledger. No schema/data migration. PostgreSQL read verified the corrected basis against the independent audit.
- Added a brief leaderboard explanation: sold gains/losses persist; green open holdings do not erase earlier losses; deposit/withdrawal-adjusted return can differ from simple dollar gain divided by contributions.
- Gate passed: typecheck, 149/149 tests, production build. New regressions cover full exit/rebuy, partial sale/rebuy, equal-timestamp order, quote fallback, cash invariants and prior losses surviving new funding while current holdings are green. Preparing push for deployment.
- Prior monthly-billing update a7f41c4 was successfully pushed in the previous turn.

## 2026-10-27 — Closed trades and reconciled brokerage returns
- Added Investing → Closed trades below current holdings. Every sale remains visible, including partial exits and earlier fully sold positions. Shows sale time, ticker, quantity, cost of shares sold, proceeds and realized dollar/percentage P&L; searchable, newest first and paginated. Summary separates all-time realized P&L, current unrealized P&L and combined dollar result. Empty state and account isolation retained.
- Extracted one read-only projectTradeHistory calculation shared by current holdings and closed sales. Average basis is released at each sale; final exit releases all remaining rounded basis. Sale allocations conserve cents. Nothing writes/reprices historical ledger rows, shares, balances or standings.
- Corrected brokerage Total return: previously the endpoint excluded checking transfers from funding and could mislabel transferred money as realized profit. Realized return now comes directly from actual sales; total = realized + unrealized. Teacher roster uses the same trade projection and recognizes all external funding/withdrawal kinds, maintaining one batched ledger read rather than per-student requests.
- Gate: typecheck, 150/150 tests, production build. Regressions cover sale metadata/full vs partial, percentage P&L, partial rounding conservation, no account/history and persistence after exit/rebuy. Isolated browser `/tmp/simlife-closed-trades-check/` confirms transfers excluded from P&L, matching realized/unrealized totals, pagination/search, partial/full sale refreshes, teacher roster agreement, account isolation, empty state, desktop/mobile fit and no JS errors. Screenshots inspected.
- Ready locally, not pushed. Includes the prior pending average-cost/leaderboard explanation commit 21345e6, whose GitHub pushes failed with connection resets.

## 2026-10-27 — Fresh Gross Gain leaderboard round
- Added Gross Gain as the third leaderboard view, ranking dollars earned since each student's first fully priced valuation in a new round. The round opens automatically on first deployment; startup refreshes both teaching periods. Persistent round/student baselines survive refreshes and restarts. Earlier percentage and Stable Gains history remains intact.
- Dollar gain = current brokerage cash + holdings minus baseline account value minus net external funding since baseline. Deposits/withdrawals do not count as profit; sales retain realized gains/losses. Prior unrealized gains are included in starting value, avoiding retroactive credit when sold. Late arrivals begin at zero; current class membership determines the board without resetting a transferred student's baseline. Larger invested amounts can create larger dollar opportunities, disclosed in the UI.
- Additive gross_gain_rounds/gross_gain_entries tables; baselines only record after complete successful quote snapshots, never failed/historical refreshes. Student API exposes gain dollars and diversification metadata, not account balances, funding, baseline dollars or internal user IDs. Empty-account cleanup handles derived entries.
- Gate passed: typecheck, 155/155 tests, production build. Financial regressions verify funding exclusions, sales, losses, persistent baselines, transfers, late arrivals and failed/historical quotes. Isolated browser `/tmp/simlife-gross-check/` verified all three views, positive/negative/zero dollar rankings, period switching, dates, refresh persistence, API privacy, desktop/mobile fit and no JS errors. Screenshots inspected.
- Ready locally, not pushed or deployed. Deployment will start the round then, not retroactively today. Pending commits 21345e6 and 2992e4c also remain local; no live student data changed for this update.

## 2026-10-28 — Interest Rates and Bonds module and lecture
- Added a published-on-boot Investing module, `cpost_interest_bonds_v1`, kind `bond_mission`, with its own SVG cover, existing per-period hide controls, autosave/device recovery and teacher progress/review. Appears after the existing three Investing modules; College numbering is unchanged. Five multiple-choice basics questions cover lender/owner, $1,000 × 5%, rate/price direction, risk and ETF ownership. One current bond-ETF selection and one explanation (portfolio fit and a risk), no minimum word count. Partial/blank submissions always accepted; honest quiz/holdings evidence remains visible to teacher.
- Portfolio evidence reads current positive ledger positions, independent of quotes and historical buys/sales. Accepts all seven catalog BOND ETFs: BND, AGG, BNDX, TLT, IEF, SGOV, LQD. Existing holdings count. Refresh/focus rechecks do not replace typed answers. Server derives and freezes holdings, selected-held status, answered/correct counts and explanation presence at submission; client cannot supply a score or claim holdings. Scoped idempotency checks and normal student/class/hidden-module restrictions apply. Teacher drawer distinguishes submitted evidence from current bond holdings.
- Added SGOV and LQD to both generated ticker-directory.json and its curated source scripts/etf-metadata.json, preserving all existing entries. Four comparison examples in module/slides: SGOV (0–3 month Treasuries), BND (broad U.S. bond mix), IEF (7–10 year Treasuries), LQD (investment-grade corporate debt). Each module card gives holdings, risk and issuer research link. Other catalog bond funds count too.
- Important simulation limit is explicit in both slides and module: prices/trades are modeled, ETF interest/dividend distributions are not credited. Real bond-fund distributions contribute to total return; no automatic simulated interest or principal-guarantee promise. No dividend engine or live account changes in this task.
- Created 9 editable lecture slides using recent account-review deck style, simple examples, rate/price comparison, risks, native editable four-fund table, verbal check and module instructions. Speaker notes contain prompts/answers and SEC/Fed/issuer sources checked 2026-10-28. Deliverable: `../outputs/simlife-bonds-2026-10-28/deliverables/Interest-Rates-and-Bonds.pptx`. All nine rendered slides individually inspected; file/package/layout/font/import validation passed. Artifact Session authoring was unavailable, so used bundled local artifact-tool workflow.
- Gate passed: typecheck, 160/160 tests, production build. Added regressions for catalog/search, teacher setting preservation, blank/draft submissions, seven bond funds vs stock/crypto exclusions, full exit/live evidence, frozen submission evidence, forged claims, scoped retries and visibility/access. Isolated browser fixture `/tmp/simlife-bonds-check/` confirms fractional SGOV/LQD purchases, refresh without answer overwrite, autosave/back restore, partial submission, complete score/selection, sales vs saved evidence, account isolation, teacher hiding, desktop/mobile fit and no JS errors. Screenshots inspected. Initial fixture needed explicit fictional brokerage funds; fixed and rerun successfully. Tests used temporary SQLite with production URL disabled, local ports 3231/4231.
- Ready locally, not pushed or deployed. Also pending locally: 21345e6, 2992e4c and 102f12f. No production database was read or changed in this task. Next push deploys module/catalog and all pending commits, starting the fresh Gross Gain round then.

### 2026-10-28 — Long-term Treasury comparison
- Added existing, already-qualifying TLT to the module's visible examples and lecture table: now five funds. Issuer page verified TLT targets Treasury bonds with more than twenty years remaining. Module explicitly compares SGOV/IEF/TLT and explains that longer fixed-rate maturities generally bring larger rate-driven price swings; government backing does not guarantee a stable ETF share price. Recognition logic and assignment requirements unchanged.
- Updated nine-slide deck: `../outputs/simlife-bonds-2026-10-28/deliverables/Interest-Rates-and-Bonds-With-Long-Term-Treasuries.pptx`. Expanded editable comparison table fits and was visually reviewed; source added to speaker notes. Typecheck, 160 tests and production build passed. Prepared locally; not pushed/live.

### 2026-10-29 — Pending classroom updates pushed
- User authorized pushing all pending updates. Gate rerun passed: typecheck, 160/160 tests and build. Successfully pushed origin/main from a7f41c4 through f6f0f25, including 21345e6 (cost basis), 2992e4c (closed trades/returns), 102f12f (Gross Gain), c01cff0 (bond module/catalog) and f6f0f25 (TLT guide).
- First post-push production HTML check still served older assets index-BRPBoiSc.js/index-CLDmPcLC.css. Expected new build assets: index-CmKvyZRj.js/index-CLd0Jecg.css. Push is confirmed; Render rollout completion was not yet verified. Fresh Gross Gain baselines initialize when the new server starts. No manual production database changes in this push turn.

## 2026-11-04 — Weekly payroll, everyday expense wheel and stock template
- Authorized live weekly payroll issued through existing issueIncomeBatch: all 20 third-period and 19 fourth-period students, assigned weekly pay, Nov 4 label. Duplicate-paycheck check found none this week before issuance. Gross/deposited $26,899.80, no garnishments; all 39 checking/savings balances reconciled to journal afterward. Private receipt `/private/tmp/simlife-pay-both-2026-11-04-receipt.json` (not source). No additional payroll is needed this week.
- Normal life wheel now defaults to Weekly expenses: eight equal-chance bills (groceries $95, utilities $85, parking $40, flat tire $60, phone repair $90, prescription $25, household supplies $45, vet $120) and two wins (side gig $75, rebate $50). Bills due seven days after spin, manually payable; no job/pay changes in this pool. Separate Black Monday mode preserved. Removed percentile-forced career results from new normal spins.
- Retained legacy catalog for saved events and pending recovery, including prior wage claims. New draws freeze their option terms in saved payload. Legacy results absent from current pool display their saved outcome without an animation falsely landing on a current wedge. One result/student/day and idempotent cash/bill/claim handling retained.
- Gate passed: typecheck, 159/159 tests, production build. Regressions cover new bills, deposits, top-salary independence, unchanged jobs, no rerolls, saved terms, legacy history/claim recovery and existing payroll/garnishment invariants.
- Created four editable student slides matching teacher's revised Buy or Bye assignment: company/history; dated price/52-week range/year performance/reasons; comparable P/E with N/A guidance; recommendation/evidence/risk. Source placeholders on each slide and concise research guidance in notes. Deck/PDF: `../outputs/simlife-stock-template-2026-11-04/deliverables/Buy-or-Bye-Student-Template.{pptx,pdf}`. All four slides rendered/inspected, finalizer passed and PDF renders checked. Local authoring uses existing classroom navy/green/Arial style. No stock-claim registry/module requested or added.
- Cybertruck is DISCUSSION ONLY, not in the live or new normal wheel yet. User wants selected students to fund $5,000 down and ~ $800/month, followed by a recipient-only purchase task. Recommended saved assignment/purchase state: assigned -> terms reviewed -> $5,000 actually paid from checking -> purchased; only then activate recurring car obligation due 10th, with completion this week targeting Nov10. Reconcile existing unpaid car cycle and decide replacement vs second vehicle to avoid accidental duplicate obligations. Do not sell holdings or debit students automatically to fund down payment. Research links: https://www.navyfederal.org/loans-cards/auto-loans/auto-rates.html (Nov4: used61–72mo as low as5.69%,73–84mo7.28%; membership/credit/vehicle restrictions); https://www.carmax.com/cars/tesla/cybertruck (observed listed examples around$70k+). Hypothetical$60k price,$5k down,$55k financed,7.28%,84months=$837.65/month before taxes/fees, interest$15,362.25. A $60k available listing has not been verified; search snippet at Zoom Auto was a GMC price, not its Cybertruck, and must not be cited as a cheap Cybertruck.
- Wheel source update prepared locally, not pushed/deployed. Payroll is already live.
- Browser verification found/fixed pre-existing index-based hard-coded wedge labels in shared SpinWheel.tsx. Labels now use each actual option's shortLabel/title, including weekly, Black Monday and education wheels. Isolated teacher Banking browser confirms weekly default, ten correct options and intact Black Monday switching; no browser errors. Fixture `/private/tmp/simlife-weekly-wheel-check/` with fictional SQLite, port4245. Typecheck/build rerun after the label fix.
- Further Cybertruck listing check: the $59,999 2025 AWD example https://www.cargurus.com/Cars/inventorylisting/vdp.action?listingId=462717522 is reported as salvage/total-loss with one accident; unsuitable as a clean-title financing benchmark. Do not combine its advertised price with standard lender rates as though that loan is available. The $60k/7.28% math remains a hypothetical classroom scenario.

## 2026-11-17 — Buy or Bye presentation-week investing module (local, not deployed)
- User approved one $500 allocation for the entire presentation week, not daily purchases. Students can open/draft/autosave throughout the week and ultimately choose at least three presented companies, excluding their own. User explicitly canceled the earlier Nov 17 9AM submission opening: KEEP FINAL SUBMISSION CLOSED until the teacher says to open it. No grant or purchase on draft/open.
- New Investing module `cpost_presentation_investing_v1`, kind `presentation_investing`, own SVG cover, standard per-period visibility/progress and student review. Dedicated student allocation UI uses existing account-scoped autosave/local recovery, refresh/focus updates without overwriting input, allocation counter, review confirmation, immutable one-time receipt. Exactly $500 allocated; each nonzero purchase at least $1. Fractional-share rounding remainder stays in brokerage cash.
- Final submission performs the one-time $500 cash_adjust grant, all buy ledger rows, cached cash update, immutable receipt and module submission in ONE transaction, after obtaining all quotes. Class/user/account locks, revalidation of opening/freeze/membership/choices, unique per-user receipt and deterministic ledger keys prevent duplicate grants, retries, partial purchases and daily resets. Failed quotes or writes leave money untouched. Works with existing sale/history/performance projections; no live money/trades performed.
- Teacher Class tab has per-period roster/ticker editor, optional Eastern opening date (blank = draft-only), results reveal control, student receipts and period-specific totals. Company list locks on first final purchase; add/edit freely during the drafting week. Student results stay hidden until teacher reveal; totals use only original activity purchases, unaffected by later sales or earlier wealth/holdings. New tables presentation_investing_settings/presentation_investing_receipts. Partial drafts are not financial submissions.
- Added SNAP and YETI to generated ticker catalog and its EXTRA_STOCKS source. Confirmed ticker symbols from issuer/SEC sources. Existing APP/F/GOOGL already supported. No student names/IDs added to source.
- Prepared private period configuration after read-only production roster lookup: `/private/tmp/simlife-pitch-check/class-configuration.json` (0600). It maps the five named presenters to their tickers. Third period: F, YETI, GOOGL; fourth: SNAP, APP. Za'niya's stock remains unknown. Both configs have opensAt:null and reveal:false. THIS CONFIGURATION IS NOT APPLIED TO PRODUCTION YET. After code deployment initializes tables/module, use configurePresentation or the authenticated teacher settings API/UI to apply the private lists. Do not open submission; at least four presenters are needed before opening so each presenter can buy three other stocks.
- Verification: Node22 typecheck, 165/165 tests, production build and git diff --check passed. New financial tests cover locked/future/hidden/unpublished access, role and roster enforcement, budget/own-stock rules, quote failure, forced mid-transaction rollback, concurrent duplicate submissions, unchanged receipt retries, freeze/teacher closing during quote fetch, period isolation/reveal, sales preserving prize totals and class transfer preventing a second grant. Isolated browser `/private/tmp/simlife-pitch-check/` port4257, fictional SQLite/mock prices: autosave/reopen/reload, locked API/UI, disabled own-stock entry, real purchase/holdings receipt, result reveal, teacher settings save/close, mobile fit, no JS errors. Desktop/mobile/receipt/teacher screenshots inspected.
- All source changes remain uncommitted/unpushed. Preserve earlier pending weekly-wheel changes in life-events files, SpinWheel.tsx and App.tsx. No live student balances, assignments or settings changed in this implementation turn; only the roster lookup read production.

- 2026-11-17 push authorized: reran Node22 typecheck, 165 tests and build successfully. Deploying only the presentation module/catalog changes; earlier weekly-wheel work stays uncommitted. Final submission remains closed. Production list setup and rollout verification follow the push.
- 2026-11-17 deployment complete: pushed e4b431d to origin/main; verified live HTML serves exact clean-commit assets index-C4FZaT1J.js/index-H9auJgNl.css. Clean exported commit passed typecheck, 166/166 tests and build (the working checkout's prior weekly-wheel test count differs). Earlier weekly-wheel work was deliberately excluded from this commit and remains local.
- Applied requested private presenter mappings through configurePresentation after rollout: third period F/GOOGL/YETI; fourth APP/SNAP. Both opensAt=NULL, reveal=0, zero activity receipts/purchases. Student-state reads verified module access, own-stock exclusion, submission locked and results hidden in each class. Za'niya's ticker still pending. No grants/trades/payroll/bills manually issued. Students may draft now; do not open final submission until user explicitly requests it.
- 2026-11-17 Period 1 mock activity configured live at user's request: six mock presentations (F/YETI/GOOGL/SNAP/APP/MSFT) mapped to existing Period 1 test roster. Both Justin student accounts verified six choices with their own presentation excluded. Module visible, opensAt=NULL, reveal=0, no purchases/grants. Third/fourth settings checked unchanged. Private pre-change record `/private/tmp/simlife-pitch-check/period-one-before.json`. No code or deployment needed for period setup.

## 2026-11-17 — Presentation investment activity retired live
- User decided to abandon the activity and requested removing it from all classes. Archived global post cpost_presentation_investing_v1 in production and cleared opens_at/reveal for all three configured periods (1/3/4) in a transaction. Global archived status excludes it from every student module catalog and blocks draft/purchase access, including new/unconfigured classes. Boot initializer uses ON CONFLICT DO NOTHING, so restarts will not republish it.
- Preserved the one existing saved draft. Verified zero submissions and zero purchase receipts; no grants or trades had been made. No balances, ledger history or other assignments changed. Private receipt `/private/tmp/simlife-pitch-check/retirement-receipt.json`. No source change or push required. Feature source and teacher setup controls remain available for possible future reuse; do not republish without explicit instruction.

## 2026-11-20 — Loading-delay investigation and local performance fixes
- User reported repeated 3–5 second page/tab/leaderboard loads. Live unauthenticated timing while service awake: static HTML ~0.43s; health/database ~0.23s. Read-only profiler blocked every non-SELECT query. Initial module-progress reads: period3 104 queries/6.7s, period4 98 queries/5.7s. Teacher workspace awaits module progress alongside all other initial data even for Banking. Leaderboard frontend additionally discarded saved standings during background refresh and polled every3s, creating a loading delay despite already available rows. Individual portfolio quotes also remain sequential; monthly banking summaries do several sequential reads/statement checks. These last two paths were identified but not refactored in this pass.
- Replaced roster module-progress N-per-student/per-assignment reads with batched saved drafts/submissions and one grouped ledger holding-presence read. Preserves current-revision submitted status, earlier-version started status, hidden modules, class scope, positive stock/ETF/bond holdings and full exits. No pricing, holdings caching or monetary writes introduced. Individual detailed module evidence stays unchanged.
- Compared old implementation from HEAD against optimized code using both live rosters with writes prohibited: P3 104 queries/7171ms ->9 queries/1346ms; P4 98 queries/6106ms ->9 queries/655ms. Entire results JSON identical for each class. Timings are from this Mac to production DB, not a promised student-browser latency.
- Leaderboard now displays returned saved standings immediately while retaining updating status/background polling. It still selects/cache-keys by period+sort, avoiding wrong-period flashes. Auth config/current-user boot calls and student portfolio/history reads now run in parallel. No long-lived balance or holding cache added.
- Typecheck, 166/166 tests (working tree includes prior pending wheel changes), build and git diff --check passed. New regression compares batched roster results against individual details for stock/fund/crypto holdings, drafts, prior research versions, partial submissions, full sales, hidden modules and combined-class output. Isolated browser port4263/mock prices/fake response verifies saved standings visible within1500ms despite refreshing=true, correct period switching/reopening, updating label and no JS errors; `/private/tmp/simlife-performance/`.
- Changes remain local, uncommitted/unpushed: server/module-progress.ts, server/class-modules.test.ts, and focused App.tsx loading edits. Preserve earlier weekly-wheel edits in App.tsx/life-events files/SpinWheel.tsx. Retired Buy or Bye remains archived live. No live settings, accounts, trades, balances, bills or submission data changed by this performance investigation.

## 2026-11-20 — Read-only Supabase quota audit
- User supplied the organization egress warning (>5.5GB, Oct24 fair-use date). Both configured DBs were audited with explicit READ ONLY transactions and aggregate results only. Sim Life and CodeWorld already use distinct Supabase projects and separate application tables. Sim Life DB is 17.7MB; CodeWorld DB 51.7MB. Organization membership and current billed GB remain unverified because dashboard Computer Use access was denied. Private aggregate audit: /private/tmp/supabase-audit-2026-11-20/ (0600); no maps/student source downloaded.
- CodeWorld has 1,357 checkpoints with 89.4MB uncompressed source; one project history is 30MB. History queries still fetch full files/world_document to calculate small list summaries. Existing Oct20 fix959048a in .cw_patches/studio-history-egress caches counts; its documented synthetic repeat-read test fell from32.2MB to3.2KB. Live count columns are absent, and origin/main has no studioHistory.ts, so this fix is not deployed. Integrate/revalidate on current main rather than pushing the old branch blindly. Prior audit recorded9.133GB previous-cycle pooler egress; attributing that historical bill to particular queries remains inference.
- Sim Life ongoing traffic risk: all-class monthly-billing sweep every60seconds,24/7. Retained stats show2.718m schedule reads,2.716m attempted schedule inserts for only78 actual rows,2.343m cycle reads,1.358m class/user checks. There are39 students in2 enabled classes. These are retained query totals, not official current-cycle egress bytes. Billing was addedOct27, after theOct24 warning, so it is a separate current risk rather than the cause of that earlier warning. Recommend daily/date-aware background sweep, preserving immediate per-student issuance on normal account/decision actions, no overlapping sweeps and batched lookups. No billing code or schedules changed in this audit.
- Official Supabase docs verifiedNov20: quota aggregates per organization; shared-pooler SQL results count as egress. Free5GB uncached plus separate5GB cached; Pro250GB each. Pro starts$25/month with one Micro covered by compute credits; a second Micro adds roughly$10/month. Another project in the same organization does not increase allowance. A new email does not fix expensive queries. Recommend optimize both products, inspect project-filtered usage and monitor headroom before any migration or upgrade. No guarantee of free-quota safety without current usage and measured post-fix trend.
- No live rows/accounts/projects/plans/settings changed. CodeWorld primary checkout unchanged. Earlier local Sim Life loading fixes remain uncommitted/unpushed.

## 2026-11-20 — Implement quota recommendations and deploy loading fixes
- User authorized proceeding with recommendations, including deployment. Added dailyStatementRefresh around the existing global education/monthly statement sweep. Minute ticks now check only the in-memory New York calendar date; the DB sweep runs on boot and once per school day. Concurrent ticks coalesce, failures retry on the next tick, successful days skip DB traffic. Existing per-student account-read/decision/activation issuance and all amounts/due dates/idempotency/catch-up logic remain unchanged. No unrelated weekly-wheel changes are included.
- New regressions cover1440 ticks/day ->1 sweep, New York midnight, DST, failure/retry, overlap and restart. Node22 typecheck,169/169 tests in working tree and build passed. Includes the pending batched module-progress/parallel startup/leaderboard display fixes described above. No balance/holding cache.
- Git transport to GitHub resets connections; authenticated GitHub API remains available. Publishing staged trees against verified remote parent commits, with a changed-head guard and no forced updates. Sim Life expected parent e4b431d. Preserve prior pending wheel files and App.tsx hunks. Verify Render and daily-job source after deployment. No Supabase plan, account or project transfers.

## 2026-11-30 — Financial checkup module prepared in isolated source copy
- User requested today's three-slide payday/account-check deck plus the five-question module. Desktop reads are blocked by macOS Operation not permitted, including escalated commands. Work was prepared against an authenticated GitHub archive of main e6f4526 in /private/tmp/simlife-checkup-2026-11-30/repo. The original Desktop checkout and its pending weekly-wheel changes were not touched. A Git patch is saved beside the finished deck in /private/tmp/simlife-checkup-2026-11-30/deliverables. Restore Desktop access and inspect current branch/status before applying; do not overwrite local App.tsx edits. Nothing from this task is pushed or live yet.
- New Banking container with My Financial Checkup, cpost_financial_checkup_v1, kind financial_checkup. Boot insert is published for all classes and preserves existing teacher hide/archive settings. Separate numbering leaves Investing/College module numbers unchanged. Own SVG cover, standard per-period visibility, autosave/device recovery, partial/blank submit, append-only submission history and teacher answer/progress review.
- Five questions: four separate balances; unpaid bill total/next date; student loan balance/monthly payment or none; $300 emergency after reserving next bill with Yes/No/Unsure explanation; one next action and why. Balances are explicitly student-recorded, not server-verified. No automatic payroll, payment, transfer, trade or financial mutation on module draft/submit. Students review Banking/Investing themselves before answering. No minimum words. Submit footer is static to avoid overlapping answer fields.
- Node typecheck, all174 tests, build, diff check passed. Four new integration regressions cover partial/blank/zero responses, no financial writes, catalog/teacher-setting preservation, saved-evidence history, retry scoping, visibility/class/role checks and malformed input. Fictional SQLite/mock-price browser port4278 verified directory, draft restore after back/reload, partial submit/update, spacing/mobile overflow/no JS errors. Screenshots inspected; no production student data accessed.
- Deck: /private/tmp/simlife-checkup-2026-11-30/deliverables/Sim-Life-Financial-Checkup.pptx, three editable slides, all rendered/inspected and file validation passed. Live Spaces editor failed twice with trusted Node process exit, so used permitted bundled Artifact Tool PPTX fallback. Covers target, account checklist, five module prompts. No pay issued in this task.
- 2026-11-30 user prioritized making the module live today. GitHub main verified unchanged at e6f4526399ba64f4a39e280197407d1c2779eb9d. Publishing only the isolated financial-checkup changes through the authenticated GitHub API, with source-blob and changed-head guards. Desktop checkout remains inaccessible and untouched; pending weekly-wheel work is excluded. Production deployment and visibility verification follow publication. No payroll or bill issuance is part of this deployment.

## 2026-11-30 — Simplify student Dashboard/Banking and retire $500 activity
- User requested removing Buy or Bye $500 activity from website, moving school decision/loan details out of Dashboard and into a collapsed Banking section below checking/savings/main tools, and compact life events at Dashboard bottom. Work isolated from current GitHub main f928c7c4 in /private/tmp/simlife-layout-2026-11-30/repo; Desktop checkout remains inaccessible and untouched.
- Removed activity student entry/card and teacher setup. Boot archives existing global presentation activity, closes opening/reveal settings, creates no published activity on new databases. Catalogs/feed exclude legacy activity; generic publish endpoint refuses reopening. Existing submissions, drafts, receipts and financial records stay intact. Dormant transaction-engine regressions use explicit synthetic fixtures; new retirement test checks preserved data, hidden catalog, closed settings, blocked access/republication.
- Dashboard (StudentBanking component) now starts with accounts/mailbox and ends with one compact, collapsed Life events row opening recent history. Banking (StudentDashboard component) retains checking/savings/transfers/projection first, followed by closed Student loans & school decision and Housing & car payment schedule disclosures. Loan amounts/dates/progress remain available; saved choice includes original path/school/career/pay/reason/signature/date, clearly distinguished from current job. Removed duplicate prominent banners and duplicate life-events fetch from Banking.
- Typecheck,175/175 tests,build,diff check passed. Isolated fictional SQLite/browser port4283 verifies collapse default, keyboard toggle, content placement, signed/no-loan/pending states, retired activity absent/API404, checkup still available, mobile fit/no JS errors. Desktop/mobile screenshots inspected. QA /private/tmp/simlife-layout-2026-11-30/qa. Preparing GitHub-API deployment with remote-head/source-blob guards.
- User also requested hiding Shalanda Nixon from Period4 without deleting account and asked about paydays. Both are pending database access; no roster/payroll/bill changes were made. Original Desktop .env still Operation not permitted; /private/tmp/simlife-checkup-2026-11-30/prod.env is not present. Once accessible, identify exact student, audit current roster and prior payroll first; preserve account/history and avoid duplicate pay/bill cycles. No student IDs or credentials are included in this commit.

## 2026-11-30 — Emphasize the stock-buying panel
- CSS-only emphasis: pale olive surface, stronger top border, restrained shadow, larger responsive heading and more breathing room. Layout, buying flow and copy are unchanged. Desktop/mobile static browser previews inspected without horizontal overflow.
- Release based on latest origin/main 769eb92, preserving newer banking/checkup changes. Includes no pending weekly-wheel edits from the primary checkout. Production build and diff check passed; no database changes.

## 2026-11-30 — Tuesday Banking Basics lesson and quick-check module
- User approved a very simple Tuesday lesson: checking/savings, debit/credit, plus a true/false credit-card APR question. Added published-on-boot cpost_banking_basics_v1, kind banking_basics, under Banking after Financial Checkup, own SVG cover, standard per-class hide controls, autosave/local recovery, partial/blank submit and append-only revisions. Five questions only, three true/false and two multiple choice; no writing or trades. Correctness derived server-side; teacher gets answer/score review, student can open feedback after submitting and revise. Static submit footer preserves field visibility. Default insertion preserves teacher hide/archive/edit settings.
- Six editable lecture slides saved in Spaces: page_83f144b4ad1081919f6f24fb548e7dc9, title Banking Basics — Checking, Savings, Debit & Credit. Includes I-can target/success criteria, account/card comparisons, fictional $600 allocation, $1000 at30% APR ≈$25/month estimate (actual often daily balance), and module directions. Target repeats subtly. All final slides rendered and inspected. Sources in notes: NCUA guide and CFPB credit terms/interest/grace-period pages verifiedNov30. Future routing/direct-deposit/check lessons are not added to this five-question assignment yet.
- Isolated linked worktree /private/tmp/simlife-banking-basics-2026-12-01, branch codex/banking-basics-dec1, based on latest production378525527a23c8c8d5b1c45e5f2aa1729438f32c. Primary checkout remains at e6f4526 with concurrent wheel/style/handoff edits; untouched. Node modules symlink used for local testing only; exclude from Git.
- Gate: typecheck,179/179 tests,production build,diff check passed. New regressions cover Banking order/boot preservation, partial/blank work/no financial writes, server score/forged claims/frozen history/scoped retries, role/class/visibility/invalid input. Fictional SQLite browser port4289 verifies all5 questions/no writing, account isolation, back/reload autosave, partial/blank submit, score/revision feedback, label spacing/mobile fit/no JS errors. QA /private/tmp/simlife-banking-basics-qa. No payroll, bills, trades, class membership or existing student work changed by this lesson addition.

## 2026-12-02 — Wednesday direct-deposit lesson only
- User explicitly narrowed scope to Wednesday, asking for its slides and module live today. New cpost_direct_deposit_v1 (banking_practice, spec.practice=direct_deposit) appears after Banking Basics as Banking Module3. Four fields only: fictional routing000000000, account0042001357 with leading zeros, Checking, and False for debit-card number equals account number. No Thursday/check-writing assignment is initialized or included in this release. Earlier Thursday drafts remain uncommitted and separate.
- Own cover and responsive, labeled fictional-check reference; intentionally unusable routing placeholder and fictional-only instructions. Text inputs preserve identifiers, no real account data requested. Existing autosave/local recovery, partial/blank submission, append-only revised submissions, server-derived answer score, teacher review and per-class hide controls. This module never moves money or changes accounts.
- Five-slide editable Wednesday deck saved in Spaces page_2dbf42844dac81919b88dfc3d78b2a77, title Direct Deposit — Routing & Account Numbers. I-can target/success criteria, deposit explanation, three-number comparison, native editable fictional-check diagram and short module directions. All five final slides rendered/visually inspected. Nacha/SSA primary-source links in notes. Thursday deck is unfinished, excluded from delivery.
- Work isolated in linked worktree /private/tmp/simlife-bank-practice-2026-12-02, branch codex/banking-practice-dec2, based on live6f3e36b. Primary checkout/concurrent edits untouched. Gate passed: typecheck,183/183 tests,production build,diff check. New regressions cover Wednesday-only catalog/order/boot preservation, leading zeros, drafts/blank work/no financial writes, scores/history/scoped retries and visibility/class/role/option checks. Fictional SQLite/browser port4293 confirms four fields, autosave back/reload, partial/blank submissions/revisions, account isolation, spacing/mobile fit/no JS errors and Thursday absent. QA /private/tmp/simlife-direct-deposit-qa. Publishing with remote-head/source-blob/tree guards; verify Render and live class visibility after rollout. No payroll or bills changed.

## 2026-12-02 — Personal simulated bank details and direct-deposit slip
- User replaced the check-based reference with a direct-deposit slip and requested routing/account numbers on each student's Banking page. Revised existing Banking Module3 to Direct Deposit Slip: account-holder/bank identity displayed, students enter routing/account/type from their Banking page, then answer two simple definition questions (routing identifies bank; account identifies individual account). No check picture or check-writing task appears in the module. Lecture deck was deliberately left untouched while user was presenting it.
- New simulated_bank_details table stores one unique, stable10-digit checking identifier per student (preserves00 prefix), plus intentionally unusable000000000 routing placeholder. Numbers are assigned lazily under the student's row lock, with unique-constraint collision retries. GET /api/bank/details is student-authenticated, current-user-only, no-store. No real bank connections. New Banking disclosure below account cards masks account numbers, supports Show/Hide/Copy, remasks on close, and labels all details as simulated/classroom-only.
- Submission derives expected numbers from the submitting student's record inside the same transaction and freezes those details with the score; neither client-supplied score nor other students' numbers are trusted. Staff review uses submitted expected numbers. Existing autosave/partial/blank submit/history/hide controls preserved. No balance, journal, ledger, payroll or bill mutations in this feature. Live read-only preflight confirmed zero drafts and zero submissions for this new lesson before its format changed.
- Gate: typecheck,186/186 tests,build,diff check passed. Regressions cover unique/persistent/concurrent identifiers, leading zeros, role/missing-user rejection, same-tx access/name changes and no financial records; updated module tests cover personal scoring and history. Fictional browser port4295 verifies masked/show/remask Banking view, API account scoping, no check image, slip plus2questions, navigation/reload autosave, partial/blank/revised submissions, student-specific grading and mobile fit/no JS errors. Screenshots inspected. QA /private/tmp/simlife-direct-deposit-qa, isolated worktree codex/banking-practice-dec2 based on published79f9fd6. Thursday's untracked artwork remains excluded. Publishing exact tested source only; primary checkout/concurrent edits untouched.
- Deployment verification: published exact staged tree through authenticated GitHub Git Database API after Git transport failed, guarded by expected main parent and tree SHA; local main synchronized to e6f4526. Render deployment reported success and live HTML serves index-CEr7VkRi.js. Exact release copy passed170/170 tests, typecheck and build; working-tree169 count differs because old wheel changes remain intentionally excluded. No Supabase plan/account/project change. Final live counter verification recorded separately below.
- Live post-deploy billing verification: read the exact global monthly sweep query counter across65seconds; calls34878->34878 (delta0). Previous once/minute all-class sweep has stopped. Read-only sample created no bills or balances. Official organization egress totals/trend remain unavailable without Supabase dashboard access; no scheduled billing monitor was created and no paid plan enabled.

## 2026-11-30 — Subtle emphasis for stock buying
- Scoped CSS-only styling in src/styles.css: buying panel gets a pale olive surface, stronger top border, restrained shadow, larger responsive heading and extra padding/separation. Existing layout, text and trade behavior remain unchanged.
- Production build passed using bundled Node 24 (default shell Node is too old for Vite). Desktop/mobile browser previews of the actual stylesheet with fictional static content inspected at 1280px and 390px; no horizontal overflow. git diff --check passed. No server or student data touched.
- Local only, not committed, pushed or deployed. Existing App.tsx, SpinWheel.tsx, life-events files and prior handoff edits preserved.
- Deployment follow-up: styling-only release 3785255 pushed from isolated worktree /private/tmp/simlife-buy-stock-release onto latest production main 769eb92, preserving newer banking/checkup changes. Primary checkout was not switched or reset; its local wheel edits remain uncommitted. Live HTML now serves index-SnPowMBP.js and index-DJhRXH51.css; downloaded live CSS exactly matches the release build and /api/health is healthy.

## 2026-12-07 — Reading a Bank Statement
- User approved a very simple lesson and module: deposits/credits (money in), withdrawals/debits (money out), transactions, statement period and balance. Ending balance is visible, not a hidden calculation. New Banking Module 4 `cpost_bank_statement_v1`, practice `bank_statement`, follows Direct Deposit Slip; retains teacher visibility/status settings on boot.
- Shared fictional statement: Alex Student, November 1–30, beginning $100, paycheck +$450, groceries −$75, utility payment −$125, ending $350. Totals and running balances are shown. Two multiple-choice questions (money in/out) and one dollar entry (ending balance). Autosave, partial/blank submission, revisions, server grading and teacher review reuse existing practice infrastructure. Statement practice does not allocate bank identifiers or write financial records.
- Own statement SVG card cover; responsive statement table with horizontal scrolling on small screens. Five-slide editable deck saved in Spaces `page_af6ce57699f88191b570174401246414`, artifact `artifact_external_afb45583-90e4-46e0-97b4-8925d70e2fbc`. Includes I-can target/success criteria, terminology, same statement, ending-balance explanation, module directions. All five renders reviewed.
- Isolated worktree `/private/tmp/simlife-statements-2026-12-07`, branch `codex/bank-statements-dec7`, based on primary `d56f6cf` (includes newer Bean Market work). Primary checkout untouched. Typecheck, 217/217 tests, build passed. New tests check statement arithmetic, dollar entry formats, module order, draft/partial/full submissions, idempotency, teacher settings and no bank/ledger/identifier writes. Fictional browser port4297 verified catalog/three fields, visible statement, navigation/reload autosave, full/partial submissions, mobile fit, deposit-slip regression and no JS errors. QA scripts/logs/screenshots `/private/tmp/statement-*` and `/private/tmp/simlife-statement-tests.log`.
- Built and tested locally; not pushed/deployed in this turn. No payroll, bills, balances or production data changed.

## 2026-12-08 — Managing Payments & Credit Basics
- User requested today's slides and module after agreeing on safe spending, a shortfall/contacting creditors, responsible card borrowing and an elementary credit-score introduction. New global published-on-boot Banking Module5 `cpost_payments_credit_v1`, practice `payments_credit`, follows Reading a Bank Statement. Standard per-class hide/status settings preserved. No calendar or new bank-statement worksheet.
- One fictional Alex account: $500 available, upcoming $286 car Wednesday and $75 utilities Thursday (neither deducted), payday Friday, $160 shoes, then $100 tire repair. Six easy questions: reserve$361, remain$139, shoesNo, repair remainder$39, contact company before deadline, on-time payments/low card balances help credit. Four short dropdowns and two radio groups for readable sentence answers. Collapsed lesson reminders include a request script, fees/interest/credit-reporting questions, written agreements, temporary vs ongoing shortfalls, purchase grace-period conditions, and checking-vs-credit distinction. Links to verified CFPB and U.S.Bank guidance. This exercise changes no finances, loans, bills, due dates or credit scores.
- Nine-slide editable Spaces deck: page_f778aa95249881918df8bb6f52b84605, artifact_external_d25b8b8a-d941-4adc-a863-27d0766add85, title Managing Payments & Credit Basics. I-can target/success criteria; balance definitions; matching fictional account; tire repair; payment options; partner call practice; credit cards; credit scores; module/own-account directions. Primary source URLs in slide notes; all nine final slides rendered and visually inspected.
- Work isolated in `/private/tmp/simlife-payments-credit-2026-12-08`, branch `codex/payments-credit-dec8`, based on deployed87fcf31. Primary checkout is now another session's perf/round-trips at e45cba7, deliberately untouched. Before any deployment, inspect latest remote and integrate only this lesson commit with whatever performance work has been published; do not replace that branch or publish its unrelated work accidentally.
- Gate: typecheck,207/207 tests,build,diff check passed. New integration covers arithmetic, catalog order, saved drafts, blank/partial/full revisions, server score, replay scoping, teacher/class/hidden permissions, status preservation and unchanged financial/identifier record counts. Browser mock/fictional SQLite on4299 verifies six questions, navigation/reload autosave, partial/full/blank submissions, mobile overflow/long-choice readability, existing statement/deposit lessons and no JS errors. QA `/private/tmp/payments-credit-browser.mjs`, `payments-credit-tests.log`, desktop/mobile PNGs. Fixed discovered inherited table min-width overflow and replaced clipped long dropdown choices with wrapping radios.
- Built/tested locally; not pushed or live in this turn. No production database access or student-data changes.

## 2026-12-08 — Combined performance and banking release
- User explicitly authorized publishing both the other session's performance work and today's payment/credit lesson. Isolated release worktree `/private/tmp/simlife-combined-release-2026-12-08`, branch `codex/combined-release-dec8`, merges perf/round-trips e45cba7 with lesson5921937. Retains published bank-statement87fcf31; primary performance checkout and older worktree notes untouched. Includes dependency game-expense change d56f6cf together with its ensureGameColumns upgrade fix/migration regression, not the broken intermediate schema alone.
- Performance work from e26d0e9/e45cba7: date-aware/coalesced teacher statement checks, request-scoped actor lookup/throttled activity writes, bounded/coalesced quote requests and brief failure cache, concurrent bank/profile reads, kept tab panes, dimmed/labeled class-change state, visibility-aware nonoverlapping game polling with idle backoff. Detailed implementation and measurements remain in original commit descriptions. No further performance redesign was added in this integration.
- Combined gate passed typecheck,228/228 tests,build,diff check. Fictional browser4299 passed payment module navigation/reload autosave, blank/partial/full revisions, phone fit, existing statement/deposit regressions and no JS errors. Additional browser verification: returning to Banking issues zero repeat bank requests; hidden Game issues zero polls during test window. QA `/private/tmp/simlife-combined-browser.mjs`, combined test/server logs. Expected release assets index-u0jqekJz.js and index-BP6XuBYN.css.
- Publishing by ordinary non-force Git push against verified GitHub main87fcf31. No manual payroll, bills, trades or live student-data adjustments in this release; existing startup statement catch-up remains active. Live deployment verification follows.

## 2026-12-09 — Overdrafts & Bank Fees
- User approved Wednesday's slides and simple four-question module. New Banking Module6 `cpost_overdrafts_v1`, practice `overdrafts`, follows payment/credit basics. Global published-on-boot initializer preserves teacher hide/status/wording; no prior module or financial behavior changed.
- Fictional Alex example: $80 available, $95 bill, no other pending transactions. $15 short; if paid by bank balance is −$15 before fees, if declined $80 remains before other charges and bill is unpaid. Explicit made-up $20 fee illustrates −$35, with no claim about actual fee rates. Questions identify shortfall, covered overdraft, unpaid declined bill and alerts/planning/cushion. One short dropdown plus three wrapping radio groups. Collapsed reminders cover opt-in distinction for ATM/one-time debit vs checks/recurring payments, possible biller charges and requesting an explanation/waiver without guaranteeing one. Verified CFPB/FDIC sources. This module never charges a fee, moves money, takes debt or changes any student's bill.
- Seven editable slides saved in Spaces page_ca9fa6771a9081918db8d07c6c578afb, artifact_external_65e83c8d-36f1-4c5d-bcec-3f10fa1f37fc. Opening I-can target/success criteria; overdraft vs declined; matching $80/$95 scenario; fictional-fee comparison table; prevention; optional paper balance challenge ($60 +$40 −$35 −$50 −$20 -> −$5 before fees if paid); module directions. All seven slides rendered/visually inspected, primary source URLs and challenge answer key in speaker notes.
- Isolated worktree `/private/tmp/simlife-overdrafts-2026-12-09`, branch `codex/overdrafts-dec9`, based on deployed combined31e0c5b. Preserves recent performance work including Keep panes and migration fix. Primary perf/round-trips checkout untouched. Gate: typecheck,229/229 tests,build,diff check passed. New integration covers arithmetic, ordering, drafts, blank/partial/full revised submissions, score/replay scoping, teacher/class/hidden permissions, preserved settings and unchanged ledger/bank/bill/loan/identifier counts.
- Fictional SQLite/browser port4303 passed four questions/fictional-fee label, navigation+reload autosave, full/partial/blank submissions, account isolation, kept-tab navigation, previous payment lesson, mobile overflow and no JS errors. Desktop/mobile screenshots inspected. QA `/private/tmp/overdraft-browser.mjs`, `/private/tmp/overdraft-tests.log`, `/private/tmp/overdraft-{desktop,mobile}.png`. No production database access; built/tested locally, not yet pushed/live.
