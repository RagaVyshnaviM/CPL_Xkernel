import { NewPassword, Organisers } from '@cpl/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiGet, apiPatch, apiPost } from '../../lib/api.ts';

const field = 'mt-1 block rounded border border-gray-400 p-1';
const button = 'rounded border border-gray-400 px-3 py-1';

export function OrganisersPage() {
  const [organisers, setOrganisers] = useState<Organisers>([]);
  const [problem, setProblem] = useState('');
  const [created, setCreated] = useState<{ loginCode: string; password: string }>();

  const load = useCallback(() => {
    apiGet('/admin/organisers')
      .then((body) => setOrganisers(Organisers.parse(body)))
      .catch((error: Error) => setProblem(error.message));
  }, []);
  useEffect(() => load(), [load]);

  async function run(action: () => Promise<void>) {
    setProblem('');
    try {
      await action();
      load();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const { loginCode, name } = Object.fromEntries(new FormData(form)) as Record<string, string>;
    void run(async () => {
      const { password } = NewPassword.parse(await apiPost('/admin/organisers', { loginCode, name }));
      setCreated({ loginCode: loginCode!.toLowerCase(), password });
      form.reset();
    });
  }

  function toggle(organiser: Organisers[number]) {
    const verb = organiser.disabled ? 'Enable' : 'Disable';
    if (!window.confirm(`${verb} ${organiser.name}?`)) return;
    void run(async () => void (await apiPatch(`/admin/organisers/${organiser.id}`, { disabled: !organiser.disabled })));
  }

  return (
    <section className="max-w-2xl space-y-3">
      <h2 className="text-xl font-bold">Organisers</h2>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label>
          New login code
          <input name="loginCode" required className={field} />
        </label>
        <label>
          Name
          <input name="name" required className={field} />
        </label>
        <button className={button}>Create organiser</button>
      </form>
      {created && (
        <p role="status">
          Password for <code>{created.loginCode}</code>: <code data-testid="password">{created.password}</code>. Write
          it down now; it is not shown again.
        </p>
      )}
      {problem && (
        <p role="alert" className="whitespace-pre-line text-red-700">
          {problem}
        </p>
      )}
      <ul className="space-y-1">
        {organisers.map((organiser) => (
          <li key={organiser.id} className="flex items-center gap-3">
            <span className="flex-1">
              {organiser.name} ({organiser.loginCode}){organiser.role === 'super_admin' && ' · Super Admin'}
              {organiser.disabled && ' · Disabled'}
            </span>
            {organiser.role === 'organiser' && (
              <button className={button} onClick={() => toggle(organiser)}>
                {organiser.disabled ? 'Enable' : 'Disable'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
