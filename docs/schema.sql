-- CPL Platform: proposed Build 1 schema.
-- Becomes the first file in supabase/migrations/ once SPEC.md is approved.
-- All money is whole rupees (bigint). 1 lakh = 100000.

-- ---------------------------------------------------------------- types

create type user_role           as enum ('participant', 'organiser', 'super_admin');
create type registration_status as enum ('pending', 'verified', 'rejected');
create type round_code          as enum ('round1', 'auction', 'betting', 'round2', 'finale');
create type round_status        as enum ('pending', 'running', 'paused', 'closed');
create type problem_round       as enum ('round1', 'round2', 'finale');
create type problem_kind        as enum ('coding', 'debugging', 'oracle');
create type difficulty          as enum ('easy', 'medium', 'hard');
create type submission_kind     as enum ('run', 'submit');
create type submission_status   as enum ('queued', 'judging', 'judged', 'judge_error');
create type verdict             as enum ('accepted', 'wrong_answer', 'runtime_error', 'time_limit', 'compile_error');
create type card_code           as enum ('free_hit_shield', 'impact_player', 'drs_golden_pass');
create type resource_code       as enum ('extra_queries', 'hint', 'test_replay');
create type query_status        as enum ('pending', 'done', 'error');
create type purse_txn_type      as enum (
  'starting_purse', 'round1_result', 'card_purchase', 'card_refund',
  'bet_placed', 'bet_return', 'resource_purchase', 'correction'
);

-- ---------------------------------------------------------------- people and teams

create table users (
  id           uuid primary key references auth.users (id) on delete cascade,
  role         user_role not null default 'participant',
  login_code   text not null unique,
  display_name text not null,
  disabled_at  timestamptz,
  created_at   timestamptz not null default now()
);

create table teams (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null,
  purse        bigint not null default 0 check (purse >= 0), -- changed only by post_purse_transaction()
  round1_purse bigint,                                       -- set at Round 1 settlement, breaks ties for 10th
  withdrawn_at timestamptz,
  created_at   timestamptz not null default now()
);
create unique index teams_name_key on teams (lower(name));

create table team_members (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references teams (id),
  user_id       uuid not null unique references users (id) on delete cascade,
  is_team_admin boolean not null default false,
  unique (id, team_id)
);
create unique index one_admin_per_team on team_members (team_id) where is_team_admin;
create index team_members_team_idx on team_members (team_id);

create table registrations (
  member_id   uuid primary key references team_members (id) on delete cascade,
  status      registration_status not null default 'pending',
  verified_by uuid references users (id),
  verified_at timestamptz
);

-- ---------------------------------------------------------------- settings, rounds, audit

-- One row. NULL means "not decided yet"; the round that needs it will not start.
create table competition_settings (
  id                     boolean primary key default true check (id),
  registration_locked_at timestamptz,
  results_published_at   timestamptz,
  team_size_min          smallint not null default 3 check (team_size_min >= 1),
  team_size_max          smallint not null default 4,
  starting_purse         bigint   not null default 5000000 check (starting_purse >= 0),
  round1_penalty         bigint   not null default 200000  check (round1_penalty >= 0),
  round1_penalty_cap     bigint   check (round1_penalty_cap >= 0),         -- per member, undecided
  round1_purse_floor     bigint   not null default 2500000 check (round1_purse_floor >= 0),
  buckets_per_team       smallint check (buckets_per_team >= 1),           -- X, undecided
  bet_limit_percent      smallint not null default 80 check (bet_limit_percent between 0 and 100),
  min_bet                bigint   not null default 0 check (min_bet >= 0), -- per bucket
  bet_return_multiplier  numeric(4,2) not null default 2 check (bet_return_multiplier >= 0),
  finalist_count         smallint not null default 10 check (finalist_count >= 1),
  oracle_free_queries    smallint check (oracle_free_queries >= 0),        -- per team, undecided
  oracle_max_input_chars integer  not null default 2000 check (oracle_max_input_chars > 0),
  run_cooldown_seconds   smallint not null default 10 check (run_cooldown_seconds >= 0),
  language_ids           integer[] not null default '{50,54,62,71}',       -- Judge0: C, C++, Java, Python 3
  updated_at             timestamptz not null default now(),
  check (team_size_max >= team_size_min)
);
insert into competition_settings default values;

