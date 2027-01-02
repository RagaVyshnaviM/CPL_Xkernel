import { randomInt } from 'node:crypto';

// No 0/o, 1/l/i: these are typed from paper.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

export const newPassword = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
