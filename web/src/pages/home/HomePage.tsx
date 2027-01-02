import { Me } from '@cpl/shared';
import { useCallback, useState } from 'react';
import { apiGet } from '../../lib/api.ts';
import { useLive } from '../../lib/socket.ts';
import { supabase } from '../../lib/supabase.ts';

function roleName(me: Me) {
  if (me.role === 'super_admin') return 'Super Admin';
  if (me.role === 'organiser') return 'Organiser';
  return me.isTeamAdmin ? 'Team Admin' : 'Member';
}

export function HomePage() {
  const [me, setMe] = useState<Me>();
  const [problem, setProblem] = useState('');

  const load = useCallback(() => {
    apiGet('/me')
      .then((body) => {
        setMe(Me.parse(body));
        setProblem('');
      })
      .catch((error: Error) => setProblem(error.message));
  }, []);
  const connected = useLive('team', load);

  return (
    <main className="space-y-2 p-8">
      <h1 className="text-2xl font-bold">Coding Premier League</h1>
      <p role="status">{connected ? 'Connected' : 'Reconnecting'}</p>
      {problem && <p role="alert">{problem}</p>}
      {me && (
        <>
          <p>{me.name}</p>
          <p data-testid="role">{roleName(me)}</p>
          {me.team && <p>{me.team.name}</p>}
        </>
      )}
      <button onClick={() => supabase.auth.signOut({ scope: 'local' })} className="rounded border border-gray-400 px-3 py-1">
        Sign out
      </button>
    </main>
  );
}