create table rounds (
  code             round_code primary key,
  position         smallint not null unique,
  duration_seconds integer not null check (duration_seconds > 0),
  status           round_status not null default 'pending',
  started_at       timestamptz,
  ends_at          timestamptz, -- set only while running
  remaining_ms     bigint,      -- set only while paused; negative if only extra time was left
  closed_at        timestamptz,
  check ((status = 'running') = (ends_at is not null)),
  check ((status = 'paused')  = (remaining_ms is not null)),
  check ((status = 'closed')  = (closed_at is not null))
);
create unique index one_active_round on rounds ((true)) where status in ('running', 'paused');
insert into rounds (code, position, duration_seconds) values
  ('round1', 1, 2100), ('auction', 2, 600), ('betting', 3, 600), ('round2', 4, 2400), ('finale', 5, 3600);

create table extra_time (
  round_code round_code not null references rounds (code),
  member_id  uuid not null references team_members (id),
  seconds    integer not null check (seconds > 0),
  granted_by uuid not null references users (id),
  primary key (round_code, member_id)
);

create table audit_logs (
  id         bigint generated always as identity primary key,
  actor_id   uuid references users (id), -- NULL when the system acted
  action     text not null,
  entity     text not null,
  entity_id  text,
  before     jsonb,
  after      jsonb,
  reason     text,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on audit_logs (created_at desc);

-- ---------------------------------------------------------------- problems

create table problems (
  id                 uuid primary key default gen_random_uuid(),
  round              problem_round not null,
  kind               problem_kind not null,
  position           smallint not null default 0,
  title              text not null,
  statement          text not null,
  difficulty         difficulty not null,
  reward             bigint check (reward >= 0),         -- Round 1 only
  starter_code       jsonb not null default '{}',        -- {"71": "..."} keyed by language id
  cpu_time_limit     numeric(4,1) not null default 2 check (cpu_time_limit > 0),
  memory_limit_kb    integer not null default 256000 check (memory_limit_kb > 0),
  oracle_language_id integer,                            -- finale only, never sent to a browser
  oracle_source      text,                               -- finale only, never sent to a browser
  active             boolean not null default true,
  check ((round = 'round1') = (reward is not null)),
  check ((round = 'finale') = (kind = 'oracle')),
  check ((round = 'finale') = (oracle_source is not null and oracle_language_id is not null))
);
create unique index one_active_finale_problem on problems ((true)) where round = 'finale' and active;

create table test_cases (
  id              uuid primary key default gen_random_uuid(),
  problem_id      uuid not null references problems (id) on delete cascade,
  position        smallint not null,
  input           text not null,
  expected_output text not null,
  is_sample       boolean not null default false, -- samples are visible and used by Run
  unique (problem_id, position)
);

create table problem_hints (
  problem_id uuid not null references problems (id) on delete cascade,
  position   smallint not null,
  body       text not null,
  primary key (problem_id, position)
);

-- ---------------------------------------------------------------- submissions

create table submissions (
  id             uuid primary key default gen_random_uuid(),
  client_key     uuid not null, -- made by the browser, so a retried request is not a second submission
  round_code     round_code not null references rounds (code),
  problem_id     uuid not null references problems (id),
  team_id        uuid not null,
  member_id      uuid not null,
  kind           submission_kind not null,
  language_id    integer not null,
  source         text not null,
  status         submission_status not null default 'queued',
  verdict        verdict,
  passed_count   smallint,
  total_count    smallint,
  compile_output text,
  attempts       smallint not null default 0,
  submitted_at   timestamptz not null default now(),
  judged_at      timestamptz,
  foreign key (member_id, team_id) references team_members (id, team_id),
  unique (member_id, client_key),
  check ((status = 'judged') = (verdict is not null))
);
create index submissions_queue_idx  on submissions (submitted_at) where status in ('queued', 'judging');
create index submissions_member_idx on submissions (member_id, problem_id, submitted_at);
create index submissions_team_idx   on submissions (team_id, round_code, submitted_at);
create unique index one_pending_submit_per_member on submissions (member_id, problem_id)
  where kind = 'submit' and status in ('queued', 'judging');
create unique index one_pending_finale_submit_per_team on submissions (team_id)
  where kind = 'submit' and round_code = 'finale' and status in ('queued', 'judging');

create table submission_results (
  submission_id uuid not null references submissions (id) on delete cascade,
  test_case_id  uuid not null references test_cases (id),
  judge0_token  text,
  verdict       verdict,
  stdout        text, -- truncated by the API
  time_ms       integer,
  memory_kb     integer,
  primary key (submission_id, test_case_id)
);

create table drafts (
  member_id   uuid not null references team_members (id),
  problem_id  uuid not null references problems (id),
  language_id integer not null,
  source      text not null,
  updated_at  timestamptz not null default now(),
  primary key (member_id, problem_id)
);

create table round1_results (
  member_id    uuid primary key references team_members (id),
  solved_count smallint not null,
  rewards      bigint not null,
  penalties    bigint not null,
  earnings     bigint not null,
  check (earnings = rewards - penalties)
);

-- ---------------------------------------------------------------- purse ledger

create table purse_transactions (
  id              bigint generated always as identity primary key,
  team_id         uuid not null references teams (id),
  type            purse_txn_type not null,
  amount          bigint not null, -- signed
  balance_after   bigint not null check (balance_after >= 0),
  idempotency_key text not null unique,
  member_id       uuid references team_members (id),
  note            text,
  created_by      uuid references users (id), -- NULL when the system acted
  created_at      timestamptz not null default now(),
  check (type <> 'correction' or (note is not null and created_by is not null))
);
create index purse_transactions_team_idx on purse_transactions (team_id, id);

-- The only way a purse changes. Repeating a key returns the first result and changes nothing.
-- An unaffordable amount breaks teams_purse_check and rolls the whole transaction back.
create function post_purse_transaction(
  p_team_id uuid, p_type purse_txn_type, p_amount bigint, p_key text,
  p_created_by uuid default null, p_note text default null, p_member_id uuid default null
) returns purse_transactions
language plpgsql set search_path = public as $$
declare
  v_txn purse_transactions;
  v_balance bigint;
begin
  perform 1 from teams where id = p_team_id for update;
  if not found then
    raise exception 'unknown team %', p_team_id;
  end if;

  select * into v_txn from purse_transactions where idempotency_key = p_key;
  if found then
    if v_txn.team_id <> p_team_id or v_txn.type <> p_type or v_txn.amount <> p_amount then
      raise exception 'idempotency key % reused for a different transaction', p_key;
    end if;
    return v_txn;
  end if;

  update teams set purse = purse + p_amount where id = p_team_id returning purse into v_balance;
  insert into purse_transactions
    (team_id, type, amount, balance_after, idempotency_key, member_id, note, created_by)
  values
    (p_team_id, p_type, p_amount, v_balance, p_key, p_member_id, p_note, p_created_by)
  returning * into v_txn;
  return v_txn;
end $$;

create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;
create trigger purse_transactions_append_only before update or delete on purse_transactions
  for each row execute function forbid_change();
create trigger audit_logs_append_only before update or delete on audit_logs
  for each row execute function forbid_change();

-- ---------------------------------------------------------------- auction and Power Cards

create table power_cards (
  code       card_code primary key,
  name       text not null,
  copies     smallint not null default 1 check (copies >= 0),
  max_uses   smallint check (max_uses >= 1), -- N for this card, undecided
  multiplier numeric(4,2) check (multiplier >= 1),
  check ((code = 'impact_player') = (multiplier is not null))
);
insert into power_cards (code, name, multiplier) values
  ('free_hit_shield', 'Free Hit Shield', null),
  ('impact_player',   'Impact Player 1.5x', 1.5),
  ('drs_golden_pass', 'DRS Golden Pass', null);

create table auction_sales (
  id          uuid primary key default gen_random_uuid(),
  card_code   card_code not null references power_cards (code),
  team_id     uuid not null references teams (id),
  price       bigint not null check (price >= 0),
  sold_by     uuid not null references users (id),
  sold_at     timestamptz not null default now(),
  assigned_at timestamptz, -- Team Admin confirmed the members; final
  voided_at   timestamptz, -- organiser undid the sale before assignment
  unique (id, team_id, card_code),
  check (assigned_at is null or voided_at is null)
);

create table power_card_assignments (
  sale_id               uuid not null,
  team_id               uuid not null,
  card_code             card_code not null,
  member_id             uuid not null,
  used_at               timestamptz, -- DRS Golden Pass only
  revealed_test_case_id uuid references test_cases (id),
  primary key (sale_id, member_id),
  unique (card_code, member_id), -- nobody holds the same card twice
  foreign key (sale_id, team_id, card_code) references auction_sales (id, team_id, card_code),
  foreign key (member_id, team_id) references team_members (id, team_id)
);

-- ---------------------------------------------------------------- buckets, bets, assignments

create table buckets (
  id       uuid primary key default gen_random_uuid(),
  name     text not null unique,
  position smallint not null default 0,
  active   boolean not null default true
);

create table bucket_questions (
  bucket_id  uuid not null references buckets (id) on delete cascade,
  problem_id uuid not null unique references problems (id) on delete cascade,
  primary key (bucket_id, problem_id)
);

-- A slip exists only once it is locked. The bets on it are also the team's bucket choices.
create table bet_slips (
  team_id      uuid primary key references teams (id),
  purse_before bigint not null,
  locked_by    uuid references users (id), -- NULL when the system filled it in at time up
  locked_at    timestamptz not null default now()
);

create table bets (
  team_id   uuid not null references bet_slips (team_id),
  bucket_id uuid not null references buckets (id),
  amount    bigint not null check (amount >= 0),
  primary key (team_id, bucket_id)
);

create table question_assignments (
  member_id  uuid primary key, -- exactly one Round 2 question each
  team_id    uuid not null,
  bucket_id  uuid not null,
  problem_id uuid not null,
  share      bigint not null check (share >= 0),
  solved     boolean, -- set at settlement
  returned   bigint,  -- set at settlement
  unique (team_id, problem_id), -- teammates never share a question
  foreign key (member_id, team_id) references team_members (id, team_id),
  foreign key (team_id, bucket_id) references bets (team_id, bucket_id),
  foreign key (bucket_id, problem_id) references bucket_questions (bucket_id, problem_id),
  check ((solved is null) = (returned is null))
);

-- ---------------------------------------------------------------- finale

create table finalists (
  team_id        uuid primary key references teams (id),
  seat           smallint not null unique check (seat >= 1), -- shown as T1, T2, ...
  purse_at_entry bigint not null
);

create table finale_workspaces (
  team_id          uuid primary key references finalists (team_id),
  editor_member_id uuid, -- the one member who can type; others watch
  language_id      integer not null,
  source           text not null default '',
  updated_at       timestamptz not null default now(),
  foreign key (editor_member_id, team_id) references team_members (id, team_id)
);

create table oracle_queries (
  id         bigint generated always as identity primary key,
  client_key uuid not null,
  team_id    uuid not null references finalists (team_id),
  member_id  uuid not null,
  input      text not null,
  output     text,
  status     query_status not null default 'pending', -- 'error' does not count against the limit
  created_at timestamptz not null default now(),
  foreign key (member_id, team_id) references team_members (id, team_id),
  unique (member_id, client_key)
);
create index oracle_queries_team_idx on oracle_queries (team_id, id);

create table finale_resources (
  code         resource_code primary key,
  name         text not null,
  cost         bigint not null check (cost >= 0),
  quantity     smallint check (quantity >= 1),    -- queries per purchase, undecided
  max_per_team smallint check (max_per_team >= 0), -- NULL means no limit
  check (code = 'extra_queries' or quantity is null)
);
insert into finale_resources (code, name, cost) values
  ('extra_queries', 'Additional Oracle queries', 1000000),
  ('hint',          'Hint',                      1500000),
  ('test_replay',   'Failing test replay',       2500000);

create table resource_purchases (
  id                    uuid primary key default gen_random_uuid(),
  client_key            uuid not null unique,
  team_id               uuid not null references finalists (team_id),
  resource_code         resource_code not null references finale_resources (code),
  cost                  bigint not null,
  queries_granted       smallint,
  hint_problem_id       uuid,
  hint_position         smallint,
  submission_id         uuid references submissions (id),
  revealed_test_case_id uuid references test_cases (id),
  recorded_by           uuid not null references users (id),
  created_at            timestamptz not null default now(),
  foreign key (hint_problem_id, hint_position) references problem_hints (problem_id, position),
  unique (team_id, hint_problem_id, hint_position),
  check ((resource_code = 'extra_queries') = (queries_granted is not null)),
  check ((resource_code = 'hint') = (hint_position is not null and hint_problem_id is not null)),
  check ((resource_code = 'test_replay') = (submission_id is not null and revealed_test_case_id is not null))
);
create index resource_purchases_team_idx on resource_purchases (team_id);

create table finale_results (
  team_id       uuid primary key references finalists (team_id),
  submission_id uuid references submissions (id), -- NULL if the team never submitted
  passed_count  smallint not null,
  total_count   smallint not null check (total_count > 0),
  purse         bigint not null,
  submitted_at  timestamptz,
  final_rank    smallint not null
);

-- ---------------------------------------------------------------- lock out the browser

-- Browsers use the API only. The Supabase Data API is switched off as well; this is the second lock.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
