import type { RoundCode, Setting } from '@cpl/shared';

export interface Definition {
  key: string;
  group: string;
  label: string;
  kind: Setting['kind'];
  table: 'competition_settings' | 'power_cards' | 'finale_resources' | 'rounds';
  column: string;
  row?: string; // the `code` of the row; competition_settings has only one
  lock: RoundCode | 'registration'; // when it can no longer change
  empty?: 'undecided' | 'no limit';
  min?: number;
  max?: number;
}

const general = (
  group: string,
  key: string,
  label: string,
  kind: Definition['kind'],
  lock: Definition['lock'],
  extra: Partial<Definition> = {},
): Definition => ({ group, key, label, kind, lock, table: 'competition_settings', column: key, ...extra });

const cards = [
  ['free_hit_shield', 'Free Hit Shield'],
  ['impact_player', 'Impact Player'],
  ['drs_golden_pass', 'DRS Golden Pass'],
] as const;

const resources = [
  ['extra_queries', 'Extra Oracle queries'],
  ['hint', 'Hint'],
  ['test_replay', 'Failing test replay'],
] as const;

const card = (code: string, field: string, label: string, kind: Definition['kind'], lock: RoundCode, extra: Partial<Definition>): Definition => ({
  group: 'Power Cards', key: `card.${code}.${field}`, label, kind, lock, table: 'power_cards', column: field, row: code, ...extra,
});

const resource = (code: string, field: string, label: string, kind: Definition['kind'], extra: Partial<Definition>): Definition => ({
  group: 'DRS shop', key: `resource.${code}.${field}`, label, kind, lock: 'finale', table: 'finale_resources', column: field, row: code, ...extra,
});

const duration = (code: RoundCode, label: string): Definition => ({
  group: 'Round durations (minutes)', key: `duration.${code}`, label, kind: 'minutes', lock: code,
  table: 'rounds', column: 'duration_seconds', row: code, min: 1, max: 600,
});

/** Every setting in SPEC section 7. Rewards are set with each problem instead. */
export const definitions: Definition[] = [
  general('Teams', 'team_size_min', 'Smallest team', 'int', 'registration', { min: 1, max: 20 }),
  general('Teams', 'team_size_max', 'Largest team', 'int', 'registration', { min: 1, max: 20 }),
  general('Teams', 'starting_purse', 'Starting purse', 'money', 'registration'),
  general('Round 1', 'round1_purse_floor', 'Lowest purse after Round 1', 'money', 'round1'),
  general('Round 1', 'round1_penalty', 'Penalty for a wrong submission', 'money', 'round1'),
  general('Round 1', 'round1_penalty_cap', 'Most penalty per member', 'money', 'round1', { empty: 'undecided' }),
  general('Round 1', 'run_cooldown_seconds', 'Seconds between two Runs', 'int', 'round1', { min: 0, max: 600 }),
  general('Round 1', 'language_ids', 'Languages', 'languages', 'round1'),
  general('Betting and Round 2', 'buckets_per_team', 'Buckets per team (X)', 'int', 'betting', { empty: 'undecided', min: 1, max: 20 }),
  general('Betting and Round 2', 'bet_limit_percent', 'Most of the purse that can be bet (%)', 'int', 'betting', { min: 0, max: 100 }),
  general('Betting and Round 2', 'min_bet', 'Smallest bet per bucket', 'money', 'betting'),
  general('Betting and Round 2', 'bet_return_multiplier', 'Bet return multiplier', 'decimal', 'round2', { min: 0, max: 99 }),
  ...cards.flatMap(([code, name]) => [
    card(code, 'copies', `${name}: copies to sell`, 'int', 'auction', { min: 0, max: 100 }),
    card(code, 'max_uses', `${name}: members it can be used on (N)`, 'int', 'auction', { empty: 'undecided', min: 1, max: 20 }),
  ]),
  card('impact_player', 'multiplier', 'Impact Player multiplier', 'decimal', 'round2', { min: 1, max: 99 }),
  general('Finale', 'finalist_count', 'Number of finalists', 'int', 'finale', { min: 1, max: 100 }),
  general('Finale', 'oracle_free_queries', 'Free Oracle queries per team', 'int', 'finale', { empty: 'undecided', min: 0, max: 10_000 }),
  general('Finale', 'oracle_max_input_chars', 'Longest Oracle input (characters)', 'int', 'finale', { min: 1, max: 100_000 }),
  resource('extra_queries', 'quantity', 'Queries per purchase', 'int', { empty: 'undecided', min: 1, max: 10_000 }),
  ...resources.flatMap(([code, name]) => [
    resource(code, 'cost', `${name}: price`, 'money', {}),
    resource(code, 'max_per_team', `${name}: most per team`, 'int', { empty: 'no limit', min: 0, max: 1000 }),
  ]),
  duration('round1', 'Round 1'),
  duration('auction', 'Auction'),
  duration('betting', 'Betting'),
  duration('round2', 'Round 2'),
  duration('finale', 'Finale'),
];
