# Spec: CPL Platform, Build 1

**Status:** draft, waiting for approval. Written 30 December 2026.

This is the build document. It combines the original CPL specification with the decisions in [docs/intent/cpl-platform.md](docs/intent/cpl-platform.md). The database is defined in [supabase/migrations/](supabase/migrations/).

Items marked **[A]** are assumptions made while writing this spec. They are collected in [section 14](#14-assumptions-to-confirm) for approval.

## 1. Objective

One web platform that runs the Coding Premier League at Anokha'27 on 21 January 2027, 11:00 AM to 3:00 PM, from logins to declaring the winner.

- **Users:** 40 teams of 3–4 (120–160 participants, each on their own laptop), one Team Admin per team, and the organisers.
- **Success:** all three rounds run without spreadsheets, every purse can be traced through its ledger, and a pause or restart loses nobody's work.
- **Build 1** can run the full event on its own.

### In Build 1

CSV import and logins, Round 1, in-person auction recording, Power Cards, buckets, secret bets, question assignment, Round 2, settlement, live leaderboard, Top 10, finale with Oracle, organiser-entered DRS shop, winner ranking, and organiser screens for all of it.

### In Build 2

Self-service DRS shop, self check-in, Excel import, big-screen and innings-break displays, detailed performance views, purse charts, automatic Smartest Bidder, single central dashboard.

### Out of scope

On-screen bidding, a rules engine, partial credit in Rounds 1 and 2, cheating detection, phone support, reuse for other events.

## 2. Roles

| Role | Can do |
|---|---|
| Participant | See their own team, solve their own questions, view the leaderboard |
| Team Admin (a participant) | Also: assign Power Cards, choose buckets, place bets |
| Organiser | Run the event: teams, questions, settings, rounds, auction, shop, corrections |
| Super Admin | Also: create and disable organiser accounts, unlock registration |

Every permission is checked by the API on every request. The Team Admin plays every round like any other member.

## 3. Architecture

| Layer | Choice | Hosted on |
|---|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Monaco Editor | Vercel |
| Backend | Node.js, Express, TypeScript, Socket.IO | Render, one paid instance |
| Database and logins | Supabase PostgreSQL and Supabase Auth | Supabase |
| Judging | Judge0 CE 1.13.1, self-hosted | A separate Linux server |

```
Browser ── login ──────────────► Supabase Auth
Browser ── REST + Socket.IO ───► API (Render) ──► PostgreSQL (Supabase)
                                      └─────────► Judge0 (Linux server)
```

- **The browser never touches the database.** Supabase's Data API is switched off, and row security is on for every table with no policies. Hidden tests, the Oracle and other teams' bets cannot leak around the API.
- **PostgreSQL holds all state.** The API keeps nothing in memory that matters, so it can restart at any moment.
- **One API instance.** That is enough for 160 people and avoids the extra service Socket.IO needs to run across several.
- **Plain SQL through `pg`,** with a connection pool of about 10 over Supabase's session-mode pooler. No ORM.

### What the hosting checks found

1. **Supabase will block mass logins by default.** Password logins are limited per IP address: a burst of 30, then 150 per 5 minutes. If the venue shares one internet address, 160 people signing in together would take over 4 minutes, with errors. Before the event, raise the sign-in limit in Supabase, set login sessions to last 12 hours so nobody needs a refresh mid-event, and have the login page retry automatically.
2. **Judge0 cannot run on Render or Vercel.** It needs its own Linux server with privileged containers. Judge0 recommends Ubuntu 22.04 with one boot setting changed (`systemd.unified_cgroup_hierarchy=0`).
3. **Judge0's default queue is too small.** It rejects new work once 100 runs are waiting. Set `MAX_QUEUE_SIZE` to 5000, set an access token, turn off network access for submitted code, and allow connections only from the API.
4. **Free plans are a risk on the day.** Render's free service sleeps after 15 quiet minutes and can restart at any time. Supabase may pause a free project after a quiet week.

Sources: [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres), [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod), [Judge0 changelog](https://github.com/judge0/judge0/blob/master/CHANGELOG.md), [Judge0 configuration](https://github.com/judge0/judge0/blob/master/judge0.conf), [Render free services](https://render.com/docs/free).

## 4. Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `foundation` | Project setup, database, logins, permissions, audit log, live updates | — |
| `registration` | CSV import, accounts, verification, Team Admins, lock | `foundation` |
| `rounds` | Settings, round clock, pause, extra time | `foundation` |
| `purse` | Ledger and corrections | `registration` |
| `judging` | Questions, editor, drafts, submission queue, Judge0 | `rounds`, `registration` |
| `round1` | Round 1 scoring and settlement | `judging`, `purse` |
| `leaderboard` | Rankings and Top 10 | `purse` |
| `auction` | Sales and Power Card assignment | `rounds`, `purse` |
| `round2` | Buckets, bets, assignment, card effects, settlement | `auction`, `judging` |
| `finale` | Oracle, team workspace, shop, winner ranking | `round2`, `leaderboard` |

Each module ships its own organiser screen.

## 5. Shared behaviour

### Rounds and clock

There are five rounds, run in order: Round 1 (35 min), auction (10 min), betting (10 min), Round 2 (40 min), finale (60 min). Durations are editable until a round starts.

```
pending ──start──► running ◄──pause / resume──► paused
                      └────────close────────────► closed
```

1. Only one round can be running or paused at a time.
2. A round starts only when the previous one is closed and its readiness checks pass. Failed checks are listed on screen.
3. The end time is stored in the database. Browsers show a countdown corrected to server time and are never trusted for deadlines.
4. **Pause** stores the time left. **Resume** sets a new end time from it, so everyone keeps the same time they had.
5. **Extra time** is granted to one member for one round. In the finale it extends that member's whole team.
6. Work is accepted only while the round is running and the member's own deadline has not passed, judged by when the server received it.
7. **Close** is an organiser action, available after the last deadline and once nothing is waiting to be judged. It settles the round in a single database transaction: everything happens or nothing does.

### Purse

1. Amounts are whole rupees. ₹1L is stored as 100000.
2. Every change goes through one database function that locks the team, updates the purse and writes a ledger line together.
3. Each change has a unique key such as `bet:<team>:<bucket>`, so a repeated request or settlement never applies twice.
4. A purse can never go below zero.
5. Ledger lines cannot be edited or deleted. Mistakes are fixed with a correction, which needs a reason and an organiser's name.

### Judging

1. A submission is saved to the database first, then judged. If Judge0 is down, it waits in the queue with its original time.
2. The API sends each submission's tests to Judge0 in batches of up to 20 (its default limit) and polls for results. Tokens are saved, so judging continues after a restart.
3. Output is compared by the API, ignoring trailing spaces and blank lines at the end.
4. Outcomes are: accepted, wrong answer, runtime error, time limit, compile error.
5. A fault in Judge0 itself is retried three times, then flagged for an organiser to rejudge. It never counts against the participant.
6. Organisers can fix a question's tests and rejudge all its submissions until the round is closed.
7. A member can have one submission per question waiting at a time.
8. **Run** tests code against the visible sample cases, costs nothing and has a 10-second cooldown.
9. Code is saved as the participant types, in the browser at once and on the server within 3 seconds. Unsubmitted code is never submitted automatically **[A]**.

### Live updates

Socket.IO sends small "this changed" messages, and the browser then fetches the data through the API with its normal permission checks. The exceptions are the round clock and the public leaderboard, which are sent directly, the leaderboard at most every 2 seconds. After a dropped connection the browser refetches everything.

| Room | Who | Receives |
|---|---|---|
| `public` | Everyone signed in | Round changes, clock, leaderboard |
| `team:<id>` | That team | Purse, cards, bets, submissions, workspace, Oracle history |
| `organisers` | Organisers | Everything, plus queue health |

## 6. Rules

### Registration

1. An organiser imports a CSV with the columns `team_code, team_name, member_name, is_team_admin`. The whole file is checked first, and any error rejects all of it with line numbers.
2. The import creates a login code and password for each member and gives the organiser one printable file of login slips. Passwords are not stored, and any member's can be reset.
3. On the day, organisers verify who is present, correct names, add or remove members, and set the Team Admin.
4. **Lock** requires every active team to have 3–4 verified members (editable) and exactly one Team Admin. A team that can't meet this can be withdrawn.
5. Lock gives each team its starting ₹50L. After it, only the Team Admin can be changed, for example if one leaves.

### Round 1

1. Every member gets the same 3 coding problems and 2 debugging challenges.
2. Each problem has its own reward, ₹10L to ₹16L.
3. Each wrong submission before the first correct one costs ₹2L, up to a cap per member **[A]**. Wrong answers, runtime errors and time limits count as wrong. Compile errors are free **[A]**.
4. A solved problem accepts no more submissions.
5. **Member's earnings = rewards − penalties.** This can be negative.
6. **Team purse = ₹50L + average of all members' earnings,** and never below ₹25L. Members who submit nothing count as zero.
7. No team is eliminated.

Example: earnings of ₹40L, ₹30L, ₹50L and ₹20L average ₹35L, giving a purse of ₹85L.

### Auction and Power Cards

1. Bidding is in person. The organiser records the card, winning team and price. A price above the team's purse is refused.
2. The Team Admin then picks the members who get the card, from 1 up to that card's N, in one final confirmation **[A]**. If N is larger than the team, the limit is the team's size.
3. Each card has its own N and its own number of copies.
4. One member can hold different cards, and the effects combine. They can't hold two of the same card **[A]**.
5. An organiser can undo a sale until the members are confirmed. The price is refunded.
6. The auction closes only when every sold card has been assigned.

| Card | Effect on that member's Round 2 question |
|---|---|
| Free Hit Shield | If they don't solve it, their share is refunded |
| Impact Player 1.5x | If they solve it, their return is multiplied by 1.5 (editable) |
| DRS Golden Pass | After a wrong submission, they can once see its first failing test: input, expected output and their output |

### Buckets and betting

1. Team Admins see bucket names and difficulty, never the questions.
2. Each team chooses exactly X buckets and places one bet on each. The total can be at most 80% of the purse left after the auction (editable).
3. Locking the slip is final and takes the bets from the purse.
4. If time runs out before a team locks, the system picks X buckets at random with bets of ₹0 **[A]**.
5. Until Round 2 is settled, the leaderboard shows each team's purse from before betting. Otherwise a falling purse would reveal the team's secret bets.

**When betting closes, each team gets its questions:**

1. Members are spread evenly across the team's buckets. Any extra ones go to buckets picked at random.
2. Each member gets one random question from their bucket. Teammates never get the same question.
3. A bucket's bet is split equally among its members. Any leftover rupees go one each to the first members, so shares always add up to the bet.

### Round 2

1. Questions appear when the round starts.
2. Members can submit until they solve it or time runs out. Wrong submissions cost nothing.
3. They see only the outcome, not how many tests passed.
4. Solved means every test passes.

| Result | No card | Free Hit Shield | Impact Player 1.5x |
|---|---|---|---|
| Solved | 2 × share | 2 × share | 3 × share |
| Not solved | 0 | 1 × share | 0 |

**Final purse = purse before betting − total bets + all members' returns.** Fractions of a rupee are rounded down.

Example: ₹85L purse with bets of ₹12L on Strings (two members, one solves), ₹10L on Logic (solved) and ₹8L on Maths (not solved) gives 85 − 30 + 32 = **₹87L**.

### Top 10

1. Teams are ranked by purse, then by Round 1 purse.
2. If teams are still tied for the last place, an organiser chooses and the choice is logged **[A]**.
3. An organiser confirms the list, which assigns seats T1–T10 in rank order.

### Finale

1. Each team has one shared workspace. One member types at a time and the others watch live. Any member can take over **[A]**.
2. The Oracle takes an input and returns an output. It is an organiser-written program kept in the database and run through Judge0, so it can be changed without redeploying.
3. Every answered query counts towards the team's limit and appears in its history. Failed ones don't count.
4. A team can submit repeatedly. **The latest judged submission is the one that counts.** The team sees how many of the 25 tests passed, not which **[A]**.
5. Participants see other teams' purses, but not their test results, until an organiser publishes the results.

**DRS shop.** The Team Admin asks an organiser, who records the purchase. The team must be able to afford it.

| Resource | Cost | What the team gets |
|---|---:|---|
| Additional Oracle queries | ₹10L | A higher limit, applied immediately |
| Hint | ₹15L | The next hint, shown on the team's screen |
| Failing test replay | ₹25L | The first failing test of their latest submission |

**Winner:** highest percentage of tests passed, then highest remaining purse, then earliest counted submission. Teams that never submit rank last.

## 7. Settings

All are editable by organisers and logged. A setting locks when the round that uses it starts. A round won't start while a setting it needs is undecided.

| Setting | Starts at |
|---|---|
| Team size | 3–4 |
| Starting purse, Round 1 floor | ₹50L, ₹25L |
| Round 1 penalty | ₹2L |
| Round 1 penalty cap per member | **Undecided** |
| Reward for each Round 1 problem | Set with the problem |
| Buckets per team (X) | **Undecided** |
| Bet limit, minimum bet per bucket | 80%, ₹0 |
| Bet return multiplier | 2 |
| Uses per card (N), separately for each card | **Undecided** |
| Copies of each card | 1 |
| Impact Player multiplier | 1.5 |
| Number of finalists | 10 |
| Free Oracle queries per team | **Undecided** |
| Queries per ₹10L purchase | **Undecided** |
| Shop prices | ₹10L, ₹15L, ₹25L |
| Shop purchase limits per team | No limit |
| Languages | C, C++, Java, Python 3 |
| Round durations | 35, 10, 10, 40, 60 minutes |

### Readiness checks

| Before | The system checks |
|---|---|
| Round 1 | Registration is locked, the penalty cap is set, there are 5 active problems with rewards and tests, Judge0 is responding |
| Auction | N is set for every card that has copies |
| Betting | X is set, is no larger than the smallest team or the number of active buckets, and every bucket has enough questions for the largest team. Warns if difficulty differs between buckets |
| Round 2 | Every member has exactly one question, Judge0 is responding |
| Finale | The Top 10 is confirmed, query numbers are set, the Oracle answers a test query. Warns if there aren't 25 hidden tests |

A bucket has enough questions when it holds at least *largest team ÷ X*, rounded up. With X = 2 and teams of 4, that is 2 per bucket. More is better, because neighbouring teams will otherwise see the same question.

## 8. Database

[supabase/migrations/](supabase/migrations/) has 30 tables. It was loaded into a test PostgreSQL, where 25 checks passed, including both worked examples above.

| Area | Tables |
|---|---|
| People | `users`, `teams`, `team_members`, `registrations` |
| Control | `competition_settings`, `rounds`, `extra_time`, `audit_logs` |
| Questions | `problems`, `test_cases`, `problem_hints` |
| Submissions | `submissions`, `submission_results`, `drafts`, `round1_results` |
| Purse | `purse_transactions` |
| Auction | `power_cards`, `auction_sales`, `power_card_assignments` |
| Round 2 | `buckets`, `bucket_questions`, `bet_slips`, `bets`, `question_assignments` |
| Finale | `finalists`, `finale_workspaces`, `oracle_queries`, `finale_resources`, `resource_purchases`, `finale_results` |

**Changes from the original table list**

| Original | Now |
|---|---|
| AuctionItems | `power_cards` and `auction_sales` |
| AuctionBids | Dropped, because bidding is in person |
| TeamBucketSelections, TeamBets | `bet_slips` and `bets`. A bet row is also the bucket choice |
| IndividualQuestionAssignments | `question_assignments` |
| One beneficiary per Power Card | Up to N members per card |

**Enforced by the database itself:** one Team Admin per team, one Round 2 question per member, no shared questions within a team, no negative purse, no duplicate transactions, no edited ledger or audit lines, one active round, one waiting submission per question.

The 3–4 member limit is checked by the API at lock, because it is an editable setting.

## 9. API

All routes start with `/api` and need a login. Input is validated with Zod schemas shared by both sides. Errors return `{ "error": { "code", "message" } }`.

### Participants

| Route | Purpose |
|---|---|
| `GET /me` | Own profile, team, role |
| `GET /state` | Current round, clock, server time |
| `GET /team` | Members, purse, ledger, cards |
| `GET /leaderboard` | Rankings |
| `GET /problems` | Own questions for the running round |
| `PUT /problems/:id/draft` | Save code |
| `POST /problems/:id/run` | Run on samples |
| `POST /problems/:id/submissions` | Submit |
| `GET /submissions` | Own submissions and outcomes |
| `POST /cards/golden-pass` | Reveal the failing test |

### Team Admin

| Route | Purpose |
|---|---|
| `POST /sales/:id/assignments` | Assign a card to members |
| `GET /buckets` | Buckets to choose from |
| `POST /bets` | Lock buckets and bets |

### Finalists

| Route | Purpose |
|---|---|
| `GET /finale` | Workspace, limits, history, hints, replays |
| `POST /finale/editor` | Take over typing |
| `PUT /finale/workspace` | Save code |
| `POST /finale/oracle` | Send a query |
| `POST /finale/submissions` | Submit for the team |

### Organisers

| Route | Purpose |
|---|---|
| `POST /admin/import` | Import the CSV |
| `/admin/teams`, `/admin/members` | Edit, verify, withdraw, set Team Admin, reset password |
| `POST /admin/registration/lock` | Lock (unlocking needs a Super Admin) |
| `GET`, `PATCH /admin/settings` | Settings |
| `/admin/problems`, `/admin/buckets` | Questions, tests, hints, buckets |
| `GET /admin/rounds/:code/readiness` | Readiness checks |
| `POST /admin/rounds/:code/{start,pause,resume,close}` | Round control |
| `POST /admin/rounds/:code/extra-time` | Extra time for one member |
| `GET /admin/submissions`, `POST /admin/problems/:id/rejudge` | Monitoring and rejudging |
| `POST /admin/sales`, `POST /admin/sales/:id/void` | Auction |
| `POST /admin/finalists` | Confirm the Top 10 |
| `POST /admin/purchases` | DRS shop |
| `POST /admin/corrections` | Purse correction |
| `POST /admin/results/publish` | Publish final results |
| `GET /admin/audit` | Audit log |
| `/admin/organisers` | Organiser accounts (Super Admin only) |

## 10. Screens

- **Participant:** login, team home (members, purse, ledger, cards, rank), coding screen (statement, editor, run, submit, results, clock), leaderboard, finale workspace.
- **Team Admin, added to team home:** assign cards, choose buckets and place bets with the remaining limit shown.
- **Organiser:** teams, questions and buckets, settings, round control with readiness checks and judging queue, auction, finale and shop, corrections and audit log.

Everyone sees the round name, clock and connection status at all times. Screens are designed for laptops. Everything works with a keyboard, and status is never shown by colour alone.

## 11. Project layout, commands and style

Three npm workspaces: frontend and backend stay separate and share only types and validation.

```
web/                    React app
  src/pages/            One folder per screen
  src/components/       Shared components, including shadcn/ui
  src/lib/              API client, socket, clock
api/                    Express app
  src/modules/<name>/   routes.ts (HTTP), service.ts (logic and SQL), rules.ts (pure calculations)
  src/judge/            Judge0 client and queue worker
  src/db/               Pool and transaction helper
  test/                 Tests that need a database
shared/                 Zod schemas and types
supabase/migrations/    SQL migrations
e2e/                    Playwright tests
load/                   Load test for 160 users
docs/                   Intent, event-day guide
```

| Task | Command |
|---|---|
| Install | `npm install` |
| Local database | `npx supabase start` (needs Docker Desktop running) |
| Reset database | `npx supabase db reset` |
| Run everything | `npm run dev` |
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| Unit and database tests | `npm test` |
| Browser tests | `npm run e2e` |
| Load test | `npm run load` |
| Build | `npm run build` |

**Versions** (current on 30 December 2026, pinned at setup): Node 24, React 19, Vite 8, TypeScript 7, Tailwind CSS 4, Express 5, Socket.IO 4, Zod 4, Vitest 5, Playwright 1.66.

**Style:** strict TypeScript, no `any`. Route files only handle HTTP. Calculations are pure functions with no database access, so they are easy to test:

```ts
// api/src/modules/round2/rules.ts

/** Splits a bet into whole-rupee shares that always add up to the bet. */
export function splitBet(bet: number, members: number): number[] {
  const base = Math.floor(bet / members);
  const leftover = bet % members;
  return Array.from({ length: members }, (_, i) => base + (i < leftover ? 1 : 0));
}
```

## 12. Testing

| Level | Covers |
|---|---|
| Unit (Vitest) | Every rule in section 6: scoring, caps, floors, splits, card effects, assignment, rankings and ties, clock |
| Database (Vitest on local Supabase) | Settlement, repeated requests, simultaneous purchases, permissions on every route, pause and restart |
| Browser (Playwright) | One full event with small teams, from import to winner |
| Judge0 | Real submissions in each language against the real server: every outcome, network blocked, infinite loops stopped |
| Load | 160 users: login, Round 1 traffic, a last-minute burst of 160 submissions |

A stand-in for Judge0 is used only in automated tests, never in the running app. Judge0 is only tested on Linux by its makers, so development on Windows uses the Linux server.

**Judge0 sizing.** If 160 people each submit 15 times in Round 1 with 10 tests per problem, that is 24,000 runs in 35 minutes, about 11 a second on average and more at the end. Start with 8 CPU cores, which gives 16 workers by default, and let the load test confirm the size. Keep each problem to about 10 tests.

### Working boundaries

- **Always:** run type check, lint and tests before finishing a module. Change purses only through the ledger function. Validate all input.
- **Ask first:** changing the schema after approval, adding a dependency, changing a rule in section 6, anything that costs money.
- **Never:** commit secrets, real participant data, hidden tests or the Oracle. Run participant code in the API. Send hidden data to a browser. Skip a failing test.

## 13. Build order and acceptance

This is the order in which parts depend on each other. The split across four developers is in [tasks/plan.md](tasks/plan.md), and each module is still finished and tested before anything is built on it.

| Step | Modules | Done when |
|---|---|---|
| 1 | `foundation`, `registration` | A 40-team CSV imports, everyone can sign in, lock enforces team size and one Team Admin, and a participant is refused on every organiser route |
| 2 | `rounds`, `purse` | A round survives pause, resume and an API restart with the right time left. Repeated and simultaneous purse changes stay correct |
| 3 | `judging` | Code in all four languages is judged on the real server. Submissions sent while Judge0 is off are judged when it returns, with their original times |
| 4 | `round1`, `leaderboard` | Five problems are scored, the ₹85L example matches, and the leaderboard updates within 3 seconds |
| 5 | `auction` | A sale takes the price from the purse, only the Team Admin can assign, each card respects its own N, and assignments are final |
| 6 | `round2` | Every member of 40 teams of 3 and 4 gets one question, the ₹87L example and all card effects match, and no other team can see bets, even through the leaderboard |
| 7 | `finale` | Top 10 confirmed, Oracle and shop work, 25 tests are scored, and the winner is right in all three tie-break cases |
| 8 | Hosting and rehearsal | Deployed, load targets met, and one full rehearsal run by the organisers |

### Load targets

With 160 users signed in from one internet address:

- Everyone can sign in within 2 minutes.
- 95% of API requests finish within 500 ms.
- 95% of submissions are judged within 30 seconds, and within 2 minutes during the last-minute burst.
- Restarting the API mid-round loses no submissions, and at most 3 seconds of typing.

### Original acceptance criteria

All are met by Build 1, with two changed by later decisions: bidding happens in person instead of on the platform, and a Power Card can go to several members instead of one.

## 14. Assumptions to confirm

These are my choices where the rules were silent. Approving the spec accepts them.

1. Unsubmitted code is never submitted automatically when time runs out.
2. The Round 1 penalty cap is per member, across all five problems.
3. Compile errors don't count as wrong submissions.
4. A Team Admin may give a card to fewer than N members. The unused uses are lost.
5. One member can hold different cards, but not two of the same card.
6. A team that doesn't lock its bets in time gets random buckets with ₹0 bets.
7. If teams are still tied for 10th after comparing Round 1 purses, an organiser chooses.
8. In the finale, one member types at a time while the others watch.
9. In the finale, the latest submission counts, even if an earlier one scored higher.
10. Finale teams see how many tests passed, but not which.

## 15. Open questions

None of these blocks the start of the build.

| Question | Needed before |
|---|---|
| Who provides the Linux server for Judge0, and the paid Render and Supabase plans? | Step 3 |
| Another team is providing the questions. Does that include the tests, hints, and the Oracle program with its five secret rules? | Step 4, for a real trial |
| Round 1 penalty cap per member. ₹10L would be five wrong submissions | Round 1 |
| N for each card | Auction |
| X, the buckets per team | Betting |
| Free Oracle queries per team, and queries per ₹10L purchase | Finale |
| Does the venue network allow live connections, and do all laptops share one internet address? | Step 8 |
