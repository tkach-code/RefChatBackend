import type { Config } from '@jest/types';

// End-to-end suite: real HTTP requests against a running backend (the Docker one by default, see
// lib/config.ts). Run with `make e2e` (starts the stack first) or `make e2e-run` / `npm run e2e`.
const config: Config.InitialOptions = {
  rootDir: '.',
  testEnvironment: 'node',
  verbose: true,
  testMatch: ['<rootDir>/tests/*.e2e.ts'],
  // Files share the database (and, through Kong, a rate limit): one at a time, in file-name order.
  maxWorkers: 1,
  testSequencer: '<rootDir>/lib/sequencer.cjs',
  testTimeout: 60000,
  globalSetup: '<rootDir>/lib/global-setup.ts',
  reporters: ['default', '<rootDir>/lib/endpoint-reporter.cjs'],
  transform: {
    '^.+\\.ts$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2024' }, module: { type: 'commonjs' } }]
  }
};

export default config;
