import type { Slip } from '@cpl/shared';

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => entities[char]!);

/** A page of cut-out login slips, to save and print. */
export function slipsPage(slips: Slip[]): string {
  const cards = slips.map(
    (slip) => `<section>
<h2>${escape(slip.teamCode)} · ${escape(slip.teamName)}</h2>
<p>${escape(slip.memberName)}${slip.isTeamAdmin ? ' · <strong>Team Admin</strong>' : ''}</p>
<p>Login code: <code>${escape(slip.loginCode)}</code></p>
<p>Password: <code>${escape(slip.password)}</code></p>
</section>`,
  );
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>CPL login slips</title><style>
body { font-family: sans-serif; margin: 10mm; display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
section { border: 1px dashed #000; padding: 3mm 5mm; break-inside: avoid; }
h2 { font-size: 13pt; margin: 0; } p { margin: 1.5mm 0; } code { font-size: 15pt; }
</style></head><body>
${cards.join('\n')}
</body></html>`;
}
