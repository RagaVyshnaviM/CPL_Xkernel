# Developer 1: Platform

You build what everyone else stands on, so P1 to P4 come before anything else. Rules are in [SPEC.md](../SPEC.md) and shared code is in [plan.md](plan.md).

**Your folders:** `api/src/{auth,db,realtime}`, `api/src/modules/{registration,settings,rounds,admin}`, `supabase/`, and the matching pages in `web/src/pages`.

## Stage 1: Set up

### P1. Project skeleton
Private GitHub repository with the three workspaces (`web`, `api`, `shared`), the commands from SPEC section 11, and automatic checks on every merge. The schema is the first migration.
- [ ] A new laptop goes from clone to running app with the README alone
- [ ] `npm run typecheck`, `lint`, `test` and `build` all pass, locally and on GitHub
- [x] `npx supabase db reset` creates all 30 tables

**Check:** another developer follows the README on their own laptop.
**Needs:** nothing. **Size:** medium

### P2. Logins and permissions
Login page, `GET /me`, the four route guards, and a script that creates test accounts for two teams and an organiser.
- [x] Organiser, Team Admin and member can each sign in and see the right role
- [x] Each guard refuses the wrong role, a disabled account and a missing or expired login
- [x] The login page retries by itself when Supabase says there are too many attempts

**Check:** database tests cover every guard and role combination.
**Needs:** P1. **Size:** medium

### P3. Transactions, audit and live updates
`withTx`, `audit`, `notify`, the shared error format, and Socket.IO with its three rooms.
- [x] Nobody can join another team's room, and participants can't join the organisers' room
- [x] Nothing is sent when a transaction fails
- [x] The browser reconnects and refetches after the connection drops

**Check:** tests with two signed-in teams. Stop and start the API with a page open.
**Needs:** P2. **Size:** medium

## Stage 2: Build

### P4. Round clock
`GET /state`, `assertCanAct`, `registerRound`, readiness, start, pause, resume, close and extra time, plus the browser countdown that follows server time. Close runs the round owner's settlement in the same transaction.
- [x] After pause, API restart and resume, the time left is unchanged
- [x] Close is refused before the last deadline or while submissions wait to be judged. Any flagged as judge errors are listed and need confirming
- [x] If settlement fails, the round stays open and nothing changes

**Check:** tests for two starts at once, an action sent at the same moment as a pause, and extra time for one member and for a finale team.
**Needs:** P3. **Size:** medium, high risk

### P5. First deployment
Main deploys automatically to Vercel and Render, connected to Supabase.
- [ ] Login and live updates work on the public address
- [ ] The Supabase Data API and public sign-up are switched off
- [ ] Secrets exist only in the hosting settings
- [ ] `NODE_ENV=production` is set on Render (it stops a round closing without settlement)
- [ ] The first Super Admin account exists on the hosted project (the screen can only create organisers)
- [ ] The API verifies TLS to the database (Supabase CA certificate, "Enforce SSL" on), and "require current password" is on

**Check:** sign in from a phone hotspot and from the college network.
**Needs:** P3. **Size:** small

### P6. CSV import and login slips
`POST /admin/import` checks the whole file, then creates teams, members and accounts. The organiser downloads printable login slips once.
- [x] A 40-team file imports, and every login on the slips works
- [x] Any bad row rejects the whole file and names the line: duplicate team, two Team Admins, too many members, missing name
- [x] If account creation fails partway, no half-imported teams are left behind

**Check:** import a good file and one bad file for each error.
**Needs:** P3. **Size:** medium

### P7. Team management and lock
`/admin/teams`, `/admin/members` and `POST /admin/registration/lock`: verify, rename, add, remove, withdraw, set the Team Admin, reset a password, lock.
- [ ] Lock lists every team that breaks the size or Team Admin rule, and refuses until they're fixed or withdrawn
- [ ] Lock gives each team ₹50L exactly once, even if pressed twice or unlocked and locked again
- [ ] After lock, only the Team Admin can be changed, and only a Super Admin can unlock

**Check:** tests for each refusal and for locking twice.
**Needs:** P6, M2. **Size:** medium

### P8. Settings and round control screens
`/admin/settings` for every setting in SPEC section 7, including the cards, shop and round durations. A round control screen with readiness checks, clock, pause, extra time and judging queue.
- [x] Undecided settings are clearly marked, and each setting locks when its round starts
- [x] The control screen shows what blocks the next round and why
- [x] Closing a round asks for confirmation

**Check:** an organiser who hasn't seen the screen can start, pause and resume a round.
**Needs:** P4. **Size:** medium

### P9. Audit log and organiser accounts
`GET /admin/audit` and `/admin/organisers`.
- [x] Every organiser action shows who, what, when and the change
- [x] Only a Super Admin can create or disable organisers, and disabling takes effect at once (close their live connections too; rooms are only set when a socket connects)

**Check:** do one action on every organiser screen and find each in the log.
**Needs:** P3. **Size:** small

### P10. Event-day setup and guide
Final hosting settings and `docs/event-day.md`: a checklist for the day before, a running order, and what to do when something breaks.
- [ ] Supabase sign-in limit raised and login sessions set to 12 hours. Check which hosted limit applies to password logins with a burst test; local Supabase does not enforce one. A longer `jwt_expiry` also keeps signed-out tokens valid that long
- [ ] Database backup taken and a restore tried
- [ ] The guide covers Judge0 down, API down, venue network down and a wrong purse

**Check:** another developer follows the guide without help.
**Needs:** P5, P8. **Size:** small
