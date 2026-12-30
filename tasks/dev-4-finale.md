# Developer 4: Leaderboard and Finale

You own what everyone looks at during the day, and the whole finale. Rules are in [SPEC.md](../SPEC.md) and shared code is in [plan.md](plan.md).

**Your folders:** `api/src/modules/{team,leaderboard,finale}`, `web/src/components` (except the editor), and the matching pages in `web/src/pages`.

## Stage 1: Set up

### F1. Layout and shared components
The page frame and visual style, with a menu for each role and shared parts: tables, forms, confirmation boxes, errors, loading, rupee amounts.
- [ ] Round name, clock and connection status are visible on every page
- [ ] Everything works with the keyboard, and status is never shown by colour alone
- [ ] One example page shows every shared part, so others can copy from it

**Check:** use the example page without a mouse, at common laptop sizes.
**Needs:** P1. Connect the clock when P4 is ready. **Size:** medium

## Stage 2: Build

### F2. Rankings and leaderboard
The ranking calculations, `GET /leaderboard` and its live page.
- [ ] Ranked by purse, then Round 1 purse, and exact ties are shown as ties
- [ ] From the first locked bet until Round 2 is settled, purses are shown as they were before betting
- [ ] Updates within 3 seconds, and is sent at most every 2 seconds

**Check:** tests for ties and withdrawn teams. Lock a bet and confirm nothing public changes, on the page or in live messages.
**Needs:** P3. **Size:** medium

### F3. Team home
`GET /team`: members, purse, ledger in plain words, cards and who holds them, rank, and links to whatever the team can do now.
- [ ] Every purse change can be understood from the ledger alone
- [ ] Team Admins see their tasks, and other members don't
- [ ] A team can never open another team's page or data

**Check:** sign in as a member and a Team Admin of two teams, and compare.
**Needs:** F1, M2. **Size:** small

### F4. Confirming the Top 10
Organiser screen with `POST /admin/finalists`.
- [ ] Suggests the Top 10 and assigns seats T1–T10 in rank order
- [ ] If teams are tied for the last place, the organiser must choose, and the choice is logged
- [ ] Available only after Round 2 closes, and can't be changed once the finale starts

**Check:** tests with a clear cut-off, a two-way tie and a three-way tie.
**Needs:** F2. **Size:** small

### F5. Oracle
The finale page with `GET /finale`, and `POST /finale/oracle` with the query limit and history.
- [ ] Every answered query counts, and failed ones don't
- [ ] Teammates sending queries at the same moment can't go over the limit
- [ ] The Oracle's code and error details never reach the browser

**Check:** a test Oracle that works, one that crashes and one that never ends.
**Needs:** F4, C3, P4. **Size:** medium

### F6. Team workspace
Shared editor on the finale page: `POST /finale/editor` and `PUT /finale/workspace`. One member types and the others watch.
- [ ] Watchers see changes within 3 seconds
- [ ] After someone takes over, the previous typist's late saves are refused, so no code is overwritten
- [ ] Only finalists can open it, and code survives a refresh or crash

**Check:** three browsers in one team, passing control around while typing.
**Needs:** F5, C6. **Size:** medium

### F7. Finale submissions
`POST /finale/submissions`, which shows the team how many tests passed.
- [ ] Any member can submit for the team, one submission at a time
- [ ] The team sees the number passed, but not which tests
- [ ] Other teams' results stay hidden until published

**Check:** two members submit at the same moment. Inspect the responses for hidden data.
**Needs:** F6, C5. **Size:** small

### F8. DRS shop
Organiser screen with `POST /admin/purchases`. What was bought appears on the team's screen.
- [ ] Payment and item go through together or not at all, and only if the team can afford it
- [ ] Extra queries apply at once, hints come in order, and a replay shows the first failing test of the latest submission
- [ ] Refused when there is nothing to sell: no hints left, no failing test, or the limit reached

**Check:** tests for each item and each refusal, and for a double-click.
**Needs:** F5, F7, M2. **Size:** medium

### F9. Winner and results
The finale's readiness checks and closing step, the final ranking, and `POST /admin/results/publish`.
- [ ] Ranked by percentage passed, then purse, then earliest counted submission. Teams that never submitted come last
- [ ] The latest judged submission counts, even if an earlier one was better
- [ ] Organisers can check the results before publishing them to everyone

**Check:** tests where each tie-break decides the winner.
**Needs:** F7, F8, P4. **Size:** small
