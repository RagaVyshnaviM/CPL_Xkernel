import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{api,shared,web}/**/*.test.{ts,tsx}'],
    fileParallelism: false, // the database tests share one local database
  },
});
