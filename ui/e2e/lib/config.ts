// Settings for the end-to-end suite. Every value can be overridden by an environment variable.

const url = (value: string | undefined, fallback: string): string => (value || fallback).replace(/\/+$/, '');

/** The web app under test: the ui container (make up) or the dev server (make ui-dev). */
export const UI_URL: string = url(process.env.E2E_UI_URL, 'http://localhost:3010');

/** The Kong gateway the web app talks to. The tests only check that it answers. */
export const GATEWAY_URL: string = url(process.env.E2E_GATEWAY_URL, 'http://localhost:8000');

/**
 * The API itself, without the gateway: only the test setup calls it, to create users, because Kong lets
 * through 10 sign-ups and sign-ins a minute per IP. Its session cookie belongs to `localhost`, whatever the
 * port, so the browser sends it to the gateway too.
 */
export const API_URL: string = url(process.env.E2E_API_URL, 'http://localhost:5000');
export const API_PREFIX = '/api/v1';

/** Mailpit's API, where the tests read the password-reset emails. */
export const MAILPIT_URL: string = url(process.env.E2E_MAILPIT_URL, 'http://localhost:8025');
export const MAILPIT_AUTH: string = process.env.E2E_MAILPIT_AUTH ?? 'admin:YH2xFchzgufv';

/** How long to wait for queue jobs (MongoDB writes, emails) to show their effect. */
export const EVENTUALLY_TIMEOUT_MS: number = Number(process.env.E2E_EVENTUALLY_TIMEOUT_MS ?? 20_000);
