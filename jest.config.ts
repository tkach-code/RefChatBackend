import type { Config } from '@jest/types';

const config: Config.InitialOptions = {
  testEnvironment: 'node',
  verbose: true,
  coverageDirectory: 'coverage',
  collectCoverage: true,
  testPathIgnorePatterns: ['/node_modules/'],
  // Docker Compose service data: keep Jest from crawling database files
  modulePathIgnorePatterns: ['<rootDir>/.data/'],
  // SWC only strips types: `npm run typecheck` checks them.
  // Legacy decorators match tsconfig's experimentalDecorators (@joiValidation).
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true },
          target: 'es2024'
        },
        module: { type: 'commonjs' }
      }
    ]
  },
  testMatch: ['<rootDir>/src/**/test/*.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/test/*.ts?(x)', '!**/node_modules/**'],
  coverageThreshold: {
    global: {
      branches: 1,
      functions: 1,
      lines: 1,
      statements: 1
    }
  },
  coverageReporters: ['text-summary', 'lcov'],
  moduleNameMapper: {
    '@auth/(.*)': ['<rootDir>/src/features/auth/$1'],
    '@user/(.*)': ['<rootDir>/src/features/user/$1'],
    '@post/(.*)': ['<rootDir>/src/features/post/$1'],
    '@reaction/(.*)': ['<rootDir>/src/features/reactions/$1'],
    '@comment/(.*)': ['<rootDir>/src/features/comments/$1'],
    '@follower/(.*)': ['<rootDir>/src/features/followers/$1'],
    '@notification/(.*)': ['<rootDir>/src/features/notifications/$1'],
    '@image/(.*)': ['<rootDir>/src/features/images/$1'],
    '@chat/(.*)': ['<rootDir>/src/features/chat/$1'],
    '@global/(.*)': ['<rootDir>/src/shared/globals/$1'],
    '@service/(.*)': ['<rootDir>/src/shared/services/$1'],
    '@socket/(.*)': ['<rootDir>/src/shared/sockets/$1'],
    '@worker/(.*)': ['<rootDir>/src/shared/workers/$1'],
    '@root/(.*)': ['<rootDir>/src/$1'],
  }
};

export default config;
