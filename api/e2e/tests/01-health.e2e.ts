import { ApiClient, expectStatus } from '../lib/client';
import { OPS_PASSWORD, OPS_USERNAME } from '../lib/config';

// api/endpoints/01-health.http: the root-level health and ops routes.
describe('health and ops', () => {
  const client = new ApiClient();
  // /env, /metrics and /queues need the ops Basic auth when OPS_PASSWORD is set (open in development without it).
  const opsHeaders: Record<string, string> = OPS_PASSWORD
    ? { Authorization: `Basic ${Buffer.from(`${OPS_USERNAME}:${OPS_PASSWORD}`).toString('base64')}` }
    : {};

  it('GET /health answers that the instance is healthy', async () => {
    const response = await client.get('/health', { root: true });
    expectStatus(response, 200);
    expect(response.text).toMatch(/Server instance is healthy with process id \d+/);
  });

  it('GET /env names the environment', async () => {
    const response = await client.get('/env', { root: true, headers: opsHeaders });
    expectStatus(response, 200);
    expect(response.text).toMatch(/^This is the \w+ environment/);
  });

  it('GET /metrics serves Prometheus metrics', async () => {
    const response = await client.get('/metrics', { root: true, headers: opsHeaders });
    expectStatus(response, 200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(response.text).toContain('# TYPE process_cpu_seconds_total counter');
  });

  it('GET /queues serves the Bull Board dashboard', async () => {
    const response = await client.get('/queues', { root: true, headers: opsHeaders });
    expectStatus(response, 200);
    expect(response.text).toContain('<title>Bull Dashboard</title>');
  });

  it('answers 404 with a JSON message for an unknown route', async () => {
    const response = await client.get('/no-such-route', { root: true });
    expectStatus(response, 404);
    expect(response.body.message).toBe('/no-such-route not found');
  });

  it('answers 401 to a protected route without a session', async () => {
    const response = await client.get('/user/profile');
    expectStatus(response, 401);
  });
});
