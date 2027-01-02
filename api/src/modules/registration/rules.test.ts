import { expect, test } from 'vitest';
import { checkFile } from './rules.ts';

const header = 'team_code,team_name,member_name,is_team_admin';
const file = (...rows: string[]) => [header, ...rows].join('\n');
const errors = (csv: string) => checkFile(csv, 4).errors;

test('reads teams, including Excel quirks: a BOM, CRLF, quotes, commas and blank lines', () => {
  const csv = `﻿${header}\r\nT01,"Bits, Bytes",Asha,TRUE\r\n\r\nT01,"Bits, Bytes","Ravi ""RK"" Kumar",\r\nT02,Loop,தமிழ் செல்வன்,yes\r\n`;
  expect(checkFile(csv, 4)).toEqual({
    errors: [],
    teams: [
      {
        code: 'T01',
        name: 'Bits, Bytes',
        line: 2,
        members: [
          { name: 'Asha', isTeamAdmin: true },
          { name: 'Ravi "RK" Kumar', isTeamAdmin: false },
        ],
      },
      { code: 'T02', name: 'Loop', line: 5, members: [{ name: 'தமிழ் செல்வன்', isTeamAdmin: true }] },
    ],
  });
});

test.each([
  ['a missing name', file('T01,Loop,,yes'), 'Line 2: member_name is missing'],
  ['a missing team code', file(',Loop,Asha,yes'), 'Line 2: team_code is missing'],
  ['a missing team name', file('T01,,Asha,yes'), 'Line 2: team_name is missing'],
  ['a code with spaces', file('T 01,Loop,Asha,yes'), 'Line 2: team_code may only use letters, digits, - and _'],
  ['a bad yes/no', file('T01,Loop,Asha,maybe'), 'Line 2: is_team_admin must be yes or no'],
  ['a missing column', file('T01,Loop,Asha'), 'Line 2: expected 4 columns, found 3'],
  ['two Team Admins', file('T01,Loop,Asha,yes', 'T01,Loop,Ravi,yes'), 'Line 3: T01 already has a Team Admin'],
  ['one code, two names', file('T01,Loop,Asha,', 'T01,Stack,Ravi,'), 'Line 3: T01 is called "Loop" on line 2'],
  ['one name, two codes', file('T01,Loop,Asha,', 'T02,loop,Ravi,'), 'Line 3: the name "loop" is already used by T01'],
  ['codes differing only in case', file('T01,Loop,Asha,', 't01,Loop,Ravi,'), 'Line 3: "t01" is written "T01" on line 2'],
  ['a repeated member', file('T01,Loop,Asha,', 'T01,Loop,asha,'), 'Line 3: "asha" is already in T01'],
  [
    'too many members',
    file(...[1, 2, 3, 4, 5].map((n) => `T01,Loop,Person ${n},`)),
    'Line 6: T01 has more than 4 members',
  ],
])('rejects %s and names the line', (_, csv, message) => {
  expect(errors(csv)).toEqual([message]);
});

test('reports every bad line at once', () => {
  expect(errors(file('T01,Loop,,yes', 'T02,,Asha,'))).toHaveLength(2);
});

test.each([
  ['', 'The file is empty'],
  [header, 'The file has no members'],
  ['code,name\nT01,Loop', `Line 1: the columns must be ${header.replaceAll(',', ', ')}`],
  [file('T01,"Loop,Asha,yes'), 'Line 2: a quote is never closed'],
])('rejects the file %j', (csv, message) => {
  expect(errors(csv)).toEqual([message]);
});
