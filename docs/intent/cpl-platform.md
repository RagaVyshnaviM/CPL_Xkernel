# CPL Platform: Confirmed Intent

Confirmed on 30 December 2026. This records the decisions made on top of the original CPL specification. Where the two differ, this document wins.

## Intent

- **Outcome:** one web platform that runs the whole CPL competition, from logins to declaring the winner.
- **Users:** 40 teams of 3–4, each member on their own laptop, their Team Admins, and the organisers.
- **Why now:** CPL runs at Anokha'27 on 21 January 2027, and several rules had to be settled before building.
- **Success:** all three rounds run without spreadsheets, every purse can be traced through its ledger, and a pause or restart loses nobody's work.
- **Constraint:** the tech stack in the original specification. Numbers are editable by organisers; rule logic is fixed, tested code.
- **Out of scope:** on-screen bidding, a rules engine, partial credit, cheating detection, phone support, reuse for other events.

## Builds

Build 1 can run the full event on its own.

| Area | Build 1: essential | Build 2: adds |
|---|---|---|
| Registration | CSV import, individual logins, one Team Admin per team, lock | Self check-in, Excel import |
| Coding | Editor, Judge0 judging, Round 1 scoring | Detailed individual performance views |
| Purse | Full ledger, organiser corrections with audit log | Purse history charts |
| Auction | Organiser records winning team and price; Team Admin picks the teammates; card effects apply | None |
| Round 2 | Buckets, secret bets, question assignment, settlement | None |
| Leaderboard | Live rankings, automatic Top 10 | Big-screen version, innings-break display with T1–T10 seats |
| Finale | Oracle, query limits and history, 25 hidden tests, winner ranking, organiser-entered DRS shop purchases | Self-service DRS shop, automatic Smartest Bidder |
| Admin | Editable numbers, questions, round start/stop, pause/resume | Single central dashboard |

Server-side timers, backend permission checks and recovery after a restart are all in Build 1.

## Rules

### Auction

1. Bidding happens in person, run by an organiser. There is no bidding on the platform.
2. The organiser records the winning team and price. The price is deducted from that team's purse, and a price the team cannot afford is refused.
3. A card can be used **N** times, once each on N different members of the team. Each of the three cards has its own N (uses per card), set separately by organisers and not decided yet. If a card's N is larger than the team, every member gets the card once.
4. The Team Admin immediately picks those members. The choice is final once confirmed.
5. Only the final sale is stored, not individual bids.

### Power Cards

Each use of a card affects only that member's Round 2 question, and every member it is used on gets the full effect. Examples use a ₹6L share.

| Card | Effect | Without the card | With the card |
|---|---|---|---|
| Free Hit Shield | If they fail, their share is refunded | Lose ₹6L | Lose nothing |
| Impact Player 1.5x | If they solve it, their return is multiplied by 1.5 | ₹12L back | ₹18L back |
| DRS Golden Pass | After a wrong submission, they can see one failing test case, once | See only pass or fail | See the input and expected output |

These effects are the choice "for now". The multiplier is editable. The number of copies and the uses (N) are editable separately for each card, starting at one copy of each.

### Buckets and betting

1. Every team chooses exactly **X** buckets. X is an organiser setting, not decided yet. The system refuses an X larger than the smallest team.
2. Only the Team Admin bets, placing one amount on each chosen bucket. Other teams cannot see it.
3. Total bets are capped at 80% of the purse left after the auction (editable).
4. Bets leave the purse when they are locked in.
5. Each member gets exactly one question from the chosen buckets, and every chosen bucket gets at least one question.
6. Member's share = bucket's bet ÷ number of the team's questions from that bucket. The system records each member's bucket, question, share and result.
7. Solved means every test case passes. There is no partial credit.
8. Solved returns 2 × the share. Failed or not submitted returns nothing. Card effects then apply.
9. Final purse = purse before betting − total bets + all members' returns.
10. Difficulty is kept equal across buckets. Organisers see a warning if the buckets don't match.

**Example:** a four-member team has ₹85L and bets ₹30L in total, with no cards.

| Bucket | Bet | Members | Result | Returned |
|---|---:|---:|---|---:|
| Strings | ₹12L | 2 (₹6L each) | One solves | ₹12L |
| Logic | ₹10L | 1 | Solves | ₹20L |
| Maths | ₹8L | 1 | Fails | ₹0 |

Final purse: 85 − 30 + 32 = **₹87L**

### If judging or the network fails

- An organiser pauses the round and the clock stops for everyone. On resume, everyone has the same time they had left.
- Submissions already sent keep their original time and are judged once the service is back.
- Code being typed is saved continuously, so a refresh or crash does not lose it.
- For one participant's problem, the round continues and an organiser can give that person extra time.

### Other accepted rules

- The ₹25L minimum purse applies only to Round 1.
- Wrong submissions cost nothing in Round 2.
- A tie for 10th place goes to the team with the higher Round 1 purse.
- In the finale, each team shares one workspace and makes one joint submission, which it can update until time ends.

## Changes from the original specification

- On-screen bidding, live bid updates and stored individual bids are dropped.
- A Power Card can go to N members instead of exactly one, with a separate N for each card. This replaces the "one beneficiary per Power Card" constraint.
- Rule logic is fixed code. Only numbers are editable.

## Still open

These are all settings, so none of them holds up the build.

- **X:** the number of buckets each team chooses.
- **N for each card:** the number of members it can be used on. Free Hit Shield, Impact Player 1.5x and DRS Golden Pass each need their own value.
