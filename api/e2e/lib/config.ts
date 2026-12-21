import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

// Settings for the end-to-end suite. Every value can be overridden by an environment variable.

/** The api/ folder (this file is api/e2e/lib/config.ts). */
export const API_DIR: string = path.resolve(__dirname, '..', '..');
export const E2E_DIR: string = path.join(API_DIR, 'e2e');
export const RESULTS_DIR: string = process.env.E2E_RESULTS_DIR ?? path.join(E2E_DIR, '.results');
/** One JSON line per request the suite sends (lib/client.ts), read by the endpoint report. */
export const REQUESTS_FILE: string = path.join(RESULTS_DIR, 'requests.jsonl');

/** api/.env, for the ops Basic auth that /env, /metrics and /queues may need. */
const apiEnv: Record<string, string> = fs.existsSync(path.join(API_DIR, '.env'))
  ? dotenv.parse(fs.readFileSync(path.join(API_DIR, '.env')))
  : {};

/**
 * The backend under test. Defaults to the api container's published port (make up). Kong (:8000) works
 * too, but its rate limit of 10 auth requests a minute is far below what the suite sends.
 */
export const BASE_URL: string = (process.env.E2E_BASE_URL ?? 'http://localhost:5000').replace(/\/+$/, '');
export const API_PREFIX = '/api/v1';

/** Mailpit's API, where the suite reads the password-reset emails. */
export const MAILPIT_URL: string = (process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025').replace(/\/+$/, '');
export const MAILPIT_AUTH: string = process.env.E2E_MAILPIT_AUTH ?? 'admin:YH2xFchzgufv';

/** The limit Kong puts on the API's routes: GATEWAY_API_RATE_LIMIT, as docker compose reads it from api/.env. */
export const GATEWAY_API_RATE_LIMIT: number = Number(process.env.GATEWAY_API_RATE_LIMIT ?? apiEnv.GATEWAY_API_RATE_LIMIT ?? 300);

export const OPS_USERNAME: string = process.env.OPS_USERNAME ?? apiEnv.OPS_USERNAME ?? 'admin';
export const OPS_PASSWORD: string = process.env.OPS_PASSWORD ?? apiEnv.OPS_PASSWORD ?? '';

/** How long to wait for queue jobs (MongoDB writes, emails) to show their effect. */
export const EVENTUALLY_TIMEOUT_MS: number = Number(process.env.E2E_EVENTUALLY_TIMEOUT_MS ?? 20000);

/** The Kong gateway, for the gateway suite (jest.gateway.config.ts). */
export const GATEWAY_URL: string = (process.env.E2E_GATEWAY_URL ?? 'http://localhost:8000').replace(/\/+$/, '');
