import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import { config } from '@/config';

const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('api client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends requests to the gateway with the session cookie and JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { message: 'ok', value: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.post('/post', { post: 'Hello' })).resolves.toEqual({ message: 'ok', value: 1 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${config.gatewayUrl}/api/v1/post`);
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', body: '{"post":"Hello"}' });
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' });
  });

  it('throws ApiError with the status and the API’s message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(403, { message: 'Not your post', statusCode: 403, status: 'error' })));
    await expect(api.delete('/post/1')).rejects.toEqual(new ApiError(403, 'Not your post'));
  });

  it('names gateway errors that come without a JSON message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>413</html>', { status: 413, statusText: '' })));
    const error = await api.post('/post', {}).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 413, message: 'Request too large' });
  });

  it('reports status 0 when the gateway cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.get('/currentuser')).rejects.toMatchObject({ status: 0 });
  });
});
