import { createClient } from '@supabase/supabase-js';

// Local defaults work only under `npm run dev`; a build for hosting must set both values.
const url = import.meta.env.VITE_SUPABASE_URL ?? (import.meta.env.DEV ? 'http://127.0.0.1:54321' : undefined);
const key =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  (import.meta.env.DEV ? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' : undefined);

// Used for logins only. Everything else goes through the API.
export const supabase = createClient(url!, key!);
