# Developer 2: Coding and Judging

You own everything from typing code to getting a result, and all of Round 1. Rules are in [SPEC.md](../SPEC.md) and shared code is in [plan.md](plan.md).

**Your folders:** `api/src/judge`, `api/src/modules/{problems,submissions,round1}`, `web/src/components/CodeEditor`, `load/`, and the matching pages in `web/src/pages`.

## Stage 1: Set up

### C1. Judge0 server
Judge0 1.13.1 on its own Ubuntu 22.04 server, set up as described in SPEC section 3, with the steps written in `docs/judge0.md`.
- [ ] C, C++, Java and Python programs run and return output
- [ ] Submitted code has no network access, and infinite loops and memory hogs are stopped
- [ ] Requests without the access token are refused, and the queue limit is 5000

**Check:** a small script runs every language and every outcome against the server.
**Needs:** a Linux server. **Size:** small, high risk

### C2. Question file template
The JSON format the question team fills in, with an example of each type and a command that checks a file and lists its mistakes.
- [ ] Covers coding, debugging (with broken starter code) and finale questions, samples, hidden tests, hints and rewards
- [ ] The checker reports missing or wrong fields in plain words
- [ ] Sent to the question team with a request for two sample questions

**Check:** someone outside the team fills in a question using only the template.
**Needs:** P1. **Size:** small

## Stage 2: Build

### C3. Judge0 connection
`runCode` and `judgeHealthy`, plus the stand-in used only by automated tests.
- [ ] Returns output, errors, time and memory for all four languages
- [ ] Text in any language, such as ₹ or Tamil, comes back unchanged
- [ ] A Judge0 failure is reported as a system fault, never as a wrong answer

**Check:** run against the real server, then again with it switched off.
**Needs:** C1. **Size:** small

### C4. Question management
`/admin/problems`: import a question file, then view, edit and switch questions on or off.
- [ ] The question team's sample files import without changes
- [ ] Organisers can edit statements, limits, rewards, tests and hints
- [ ] Hidden tests and Oracle code never appear in any response to a participant

**Check:** import the samples, and inspect participant responses for hidden data.
**Needs:** C2, P3. **Size:** medium

### C5. Submission queue
`enqueueSubmission`, the worker that judges in batches, `solvedMembers` and `firstFailingTest`. The clock check belongs to whoever calls it, so this can be built before P4.
- [ ] Submissions sent while Judge0 is off are judged when it returns, with their original times
- [ ] Restarting the API mid-judging loses nothing and judges nothing twice
- [ ] System faults are retried three times, then flagged, and never count against anyone

**Check:** tests for all five outcomes, plus killing the API while 20 submissions wait. Then try a first load test.
**Needs:** C3, P3. **Size:** medium, high risk

### C6. Coding screen
Question statement, editor, autosave, Run, Submit and results: `GET /problems`, `PUT /problems/:id/draft`, `POST /problems/:id/run`, `POST /problems/:id/submissions`, `GET /submissions`. Used by Rounds 1 and 2. In Round 2, a member's question comes from the `question_assignments` table.
- [ ] Questions appear only when the round starts, and members see only their own
- [ ] Refreshing or reopening the browser brings back the code, with at most 3 seconds lost
- [ ] Double-clicking Submit sends one submission, and a solved question accepts no more

**Check:** a browser test that types, refreshes, runs, submits wrong and then right.
**Needs:** C5, C4, P4. **Size:** medium

### C7. Round 1 scoring and settlement
The scoring rules, the Round 1 readiness checks and the settlement when the round closes.
- [ ] The ₹85L example matches, and the ₹25L floor and penalty cap hold
- [ ] Wrong submissions count only before the first correct one, and compile errors are free
- [ ] Settling writes each member's result, one ledger line per team, and the Round 1 purse used for ties

**Check:** tests for teams of 3 and 4, nobody submitting, negative earnings, and closing twice.
**Needs:** C5, M2, P4. **Size:** medium

### C8. Monitoring and rejudging
`GET /admin/submissions` and `POST /admin/problems/:id/rejudge`.
- [ ] Organisers can see waiting, failed and flagged submissions, and how long the queue is
- [ ] After a test is fixed, one action rejudges that question for everyone
- [ ] Rejudging keeps original times and is refused once the round is closed

**Check:** break a test on purpose, submit, fix it, rejudge and confirm the score changes.
**Needs:** C5, C4. **Size:** small

### C9. Load test
A script in `load/` for 160 users: sign in, save code, run, submit, and a last-minute burst.
- [ ] Runs from one internet address, like the venue
- [ ] Reports every load target in SPEC section 13 as passed or failed
- [ ] Refuses to run against an event with real teams in it

**Check:** a run with 20 users against the hosted app. The full run is J5.
**Needs:** C6, P5, P6. **Size:** small
