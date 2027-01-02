import { Health } from '@cpl/shared';
import { useEffect, useState } from 'react';

export function App() {
  const [status, setStatus] = useState('Connecting to the API');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((body) => setStatus(Health.safeParse(body).success ? 'API connected' : 'API error'))
      .catch(() => setStatus('API not reachable'));
  }, []);

  return (
    <main className="p-8">
      <h1 className="text-2xl font-bold">Coding Premier League</h1>
      <p role="status">{status}</p>
    </main>
  );
}
