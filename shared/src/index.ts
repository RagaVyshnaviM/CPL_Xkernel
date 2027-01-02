import { z } from 'zod';

export const Health = z.object({ ok: z.literal(true) });
export type Health = z.infer<typeof Health>;

/** The body of every API error (SPEC section 9). */
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export type ApiError = z.infer<typeof ApiError>;

/** Supabase Auth needs an email address; participants only ever see their login code. */
export const loginEmail = (loginCode: string) => `${loginCode.trim().toLowerCase()}@cpl.invalid`;

export const Role = z.enum(['participant', 'organiser', 'super_admin']);
export type Role = z.infer<typeof Role>;

export const Me = z.object({
  userId: z.uuid(),
  role: Role,
  loginCode: z.string(),
  name: z.string(),
  memberId: z.uuid().nullable(),
  isTeamAdmin: z.boolean(),
  team: z.object({ id: z.uuid(), code: z.string(), name: z.string() }).nullable(),
});
export type Me = z.infer<typeof Me>;

/** What a live message says has changed. The browser then fetches it through the API. */
export type Topic = 'round' | 'leaderboard' | 'purse' | 'team' | 'submission' | 'workspace' | 'oracle';
export const SOCKET_PATH = '/api/socket.io';

export const RoundCode = z.enum(['round1', 'auction', 'betting', 'round2', 'finale']);
export type RoundCode = z.infer<typeof RoundCode>;
export const roundNames: Record<RoundCode, string> = {
  round1: 'Round 1',
  auction: 'Auction',
  betting: 'Betting',
  round2: 'Round 2',
  finale: 'Finale',
};

export const RoundStatus = z.enum(['pending', 'running', 'paused', 'closed']);
export type RoundStatus = z.infer<typeof RoundStatus>;

/** `GET /state`. `timeLeftMs` is the caller's own time, extra time included. */
export const State = z.object({
  serverTime: z.string(),
  round: z.object({ code: RoundCode, status: RoundStatus, timeLeftMs: z.number() }).nullable(),
});
export type State = z.infer<typeof State>;

/** The member's total extra time for the round; sending it again changes nothing. */
export const ExtraTime = z.object({ memberId: z.uuid(), seconds: z.int().min(1).max(7200) });
export const CloseRound = z.object({ confirmJudgeErrors: z.boolean().default(false) });

export const ImportFile = z.object({ csv: z.string() });

/** One printed login. The password exists only here; it is not stored. */
export const Slip = z.object({
  teamCode: z.string(),
  teamName: z.string(),
  memberName: z.string(),
  isTeamAdmin: z.boolean(),
  loginCode: z.string(),
  password: z.string(),
});
export type Slip = z.infer<typeof Slip>;
export const ImportResult = z.object({ slips: z.array(Slip) });

export const languageNames: Record<number, string> = { 50: 'C', 54: 'C++', 62: 'Java', 71: 'Python 3' };

export const SettingValue = z.union([z.number(), z.array(z.number()), z.null()]);
export type SettingValue = z.infer<typeof SettingValue>;

export const Setting = z.object({
  key: z.string(),
  group: z.string(),
  label: z.string(),
  kind: z.enum(['money', 'int', 'decimal', 'minutes', 'languages']),
  value: SettingValue,
  /** What an empty value means. Without it, a value is required. */
  empty: z.enum(['undecided', 'no limit']).nullable(),
  undecided: z.boolean(),
  locked: z.boolean(),
});
export type Setting = z.infer<typeof Setting>;
export const Settings = z.array(Setting);
export const SettingsChange = z.object({ changes: z.record(z.string(), SettingValue) });

export const RoundsOverview = z.object({
  rounds: z.array(z.object({ code: RoundCode, status: RoundStatus })),
  extraTime: z.array(z.object({ round: RoundCode, member: z.string(), seconds: z.number() })),
  members: z.array(z.object({ id: z.uuid(), label: z.string() })),
  queue: z.object({ waiting: z.number(), failed: z.number() }),
});
export type RoundsOverview = z.infer<typeof RoundsOverview>;
export const Checks = z.array(z.object({ label: z.string(), level: z.enum(['ok', 'warning', 'blocked']) }));

export const AuditLog = z.array(
  z.object({
    id: z.number(),
    createdAt: z.string(),
    actor: z.string().nullable(), // null when the system acted
    action: z.string(),
    entity: z.string(),
    target: z.string().nullable(),
    before: z.unknown(),
    after: z.unknown(),
    reason: z.string().nullable(),
  }),
);
export type AuditLog = z.infer<typeof AuditLog>;

export const Organisers = z.array(
  z.object({ id: z.uuid(), loginCode: z.string(), name: z.string(), role: Role, disabled: z.boolean() }),
);
export type Organisers = z.infer<typeof Organisers>;
export const NewOrganiser = z.object({
  loginCode: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/, 'use 3 to 30 letters, digits, - or _'),
  name: z.string().trim().min(1).max(80),
});
export const NewPassword = z.object({ password: z.string() });
export const OrganiserChange = z.object({ disabled: z.boolean() });
