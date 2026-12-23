import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['tests/*.test.ts'],maxWorkers:1,
  // Some tests play dozens of simulated balls: 2 to 3 s here, more on a busy or slow machine. The usual limit is 5 s.
  testTimeout:30_000}});
