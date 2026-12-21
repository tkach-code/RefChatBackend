import { QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/session/queryClient';
import { SessionContext, type Session } from '@/session/sessionContext';
import { FakeSocket } from '@/test/socket';
import { testUser } from '@/test/render';
import { RealtimeProvider } from './RealtimeProvider';

const fake = vi.hoisted(() => ({ socket: null as unknown }));
vi.mock('socket.io-client', () => ({ io: () => fake.socket }));

class ConnectingSocket extends FakeSocket {
  removeAllListeners() {
    return this;
  }
  disconnect() {
    return this;
  }
}

const session = { status: 'signedIn', user: testUser } as Session;

function connect(afterMs: number) {
  const socket = new ConnectingSocket();
  fake.socket = socket;
  const queryClient = createQueryClient();
  queryClient.setQueryData(['conversations'], []);
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext.Provider value={session}>
        <RealtimeProvider>
          <span />
        </RealtimeProvider>
      </SessionContext.Provider>
    </QueryClientProvider>
  );
  vi.setSystemTime(Date.now() + afterMs);
  act(() => socket.receive('connect'));
  return { queryClient, socket };
}

describe('the live connection', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('joins with setup, and needs no reload after a quick first connection', () => {
    const { queryClient, socket } = connect(200);
    expect(socket.sent).toContainEqual({ event: 'setup', args: [{}] });
    expect(queryClient.getQueryState(['conversations'])?.isInvalidated).toBe(false);
  });

  it('reloads what was read before a slow first connection, whose events it may have missed', () => {
    const { queryClient } = connect(3000);
    expect(queryClient.getQueryState(['conversations'])?.isInvalidated).toBe(true);
  });

  it('reloads everything after a reconnection', () => {
    const { queryClient, socket } = connect(200);
    queryClient.setQueryData(['conversations'], []);
    act(() => socket.receive('connect'));
    expect(queryClient.getQueryState(['conversations'])?.isInvalidated).toBe(true);
  });
});
