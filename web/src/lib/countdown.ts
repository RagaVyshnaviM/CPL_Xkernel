/** Time left now, given what the server said `elapsedMs` ago. The laptop's clock is never used. */
export function timeLeft(round: { status: string; timeLeftMs: number }, elapsedMs: number): number {
  return round.status === 'running' ? Math.max(0, round.timeLeftMs - elapsedMs) : round.timeLeftMs;
}

export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(total % 60)}`;
}
