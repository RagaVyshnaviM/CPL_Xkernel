import { AuditLog } from '@cpl/shared';
import { useCallback, useEffect, useState } from 'react';
import { apiGet } from '../../lib/api.ts';

const show = (value: unknown) => (value === null || value === undefined ? '' : JSON.stringify(value));

export function AuditPage() {
  const [entries, setEntries] = useState<AuditLog>([]);
  const [problem, setProblem] = useState('');
  const [more, setMore] = useState(false);

  /** The newest entries, or the ones older than `before`. */
  const load = useCallback((before?: number) => {
    apiGet(before ? `/admin/audit?before=${before}` : '/admin/audit')
      .then((body) => {
        const page = AuditLog.parse(body);
        setEntries((shown) => (before ? [...shown, ...page] : page));
        setMore(page.length === 100);
        setProblem('');
      })
      .catch((error: Error) => setProblem(error.message));
  }, []);
  useEffect(() => load(), [load]);

  return (
    <section className="space-y-2">
      <h2 className="text-xl font-bold">Audit log</h2>
      <button onClick={() => load()} className="rounded border border-gray-400 px-3 py-1">
        Refresh
      </button>
      {problem && <p role="alert">{problem}</p>}
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            {['When', 'Who', 'What', 'On', 'Change'].map((heading) => (
              <th key={heading} className="border-b border-gray-400 p-1">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className="align-top odd:bg-gray-50">
              <td className="p-1 whitespace-nowrap">{new Date(entry.createdAt).toLocaleString()}</td>
              <td className="p-1">{entry.actor ?? 'System'}</td>
              <td className="p-1">{entry.action}</td>
              <td className="p-1">{entry.target ?? entry.entity}</td>
              <td className="p-1 break-all">
                {show(entry.before)}
                {show(entry.before) && ' → '}
                {show(entry.after)}
                {entry.reason && ` (${entry.reason})`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {more && (
        <button onClick={() => load(entries.at(-1)!.id)} className="rounded border border-gray-400 px-3 py-1">
          Show older
        </button>
      )}
    </section>
  );
}
