import { expect, test } from 'vitest';
import { slipsPage } from './slips.ts';

const slip = {
  teamCode: 'T01',
  teamName: '<script>alert(1)</script>',
  memberName: 'A & B',
  isTeamAdmin: true,
  loginCode: 't01-1',
  password: 'abcd2345',
};

test('each slip shows the login, and names cannot inject markup', () => {
  const html = slipsPage([slip]);
  expect(html).toContain('t01-1');
  expect(html).toContain('abcd2345');
  expect(html).toContain('Team Admin');
  expect(html).toContain('A &amp; B');
  expect(html).not.toContain('<script>');
});
