import { languageNames, type RoundCode, type Setting, type SettingValue } from '@cpl/shared';
import { audit } from '../../db/audit.ts';
import type { Tx } from '../../db/tx.ts';
import { HttpError } from '../../errors.ts';
import { notify } from '../../realtime/io.ts';
import { lockRounds } from '../rounds/service.ts';
import { definitions, type Definition } from './definitions.ts';

/** The one-row settings, for the other modules. NULL means not decided yet. */
export interface Settings {
  registrationLockedAt: Date | null;
  resultsPublishedAt: Date | null;
  teamSizeMin: number;
  teamSizeMax: number;
  startingPurse: number;
  round1Penalty: number;
  round1PenaltyCap: number | null;
  round1PurseFloor: number;
  bucketsPerTeam: number | null;
  betLimitPercent: number;
  minBet: number;
  betReturnMultiplier: number;
  finalistCount: number;
  oracleFreeQueries: number | null;
  oracleMaxInputChars: number;
  runCooldownSeconds: number;
  languageIds: number[];
}

// Rupee amounts are bigint and multipliers numeric, which pg returns as strings.
const toNumber = (value: unknown) => (typeof value === 'string' ? Number(value) : value);

export async function getSettings(tx: Tx): Promise<Settings> {
  const { rows } = await tx.query<Record<string, unknown>>('select * from competition_settings');
  return Object.fromEntries(
    Object.entries(rows[0]!).map(([column, value]) => [
      column.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase()),
      toNumber(value),
    ]),
  ) as unknown as Settings;
}

export async function listSettings(tx: Tx): Promise<Setting[]> {
  const tables = new Map<string, Record<string, unknown>[]>();
  for (const table of new Set(definitions.map((definition) => definition.table))) {
    tables.set(table, (await tx.query<Record<string, unknown>>(`select * from ${table}`)).rows);
  }
  const rounds = tables.get('rounds') as { code: RoundCode; status: string }[];
  const registered = tables.get('competition_settings')![0]!.registration_locked_at !== null;

  return definitions.map((definition) => {
    const { key, group, label, kind, table, column, row, lock, empty } = definition;
    const record = tables.get(table)!.find((candidate) => !row || candidate.code === row)!;
    let value = toNumber(record[column]) as SettingValue;
    if (kind === 'minutes') value = (value as number) / 60;
    return {
      key,
      group,
      label,
      kind,
      value,
      empty: empty ?? null,
      undecided: value === null && empty === 'undecided',
      locked: lock === 'registration' ? registered : rounds.find((round) => round.code === lock)!.status !== 'pending',
    };
  });
}

function check({ label, kind, empty, min = 0, max = 1_000_000_000_000 }: Definition, value: SettingValue): void {
  const bad = (reason: string) => {
    throw new HttpError(400, 'invalid_setting', `${label}: ${reason}`);
  };
  if (value === null) {
    if (!empty) bad('a value is needed');
    return;
  }
  if (kind === 'languages') {
    if (!Array.isArray(value) || !value.length || value.some((id) => !languageNames[id])) bad('choose at least one language');
    return;
  }
  if (typeof value !== 'number') return bad('must be a number');
  if (value < min || value > max) bad(`must be between ${min} and ${max}`);
  const whole = kind === 'decimal' ? Number(value.toFixed(2)) : Math.round(value);
  if (value !== whole) bad(kind === 'decimal' ? 'at most two decimal places' : 'must be a whole number');
}

/** Saves all the changes or none of them. */
export async function updateSettings(tx: Tx, changes: Record<string, SettingValue>, actorId: string): Promise<void> {
  await lockRounds(tx); // so a round cannot start while its settings are changing
  const current = await listSettings(tx);
  const before: Record<string, SettingValue> = {};
  const after: Record<string, SettingValue> = {};

  for (const [key, value] of Object.entries(changes)) {
    const definition = definitions.find((candidate) => candidate.key === key);
    if (!definition) throw new HttpError(400, 'invalid_setting', `There is no setting called ${key}`);
    const now = current.find((setting) => setting.key === key)!;
    if (JSON.stringify(now.value) === JSON.stringify(value)) continue;
    if (now.locked) throw new HttpError(409, 'setting_locked', `${definition.label} can no longer be changed`);
    check(definition, value);
    before[key] = now.value;
    after[key] = value;

    // Table and column names come from `definitions`, never from the request.
    const { table, column, row, kind } = definition;
    const saved = tx.query(`update ${table} set ${column} = $1${row ? ' where code = $2' : ', updated_at = now()'}`, [
      kind === 'minutes' ? (value as number) * 60 : value,
      ...(row ? [row] : []),
    ]);
    await saved.catch((error: { code?: string }) => {
      // 23514: a database check, such as the smallest team being larger than the largest.
      if (error.code === '23514') throw new HttpError(400, 'invalid_setting', `${definition.label}: not allowed with the other values`);
      throw error;
    });
  }

  if (!Object.keys(after).length) return;
  await audit(tx, { actorId, action: 'settings.update', entity: 'settings', before, after });
  notify(tx, 'public', 'round'); // durations and readiness may have changed
}
