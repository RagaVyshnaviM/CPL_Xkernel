# Developer 3: Purse and Round 2

You own every calculation from the auction to the Round 2 settlement. Mistakes here change who qualifies, so tests matter most in this list. Rules are in [SPEC.md](../SPEC.md) and shared code is in [plan.md](plan.md).

**Your folders:** `api/src/modules/{purse,auction,round2}`, `e2e/`, and the matching pages in `web/src/pages`.

## Stage 1: Set up

### M1. Round 2 calculations
Plain functions with no database: check a bet slip, spread members across buckets, pick questions, split a bet into shares, work out a member's return with cards.
- [ ] The ₹87L example matches, and every row of the card table in SPEC section 6 is tested
- [ ] For every team size and every allowed X, each bucket gets a member, shares add up to the bet, and teammates never share a question
- [ ] Invalid slips are refused: wrong number of buckets, same bucket twice, over the limit, below the minimum

**Check:** tests that try thousands of random teams and bets.
**Needs:** P1. **Size:** medium

## Stage 2: Build

### M2. Purse ledger and corrections
`postPurse` around the database function, the ledger query used by team home, and `POST /admin/corrections` with its screen.
- [ ] Repeating a request changes nothing
- [ ] Twenty purchases at the same moment never take a purse below zero, and the ledger always adds up to the purse
- [ ] A correction needs a reason, and appears in the ledger and the audit log

**Check:** tests with simultaneous requests on a real database.
**Needs:** P3. **Size:** small. Finish this first, because P7, C7, F3 and F8 wait for it

### M3. Recording auction sales
Organiser screen with `POST /admin/sales` and `POST /admin/sales/:id/void`.
- [ ] A sale takes the price from the purse, and is refused if the team can't afford it or no copies are left
- [ ] Undoing a sale refunds it, frees the copy, and is refused once members are confirmed
- [ ] The screen shows who still has to assign a card

**Check:** two organisers sell the last copy at the same moment, and only one succeeds.
**Needs:** M2, P4. **Size:** medium

### M4. Assigning Power Cards
Team Admin screen with `POST /sales/:id/assignments`, plus the auction round's checks and closing rule.
- [ ] A card goes to between 1 and N members, or the whole team if N is larger, in one final confirmation
- [ ] Refused for ordinary members, other teams, and a member who already has that card
- [ ] The auction can't start until each card's N is set, or close until every sold card is assigned

**Check:** tests with a different N for each card, and for teams of 3 and 4.
**Needs:** M3. **Size:** small

### M5. Buckets
Organiser screen for `/admin/buckets`: create, rename, switch off, and choose the questions in each.
- [ ] A question can be in only one bucket
- [ ] Each bucket shows how many questions it has and how many it needs
- [ ] A warning appears when difficulty differs between buckets

**Check:** set up six buckets using only the screen.
**Needs:** P3, C4. **Size:** small

### M6. Choosing buckets and betting
Team Admin screen with `GET /buckets` and `POST /bets`, plus the betting round's checks.
- [ ] Shows the remaining limit while typing, and asks for confirmation before the final lock
- [ ] Locking saves the slip and takes the bets from the purse together, once
- [ ] Teammates see that bets are locked. No other team can see anything, including through live messages

**Check:** tests for the 80% limit, locking twice at once, and locking as time runs out.
**Needs:** M2, M5, P4. **Size:** medium

### M7. Assigning questions
Runs when betting closes: fills in missing slips with random buckets at ₹0, then gives every member their bucket, question and share.
- [ ] With 40 teams of 3 and 4, every member gets exactly one question
- [ ] Closing twice, or a failure partway, never leaves some teams assigned and others not
- [ ] The result can't be seen by anyone until Round 2 starts

**Check:** a 40-team test for each allowed X, with some teams that never locked.
**Needs:** M6. **Size:** small

### M8. DRS Golden Pass
`POST /cards/golden-pass` and its button on the coding screen, agreed with Developer 2.
- [ ] Works once, only for a member holding the card, and only after a wrong submission
- [ ] Shows the first failing test: input, expected output and their output
- [ ] What was revealed is still there after a refresh

**Check:** tests for each refusal, and for two clicks at once.
**Needs:** M4, C6. **Size:** small

### M9. Round 2 settlement
The Round 2 readiness checks, the settlement when the round closes, and a results view for each team.
- [ ] Every purse in a 40-team test matches a separate calculation, with all card combinations
- [ ] Closing twice pays once, and a failure partway pays nobody
- [ ] Each team can see how each member's share led to the final purse

**Check:** a spreadsheet worked out by hand for four teams, compared line by line.
**Needs:** M7, C5. **Size:** medium, high risk

### M10. Full-event browser test
One automated run with small teams, from import to winner. Add each round as it's finished instead of writing it all at the end.
- [ ] Covers import, lock, Round 1, auction, bets, Round 2, Top 10, finale and results
- [ ] Checks every purse against known amounts at the end of each round
- [ ] Runs on every merge

**Check:** passes three times in a row. This completes J4.
**Needs:** M9, C7, F9. **Size:** medium
