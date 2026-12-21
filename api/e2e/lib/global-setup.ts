import fs from 'fs';
import { BASE_URL, REQUESTS_FILE, RESULTS_DIR } from './config';

// Runs once before the suite: starts a fresh request log and waits for the backend to answer.
export default async function globalSetup(): Promise<void> {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.rmSync(REQUESTS_FILE, { force: true });

  const deadline = Date.now() + Number(process.env.E2E_STARTUP_TIMEOUT_MS ?? 60000);
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/health`);
      if (response.ok) {
        console.log(`\ne2e: testing the backend at ${BASE_URL}`);
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = (error as Error).message;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`e2e: no healthy backend at ${BASE_URL}/health (${lastError}). Start it with \`make up\`, or set E2E_BASE_URL.`);
}
