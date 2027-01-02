export const COLUMNS = ['team_code', 'team_name', 'member_name', 'is_team_admin'] as const;

export interface ImportTeam {
  code: string;
  name: string;
  line: number; // where the team first appears
  members: { name: string; isTeamAdmin: boolean }[];
}

interface Row {
  line: number;
  cells: string[];
}

/** CSV as Excel writes it: quoted fields may hold commas, quotes ("") and line breaks. */
function parseCsv(text: string): { rows: Row[]; unclosed?: number } {
  const rows: Row[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ line: rowLine, cells: cells.map((value) => value.trim()) });
    cells = [];
    cell = '';
  };

  const source = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (char === '\n') line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[i + 1] === '"') cell += source[++i];
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ',') {
      cells.push(cell);
      cell = '';
    } else if (char === '\n') {
      endRow();
      rowLine = line;
    } else cell += char;
  }
  endRow();
  return { rows, unclosed: quoted ? rowLine : undefined };
}

const YES = ['yes', 'y', 'true', '1'];
const NO = ['no', 'n', 'false', '0', ''];

/** Checks the whole file. Any error means nothing in it should be imported. */
export function checkFile(text: string, maxTeamSize: number): { teams: ImportTeam[]; errors: string[] } {
  const fail = (message: string) => ({ teams: [], errors: [message] });
  const { rows, unclosed } = parseCsv(text);
  if (unclosed) return fail(`Line ${unclosed}: a quote is never closed`);
  const [header, ...data] = rows;
  if (!header) return fail('The file is empty');
  if (header.cells.join().toLowerCase() !== COLUMNS.join()) {
    return fail(`Line ${header.line}: the columns must be ${COLUMNS.join(', ')}`);
  }
  if (!data.length) return fail('The file has no members');
  if (data.length > 500) return fail('The file has more than 500 members');

  const errors: string[] = [];
  const byCode = new Map<string, ImportTeam>();
  const codeByName = new Map<string, string>();

  for (const { line, cells } of data) {
    const error = (message: string) => errors.push(`Line ${line}: ${message}`);
    if (cells.length !== COLUMNS.length) {
      error(`expected ${COLUMNS.length} columns, found ${cells.length}`);
      continue;
    }
    const [code, name, member, adminText] = cells as [string, string, string, string];
    const missing = [code, name, member].findIndex((value) => !value);
    if (missing >= 0) {
      error(`${COLUMNS[missing]} is missing`);
      continue;
    }
    // The code becomes part of the login code, so it has to be safe to type.
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(code)) {
      error('team_code may only use letters, digits, - and _');
      continue;
    }
    if (name.length > 80 || member.length > 80) {
      error('names may be at most 80 characters');
      continue;
    }
    const admin = adminText.toLowerCase();
    if (!YES.includes(admin) && !NO.includes(admin)) {
      error('is_team_admin must be yes or no');
      continue;
    }

    let team = byCode.get(code.toLowerCase());
    if (!team) {
      const other = codeByName.get(name.toLowerCase());
      if (other) {
        error(`the name "${name}" is already used by ${other}`);
        continue;
      }
      team = { code, name, line, members: [] };
      byCode.set(code.toLowerCase(), team);
      codeByName.set(name.toLowerCase(), code);
    } else if (team.code !== code) {
      error(`"${code}" is written "${team.code}" on line ${team.line}`);
      continue;
    } else if (team.name !== name) {
      error(`${code} is called "${team.name}" on line ${team.line}`);
      continue;
    }

    if (team.members.some((existing) => existing.name.toLowerCase() === member.toLowerCase())) {
      error(`"${member}" is already in ${code}`);
      continue;
    }
    const isTeamAdmin = YES.includes(admin);
    if (isTeamAdmin && team.members.some((existing) => existing.isTeamAdmin)) {
      error(`${code} already has a Team Admin`);
      continue;
    }
    team.members.push({ name: member, isTeamAdmin });
    if (team.members.length === maxTeamSize + 1) error(`${code} has more than ${maxTeamSize} members`);
  }

  return { teams: errors.length ? [] : [...byCode.values()], errors };
}
