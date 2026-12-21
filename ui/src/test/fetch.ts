import { vi } from 'vitest';

export interface FakeReply {
  status?: number;
  body?: unknown;
}

/**
 * Replaces fetch with replies chosen by "METHOD /path" (the path after /api/v1); returns the mock to
 * inspect the calls. A request with no reply fails the test.
 */
export function fakeApi(replies: Record<string, FakeReply | FakeReply[]>) {
  const queues = new Map(Object.entries(replies).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]));
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/api\/v1/, '')}`;
    const queue = queues.get(key);
    const reply = queue && (queue.length > 1 ? queue.shift() : queue[0]);
    if (!reply) {
      throw new Error(`Unexpected request: ${key}`);
    }
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The JSON body of the call to "METHOD /path". */
export function sentBody(fetchMock: ReturnType<typeof fakeApi>, key: string): unknown {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => `${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace(/^\/api\/v1/, '')}` === key
  );
  return call?.[1]?.body ? JSON.parse(String(call[1].body)) : undefined;
}
