const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Supabase limits logins per IP address, and the whole venue may share one.
 * 25 retries of about 15 seconds outlast its 5-minute window. The random part spreads people out.
 */
export async function signInWithRetry<T extends { error: { status?: number } | null }>(
  attempt: () => Promise<T>,
  onWait: (seconds: number) => void,
  sleep: (ms: number) => Promise<void> = wait,
): Promise<T> {
  for (let tries = 0; ; tries++) {
    const result = await attempt();
    if (result.error?.status !== 429 || tries >= 25) return result;
    const seconds = Math.min(2 ** (tries + 1), 15) + Math.random() * 3;
    onWait(Math.ceil(seconds));
    await sleep(seconds * 1000);
  }
}
