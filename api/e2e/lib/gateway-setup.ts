import { GATEWAY_URL } from './config';

// Runs once before the gateway suite: the gateway must answer, and pass /health on to the API.
export default async function gatewaySetup(): Promise<void> {
  let reason: string;
  try {
    const response = await fetch(`${GATEWAY_URL}/health`);
    if (response.ok && response.headers.has('x-ratelimit-limit-minute')) {
      console.log(`\ne2e: testing through the gateway at ${GATEWAY_URL}`);
      return;
    }
    reason = response.ok ? 'it answered without Kong rate-limit headers: is it the gateway?' : `HTTP ${response.status}`;
  } catch (error) {
    reason = (error as Error).message;
  }
  throw new Error(
    `e2e: no gateway with a healthy API at ${GATEWAY_URL}/health (${reason}). Start it with \`make up\`, or set E2E_GATEWAY_URL.`
  );
}
