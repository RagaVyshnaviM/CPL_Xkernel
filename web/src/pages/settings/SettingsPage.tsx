import { languageNames, Settings, type Setting, type SettingValue } from '@cpl/shared';
import { useState, type FormEvent } from 'react';
import { apiGet, apiPatch } from '../../lib/api.ts';
import { latestOnly } from '../../lib/latest.ts';
import { useLive } from '../../lib/socket.ts';

const lakhs = (rupees: number) => `₹${rupees / 100_000}L`;

function read(form: FormData, setting: Setting): SettingValue {
  if (setting.kind === 'languages') return form.getAll(setting.key).map(Number);
  const text = String(form.get(setting.key));
  return text === '' ? null : Number(text);
}

function Field({ setting }: { setting: Setting }) {
  const { key, label, kind, value, locked, undecided, empty } = setting;
  const note = [
    kind === 'money' && typeof value === 'number' && lakhs(value),
    empty === 'no limit' && 'Empty means no limit',
    locked && 'Locked',
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {kind === 'languages' ? (
        <span className="flex gap-3">
          {label}:
          {Object.entries(languageNames).map(([id, name]) => (
            <label key={id}>
              <input type="checkbox" name={key} value={id} disabled={locked} defaultChecked={(value as number[]).includes(Number(id))} /> {name}
            </label>
          ))}
        </span>
      ) : (
        <label className="flex flex-1 items-center justify-between gap-2">
          {label}
          <input
            name={key}
            type="number"
            step={kind === 'decimal' ? '0.01' : '1'}
            required={!empty}
            disabled={locked}
            defaultValue={(value as number | null) ?? ''}
            className="w-36 rounded border border-gray-400 p-1 disabled:bg-gray-100"
          />
        </label>
      )}
      <span className="w-40 text-sm text-gray-600">
        {undecided && <strong className="rounded bg-yellow-200 px-2 text-black">Undecided</strong>} {note.join(' · ')}
      </span>
    </div>
  );
}

export function SettingsPage() {
  const [settings, setSettings] = useState<Setting[]>();
  const [message, setMessage] = useState({ ok: true, text: '' });
  const [load] = useState(() => latestOnly(async () => Settings.parse(await apiGet('/admin/settings')), setSettings));
  useLive('round', load); // a round starting locks settings

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const changes = Object.fromEntries(
      settings!
        .filter((setting) => !setting.locked)
        .map((setting) => [setting, read(form, setting)] as const)
        .filter(([setting, value]) => JSON.stringify(value) !== JSON.stringify(setting.value))
        .map(([setting, value]) => [setting.key, value]),
    );
    try {
      await apiPatch('/admin/settings', { changes });
      setMessage({ ok: true, text: 'Saved' });
      load();
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    }
  }

  if (!settings) return <p>Loading settings</p>;
  const groups = [...new Set(settings.map((setting) => setting.group))];

  return (
    <form onSubmit={save} className="max-w-2xl space-y-4">
      <h2 className="text-xl font-bold">Settings</h2>
      <p>Amounts are in rupees: ₹1L is 100000.</p>
      {groups.map((group) => (
        <fieldset key={group} className="space-y-2">
          <legend className="font-semibold">{group}</legend>
          {settings
            .filter((setting) => setting.group === group)
            .map((setting) => (
              // The value is in the key, so a change made elsewhere replaces what the box shows.
              <Field key={`${setting.key}:${JSON.stringify(setting.value)}`} setting={setting} />
            ))}
        </fieldset>
      ))}
      <button className="rounded bg-blue-700 px-4 py-2 font-semibold text-white">Save settings</button>
      {message.text && (
        <p role={message.ok ? 'status' : 'alert'} className={message.ok ? '' : 'text-red-700'}>
          {message.text}
        </p>
      )}
    </form>
  );
}
