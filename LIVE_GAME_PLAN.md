# Live in-class game — Bean Market

Teacher-paced, timed, whole class. Students split their beans across
Savings / Stock Market / Cash each round. One market outcome resolves the round
for everybody. Net worth compounds. The teacher dashboard shows the live
leaderboard and the controls.

Status: design agreed, engine not built.

---

## The constraint that shapes everything

**The teacher dashboard IS the projector.** Justin signs in on the smart board,
so one screen is both the control panel and what the room reads from twenty
feet away. The leaderboard wins the layout: big type, rank / name / net worth.
Controls sit in one compact strip. Reset and End confirm first, because a
mis-click happens in front of the whole class.

A student's own device shows only their allocation and their own number. The
ranking lives at the front of the room.

## Two tables, and that is all

```
game_sessions(id PK, class_id, status, round_count, seconds_per_round,
              starting_cents, current_round, round_ends_at,
              outcomes TEXT, created_by, created_at)

game_actions(id PK, session_id, round_no, user_id,
             savings_pct, market_pct, cash_pct,
             opening_cents, closing_cents, submitted_at, resolved_at,
             UNIQUE(session_id, round_no, user_id))
```

No players table: the class roster is the player list, so there is no join
step and nobody can be missing from the game because they forgot to press a
button. No rounds table: the live round is three columns on the session, and
every past round is already described by its action rows.

A student's balance is the `closing_cents` of their newest resolved row, or
`starting_cents` if they have none.

## Outcomes are decided when the game is created

`outcomes` is the full ordered list of market results, in basis points, fixed
at creation:

```json
[1200, -500, 2000, 500, 3500, -4000, 1500, -1500, 2500, 800]
```

Default deck, shuffled, with the crash placed around round 6. The teacher can
see and edit the sequence before class.

This removes runtime randomness entirely. The game is deterministic and
replayable, "advance" only moves a pointer, and there is no crash button
because the crash is simply whichever round you put it in.

**One outcome per round, shared by the whole class.** That is the lesson:
identical market, different results, because of allocation. A per-student roll
would teach luck instead.

## Allocation is in percent

Three steppers that must total 100. No fractional beans in the UI, one trivial
validation server-side, and it works with a thumb on a phone.

```
Savings        +2% per round, always
Stock Market   this round's outcome
Cash           0%, never at risk
```

`closing = round(opening × savings% × 1.02) + round(opening × market% × (1+bp))
         + round(opening × cash%)`

Integer hundredths throughout, rounded once per bucket, so the displayed
numbers always add up to the stored total.

## Timing: a stored deadline, resolved lazily

`round_ends_at` is a timestamp on the session. The state endpoint returns
`secondsRemaining`; the client counts down locally and re-syncs every two
seconds, which self-corrects a wrong Chromebook clock without any offset math.

Resolution happens on the first request after the deadline, and immediately
when the teacher advances. **No server timer:** Render's free instance sleeps
and restarts, so an in-process timer dies exactly when a class depends on it. A
timestamp in the database survives a restart, a late join and a locked phone.

**No submission = 100% cash for that round.** They keep their beans, they just
do not grow them, and they stay on the leaderboard. Dropping someone for being
slow punishes a Chromebook, not a decision.

## Bills: why Safe is not a dead pot

The first version had three pots where one was pointless. Safe never moved,
Steady moved up every round and never down, so Steady did everything Safe did
and paid 2% for it. A rational student put nothing in Safe, which is the
opposite of the lesson.

Bills fix that. A few rounds carry an expense — a car repair, a medical bill —
and the money has to come from somewhere:

1. **Safe** first, at no cost. This is what an emergency fund is for.
2. **Steady** next, minus a 10% early-withdrawal fee (`STEADY_WITHDRAWAL_FEE_BP`).
   That is the CD you broke, the retirement account you raided.
3. **Growth** last, sold at *this round's* price.
4. If all three are empty: the balance goes negative by the shortfall, plus a
   flat `PENALTY_CENTS` penalty, charged once.

Three things make it teach rather than just punish:

- **The market moves before the bill lands.** A student with nothing in Safe
  pays for the crash round by selling Growth at the bottom. That is the
  emergency-fund lesson happening to them instead of being told to them.
- **Bills are shocks, not a drumbeat.** Most rounds have none. The student is
  never warned; the teacher sees the whole schedule on the setup screen, and
  the live board deliberately shows only the bill that has *already* landed —
  the teacher's screen is facing the class.
- **The big one sits on the crash round** (round 6 by default), so the debrief
  has something concrete to point at.

Defaults: 4.00 at round 3, 8.00 at round 6, 5.00 at round 9, against a 20.00
starting stake. Worst case (all cash the whole way) leaves 3.00, so a student
cannot actually be driven under zero by the default deck — the debt path
exists for custom schedules, and a negative balance sits frozen rather than
having a crash shrink it.

Pots are labelled **Growth / Steady / Safe** in the UI, the same three words as
the Week 1 deck, so the game demonstrates the vocabulary rather than adding a
second one.


## Routes

```
Student:
  GET  /api/class/game                  round, secondsRemaining, own balance, own allocation
  POST /api/class/game/allocate         { savings, market, cash } percents

Teacher:
  GET  /api/teacher/game?classId=       full state + leaderboard + who has submitted
  POST /api/teacher/game                create and start
  POST /api/teacher/game/:id/advance    resolve current, open next, or end
  POST /api/teacher/game/:id/reopen     re-open the current round, discard its actions
  POST /api/teacher/game/:id/end
```

Percents are validated server-side: three non-negative integers totalling 100.
A client cannot invent beans because it never sends an amount.

## Build order

1. `shared/live-game.ts` + `server/live-game.ts` + tests. Engine only.
2. Routes.
3. Teacher console at projector scale with the live leaderboard.
4. Student view.
5. Run it against a seeded class in a browser before it meets a classroom.

## Decided

- The game never touches real SimLife balances. Its own two tables. A shock in
  a twenty-minute game must not be able to damage a semester ledger.
- A second game (monthly budgeting) becomes a config on this engine only after
  this one has been run live.
