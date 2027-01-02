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
