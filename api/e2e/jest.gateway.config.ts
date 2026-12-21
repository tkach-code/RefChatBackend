import type { Config } from '@jest/types';

// Gateway suite: one quick happy flow through the Kong gateway (default http://localhost:8000), about
// 20 requests. Kept apart from the main suite, which talks to the API directly: Kong allows only 10
// auth requests a minute (60 an hour) per IP, and this flow sends 4. Run with `make e2e-gateway`.
const config: Config.InitialOptions = {
  rootDir: '.',
  testEnvironment: 'node',
  verbose: true,
  testMatch: ['<rootDir>/gateway/*.gw.ts'],
  maxWorkers: 1,
  testTimeout: 30000,
  globalSetup: '<rootDir>/lib/gateway-setup.ts',
  // Named, or Jest prints only the summary for a single test file outside a terminal.
  reporters: ['default'],
  transform: {
    '^.+\\.ts$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2024' }, module: { type: 'commonjs' } }]
  }
};

export default config;
