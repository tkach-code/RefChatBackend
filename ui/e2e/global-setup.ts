import { API_URL, GATEWAY_URL, MAILPIT_URL, UI_URL } from './lib/config';

// Fails fast, with what to start, when a part of the stack the tests need is not running.
async function reachable(name: string, url: string, hint: string): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    return response.status < 500 ? null : `${name} at ${url} answered HTTP ${response.status}. ${hint}`;
  } catch {
    return `${name} is not reachable at ${url}. ${hint}`;
  }
}

export default async function globalSetup(): Promise<void> {
  const problems = (
    await Promise.all([
      reachable('The web app', UI_URL, 'Start it with `make up` (or `make ui-dev`), or set E2E_UI_URL.'),
      reachable('The Kong gateway', `${GATEWAY_URL}/health`, 'Start it with `make up`, or set E2E_GATEWAY_URL.'),
      reachable('The API', `${API_URL}/health`, 'Start it with `make up` (or `make dev`), or set E2E_API_URL.'),
      reachable('Mailpit', `${MAILPIT_URL}/livez`, 'Start it with `make up`, or set E2E_MAILPIT_URL.')
    ])
  ).filter((problem): problem is string => problem !== null);
  if (problems.length) {
    throw new Error(`The end-to-end tests need the running stack:\n- ${problems.join('\n- ')}`);
  }
}
