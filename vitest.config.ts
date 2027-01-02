import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['{api,shared,web}/**/*.test.{ts,tsx}'] },
});
