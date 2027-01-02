import { Checks, RoundsOverview, roundNames, type RoundCode } from '@cpl/shared';
import { useState, type FormEvent } from 'react';
import { ApiFailure, apiGet, apiPost } from '../../lib/api.ts';
import { latestOnly } from '../../lib/latest.ts';
import { useLive } from '../../lib/socket.ts';

const button = 'rounded border border-gray-400 px-3 py-1 disabled:opacity-50';
const marks = { ok: '✓ Ready:', warning: '! Warning:', blocked: '✗ Blocked:' };

async function fetchScreen() {
  const overview = RoundsOverview.parse(await apiGet('/admin/rounds'));
  const next = overview.rounds.find((round) => round.status === 'pending')?.code;
  const checks = next ? Checks.parse(await apiGet(`/admin/rounds/${next}/readiness`)) : [];
  return { ...overview, next, checks };
}

export function RoundControl() {
  const [screen, setScreen] = useState<Awaited<ReturnType<typeof fetchScreen>>>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [load] = useState(() => latestOnly(fetchScreen, setScreen));
  useLive('round', load);
  useLive('submission', load);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem('');
    try {
      await action();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
      load();
    }
  }

  const post = (code: RoundCode, action: string, body: object = {}) =>
    apiPost(`/admin/rounds/${code}/${action}`, body);

  async function close(code: RoundCode) {
    if (!window.confirm(`Close ${roundNames[code]}? It is settled and cannot be opened again.`)) return;
    try {
      await post(code, 'close');
    } catch (error) {
      if (!(error instanceof ApiFailure) || error.code !== 'judge_errors') throw error;
      if (window.confirm(error.message)) await post(code, 'close', { confirmJudgeErrors: true });
    }
  }

  function grant(event: FormEvent<HTMLFormElement>, code: RoundCode) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const seconds = Math.round(Number(form.get('minutes')) * 60);
    void run(() => post(code, 'extra-time', { memberId: form.get('member'), seconds }));
  }

  if (!screen) return <p>Loading rounds</p>;
  const active = screen.rounds.find((round) => round.status === 'running' || round.status === 'paused');

  return (
    <section className="max-w-2xl space-y-4">
      <h2 className="text-xl font-bold">Round control</h2>
      <ol className="flex flex-wrap gap-3">
        {screen.rounds.map((round) => (
          <li key={round.code} className={round === active ? 'font-bold' : ''}>
            {roundNames[round.code]}: {round.status}
          </li>
        ))}
      </ol>
      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}

      {active && (
        <div className="space-y-3">
          <div className="flex gap-2">
            {active.status === 'running' ? (
              <button className={button} disabled={busy} onClick={() => run(() => post(active.code, 'pause'))}>
                Pause {roundNames[active.code]}
              </button>
            ) : (
              <button className={button} disabled={busy} onClick={() => run(() => post(active.code, 'resume'))}>
                Resume {roundNames[active.code]}
              </button>
            )}
            <button className={button} disabled={busy} onClick={() => run(() => close(active.code))}>
              Close {roundNames[active.code]}
            </button>
          </div>

          <form onSubmit={(event) => grant(event, active.code)} className="flex flex-wrap items-end gap-2">
            <label>
              Extra time for
              <select name="member" required className="mt-1 block rounded border border-gray-400 p-1">
                {screen.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Total minutes
              <input name="minutes" type="number" min="1" max="120" required className="mt-1 block w-24 rounded border border-gray-400 p-1" />
            </label>
            <button className={button} disabled={busy}>
              Give extra time
            </button>
          </form>
          <ul>
            {screen.extraTime
              .filter((grant) => grant.round === active.code)
              .map((grant) => (
                <li key={grant.member}>
                  {grant.member}: {Math.round((grant.seconds / 60) * 10) / 10} min extra
                </li>
              ))}
          </ul>
        </div>
      )}

      <p data-testid="queue">
        Judging queue: {screen.queue.waiting} waiting, {screen.queue.failed} failed
      </p>

      {screen.next && (
        <div className="space-y-2">
          <h3 className="font-semibold">Next: {roundNames[screen.next]}</h3>
          <ul>
            {screen.checks.map((check) => (
              <li key={check.label} className={check.level === 'blocked' ? 'text-red-700' : ''}>
                {marks[check.level]} {check.label}
              </li>
            ))}
          </ul>
          <button
            className={button}
            disabled={busy || screen.checks.some((check) => check.level === 'blocked')}
            onClick={() => run(() => post(screen.next!, 'start'))}
          >
            Start {roundNames[screen.next]}
          </button>
        </div>
      )}
    </section>
  );
}
