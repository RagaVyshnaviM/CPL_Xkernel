import { ImportResult, type Slip } from '@cpl/shared';
import { useState, type ChangeEvent } from 'react';
import { apiPost } from '../../lib/api.ts';
import { slipsPage } from './slips.ts';

function download(slips: Slip[]) {
  const url = URL.createObjectURL(new Blob([slipsPage(slips)], { type: 'text/html' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'cpl-login-slips.html' });
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportTeams() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [slips, setSlips] = useState<Slip[]>();

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setProblem('');
    try {
      const result = ImportResult.parse(await apiPost('/admin/import', { csv: await file.text() }));
      setSlips(result.slips);
      download(result.slips); // straight away: the passwords cannot be fetched again
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
      input.value = ''; // so the corrected file can be chosen again
    }
  }

  return (
    <section className="max-w-xl space-y-2 border-t border-gray-300 pt-4">
      <h2 className="text-xl font-bold">Import teams</h2>
      <label className="block">
        CSV file with the columns team_code, team_name, member_name, is_team_admin
        <input type="file" accept=".csv,text/csv" onChange={upload} disabled={busy} className="mt-1 block" />
      </label>
      {busy && <p>Importing. This can take a minute.</p>}
      {problem && (
        <p role="alert" className="whitespace-pre-line text-red-700">
          {problem}
        </p>
      )}
      {slips && (
        <div>
          <p>
            Imported {slips.length} members. The login slips have been downloaded. They hold the only copy of the
            passwords, so keep that file safe and print it before leaving this page.
          </p>
          <button onClick={() => download(slips)} className="rounded border border-gray-400 px-3 py-1">
            Download the slips again
          </button>
        </div>
      )}
    </section>
  );
}
