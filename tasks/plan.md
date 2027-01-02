# Team Plan: CPL Platform, Build 1

How four developers build [SPEC.md](../SPEC.md) at the same time. Each developer has their own task list:

| Developer | Task list | Owns |
|---|---|---|
| 1. Platform | [dev-1-platform.md](dev-1-platform.md) | Setup, logins, registration, settings, round clock, hosting |
| 2. Coding and judging | [dev-2-coding.md](dev-2-coding.md) | Judge0, submissions, editor, questions, Round 1 |
| 3. Purse and Round 2 | [dev-3-purse.md](dev-3-purse.md) | Ledger, auction, cards, bets, Round 2 |
| 4. Leaderboard and finale | [dev-4-finale.md](dev-4-finale.md) | Layout, team home, leaderboard, finale |

Task lists are kept in four files so that ticking a box never causes a merge conflict.

## Stage 1: Set up together

| Developer | Tasks | Waits for |
|---|---|---|
| 1 | P1, P2, P3 | Nobody |
| 2 | C1, C2 | C2 needs P1 |
| 3 | M1 | P1 |
| 4 | F1 | P1 |

P1 comes first and everyone waits for it, so keep it small. Then all four review the shared code below in one sitting and agree on it.

**Stage 1 is finished when:**
- [ ] Everyone can run the project on their own laptop and sign in as a test organiser, Team Admin and member
- [ ] The shared code below exists in the repository, even if some of it isn't filled in yet
- [ ] Judge0 runs a "hello world" in all four languages
- [ ] The question team has the file template

## Stage 2: Build in parallel

Everyone works through their own list in order. If a task is waiting on someone, skip to the next one that isn't. These tasks hold up other people, so finish them early:

| Task | Unblocks |
|---|---|
| P3 Transactions and live updates | C5, C4, M2, M5, F2 |
| P4 Round clock | C6, C7, M3, M6, F5, F9 |
| M2 Purse ledger | P7, C7, F3, F8 |
| C3 Judge0 connection | F5 |
| C4 Question management | M5 |
| C5 Submission queue | M9, F7 |
| C6 Coding screen | M8, and F6, which reuses its editor |

If you're waiting on someone, build against the agreed shared code and insert test rows straight into the database tables. Don't write a temporary copy of their feature.

## Stage 3: Join up and rehearse

| Task | Lead | Done when |
|---|---|---|
| **J1.** Round 1, start to finish | 2 | From CSV import to settled purses, with a pause and an API restart in the middle |
| **J2.** Auction to Round 2 | 3 | Four test teams go through cards, bets, coding and settlement, and every purse matches a hand calculation |
| **J3.** Finale | 4 | Top 10 confirmed, Oracle, shop and submissions work, and the winner is right in all three tie-break cases |
| **J4.** Automated full event (M10) | 3 | One browser test runs the whole event with small teams and passes on every merge |
| **J5.** Load test | 2 | The load targets in SPEC.md section 13 are met with 160 users on the real hosting |
| **J6.** Rehearsal | 1 | The organisers run a full event themselves, using the event-day guide and the real questions |

J1, J2 and J3 are done in that order, with all four developers present.

- [ ] J1
- [ ] J2
- [ ] J3
- [ ] J4
- [ ] J5
- [ ] J6

## Shared code to agree on

This is where separately written parts meet. Names and types can change during stage 1. After that, a change needs the agreement of everyone who uses it.

