import { useState } from 'react';
import { AuditPage } from '../audit/AuditPage.tsx';
import { OrganisersPage } from '../organisers/OrganisersPage.tsx';
import { ImportTeams } from '../registration/ImportTeams.tsx';
import { RoundControl } from '../rounds/RoundControl.tsx';
import { SettingsPage } from '../settings/SettingsPage.tsx';

const screens = {
  Rounds: RoundControl,
  Settings: SettingsPage,
  Teams: ImportTeams,
  'Audit log': AuditPage,
  Organisers: OrganisersPage,
};
type Screen = keyof typeof screens;

export function OrganiserPage({ superAdmin }: { superAdmin: boolean }) {
  const [current, setCurrent] = useState<Screen>('Rounds');
  const Current = screens[current];
  return (
    <>
      <nav className="flex gap-2 border-t border-gray-300 pt-4">
        {(Object.keys(screens) as Screen[])
          .filter((screen) => superAdmin || screen !== 'Organisers')
          .map((screen) => (
          <button
            key={screen}
            aria-current={screen === current ? 'page' : undefined}
            onClick={() => setCurrent(screen)}
            className="rounded border border-gray-400 px-3 py-1 aria-[current]:bg-blue-700 aria-[current]:text-white"
          >
            {screen}
          </button>
        ))}
      </nav>
      <Current />
    </>
  );
}
