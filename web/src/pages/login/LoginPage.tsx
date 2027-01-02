import { loginEmail } from '@cpl/shared';
import { useState, type FormEvent } from 'react';
import { signInWithRetry } from '../../lib/signInWithRetry.ts';
import { supabase } from '../../lib/supabase.ts';

export function LoginPage() {
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState('');
  const [problem, setProblem] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: loginEmail(String(form.get('code'))), password: String(form.get('password')) };
    setBusy(true);
    setProblem('');
    const { error } = await signInWithRetry(
      () => supabase.auth.signInWithPassword(credentials),
      (seconds) => setWaiting(`Many people are signing in. Trying again in ${seconds} seconds.`),
    );
    setBusy(false);
    setWaiting('');
    if (!error) return;
    if (error.code === 'invalid_credentials') setProblem('Wrong login code or password.');
    else if (error.status === 429) setProblem('Still too busy. Wait a minute, then try again.');
    else setProblem('Could not sign in. Check your connection and try again.');
  }

  const field = 'mt-1 block w-full rounded border border-gray-400 p-2';

  return (
    <form onSubmit={signIn} className="mx-auto mt-24 max-w-sm space-y-4 p-4">
      <h1 className="text-2xl font-bold">Coding Premier League</h1>
      <label className="block">
        Login code
        <input name="code" required autoFocus autoComplete="username" autoCapitalize="none" className={field} />
      </label>
      <label className="block">
        Password
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>
      <button disabled={busy} className="w-full rounded bg-blue-700 p-2 font-semibold text-white disabled:opacity-60">
        {busy ? 'Signing in' : 'Sign in'}
      </button>
      <p role="status">{waiting}</p>
      {problem && (
        <p role="alert" className="text-red-700">
          {problem}
        </p>
      )}
    </form>
  );
}