```ts
// ---- Developer 1: api/src/auth, db, realtime, modules/rounds

// Route guards. Each one also loads req.ctx from the database.
requireUser, requireTeamAdmin, requireOrganiser, requireSuperAdmin
interface Ctx {
  userId: string; role: 'participant' | 'organiser' | 'super_admin';
  memberId?: string; teamId?: string; isTeamAdmin: boolean;
}

// Every write happens inside withTx. `tx` is passed to every helper below.
withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>
audit(tx, { actorId, action, entity, entityId, before, after, reason }): Promise<void>
getSettings(tx): Promise<Settings>

// Sent only after the transaction is saved. Carries no private data.
notify(tx, room: 'public' | 'organisers' | `team:${string}`, topic: Topic): void
type Topic = 'round' | 'leaderboard' | 'purse' | 'team' | 'submission' | 'workspace' | 'oracle'

// Refuses if the round isn't running or this member's time is up.
// Holds the round steady until the transaction ends, so a pause can't slip in halfway.
// Pass req.receivedAt so work sent in time still counts if the server is slow to reach it.
assertCanAct(tx, round: RoundCode, memberId: string, receivedAt?: number): Promise<void>

// Each round's owner plugs in its own checks and settlement.
registerRound(code: RoundCode, {
  check(tx): Promise<{ label: string; level: 'ok' | 'warning' | 'blocked' }[]>,
  onStart?(tx): Promise<void>,
  onClose(tx): Promise<void>,   // runs inside the same transaction that closes the round
})

// ---- Developer 2: api/src/judge

runCode({ languageId, source, stdin, cpuTimeLimit, memoryLimitKb }): Promise<RunResult>
judgeHealthy(): Promise<boolean>
enqueueSubmission(tx, { clientKey, round, problemId, teamId, memberId, kind, languageId, source }): Promise<string>
solvedMembers(tx, round: RoundCode): Promise<Set<string>>         // member ids
firstFailingTest(tx, submissionId): Promise<{ testCaseId; input; expected; actual } | null>
<CodeEditor language source onChange readOnly />                  // web/src/components

// ---- Developer 3: api/src/modules/purse

// The only way to change a purse. Repeating a key changes nothing.
postPurse(tx, { teamId, type, amount, key, createdBy?, note?, memberId? }): Promise<PurseTransaction>
```

**Using the round clock.** Breaking these can deadlock or freeze the event.

- Call `assertCanAct` **first** in the transaction, before locking any team or submission row.
- Between `assertCanAct` and the commit, use only `tx` (no `pool.query`) and make no network calls.
- `assertCanAct` checks the clock and that the member exists. Your route still checks finalist status, withdrawal and ownership.
- `onClose` must not call anything that calls `assertCanAct`: time is up, so it would refuse.
- `onStart` runs while the round is still `pending`, and `onClose` while it is still open.
- A repeated submission (same `client_key`) should be looked up before `assertCanAct`, or a retry after time-up looks lost.
- Call `registerRound` once per round, from code the API imports at start-up.

| Round | Checks and settlement written by |
|---|---|
| Round 1 | Developer 2 |
| Auction, betting, Round 2 | Developer 3 |
| Finale | Developer 4 |

## Working rules

1. **Stay in your own folders.** A module's folder, page and tests belong to its owner. Ask the owner for a change instead of making it.
2. **Developer 1 adds every database change,** one at a time, as a new migration. Anyone can propose one.
3. **Merge small changes daily.** Main must always run. Type check, lint and tests pass before every merge.
4. **One other developer reviews each merge.** Changes to shared code are reviewed by everyone who uses them.
5. **Only `postPurse` changes a purse,** and only the submission queue and `runCode` talk to Judge0.
6. **When locking several teams, go in team id order.** Otherwise two settlements can block each other.
7. **Never commit** passwords, real participant names, hidden tests or the Oracle.

A task is finished when its boxes are ticked, its rules have tests, participants are refused on its organiser routes, and it's merged.

## Risks

| Risk | What we do |
|---|---|
| P1 to P4 run late and three people wait | Developer 1 does nothing else until they are merged |
| No Judge0 server yet | Order it now. Until then only C1 and real-server checks are stuck |
| The question team's files don't import | Send the template in stage 1 and ask for two sample questions early |
| Parts work alone but not together | Agree on the shared code first, merge daily, then J1 to J3 in event order |
| Judging is too slow with 160 people | Run a first load test as soon as C5 works, not only in J5 |

## Needed from outside the team

| What | Needed for |
|---|---|
| A Linux server for Judge0, about 8 CPU cores | C1 |
| Paid Render plan and a Supabase project | P5, J5 |
| Two sample questions from the question team | C4 |
| All questions, hints and the Oracle program | J3, J6 |
| Penalty cap, X, N for each card, finale query limits | J6 |
