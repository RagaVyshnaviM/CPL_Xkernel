import { z } from 'zod';

export const Health = z.object({ ok: z.literal(true) });
export type Health = z.infer<typeof Health>;

/** The body of every API error (SPEC section 9). */
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export type ApiError = z.infer<typeof ApiError>;
