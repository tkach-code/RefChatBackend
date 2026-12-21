import { Server, Socket } from 'socket.io';
import { PresenceCache } from '@service/redis/presence.cache';
import { FollowerCache } from '@service/redis/follower.cache';
import { hiddenUserIds } from '@global/helpers/visibility';
import { sendOnlineUsersTo, SocketIOUserHandler, stopPresence } from '@socket/user';

jest.mock('@service/redis/presence.cache');
jest.mock('@service/redis/follower.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

type Handler = (...args: unknown[]) => void;

const flush = (): Promise<void> => new Promise((resolve) => jest.requireActual('timers').setImmediate(resolve));

const fakeIo = () => {
  let onConnection: Handler = () => undefined;
  const io = {
    on: jest.fn((event: string, handler: Handler) => {
      if (event === 'connection') onConnection = handler;
    }),
    emit: jest.fn(),
    to: jest.fn().mockReturnThis(),
    except: jest.fn().mockReturnThis()
  };
  const connect = (socketId: string, userId: string) => {
    const handlers: Record<string, Handler> = {};
    const socket = {
      id: socketId,
      data: { user: { userId } },
      join: jest.fn(),
      on: jest.fn((event: string, handler: Handler) => {
        handlers[event] = handler;
      })
    };
    onConnection(socket as unknown as Socket);
    return handlers;
  };
  return { io: io as unknown as Server, emit: io.emit, connect };
};

describe('SocketIOUserHandler presence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(PresenceCache.prototype, 'heartbeat').mockResolvedValue(true);
    jest.spyOn(PresenceCache.prototype, 'sweepDeadInstances').mockResolvedValue(0);
    jest.spyOn(PresenceCache.prototype, 'addConnection').mockResolvedValue(true);
    jest.spyOn(PresenceCache.prototype, 'removeConnection').mockResolvedValue(true);
    jest.spyOn(PresenceCache.prototype, 'removeInstance').mockResolvedValue(0);
    jest.spyOn(PresenceCache.prototype, 'getOnlineUsers').mockResolvedValue(['u1']);
    jest.spyOn(FollowerCache.prototype, 'usersInBlocks').mockResolvedValue([]);
    jest.mocked(hiddenUserIds).mockImplementation(async () => new Set<string>());
  });

  afterEach(async () => {
    await stopPresence();
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('should count a socket on setup and broadcast the online list from Redis', async () => {
    const { io, emit, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    const socket = connect('s1', 'u1');

    socket.setup();
    await flush();

    expect(PresenceCache.prototype.addConnection).toHaveBeenCalledWith(expect.any(String), 's1', 'u1');
    expect(emit).toHaveBeenCalledWith('user online', ['u1']);
  });

  it('should count a socket once when setup is sent twice', async () => {
    const { io, emit, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    const socket = connect('s1', 'u1');

    socket.setup();
    socket.setup();
    await flush();

    expect(PresenceCache.prototype.addConnection).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('should uncount a socket on disconnect, and ignore sockets that never sent setup', async () => {
    const { io, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    const counted = connect('s1', 'u1');
    const uncounted = connect('s2', 'u2');

    counted.setup();
    counted.disconnect();
    uncounted.disconnect();
    await flush();

    expect(PresenceCache.prototype.removeConnection).toHaveBeenCalledTimes(1);
    expect(PresenceCache.prototype.removeConnection).toHaveBeenCalledWith(expect.any(String), 's1');
  });

  it('should count its sockets again when the heartbeat finds this process unregistered', async () => {
    const { io, emit, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    connect('s1', 'u1').setup();
    await flush();
    jest.mocked(PresenceCache.prototype.addConnection).mockClear();
    emit.mockClear();

    jest.advanceTimersByTime(10_000);
    await flush();

    expect(PresenceCache.prototype.addConnection).toHaveBeenCalledWith(expect.any(String), 's1', 'u1');
    expect(emit).toHaveBeenCalledWith('user online', ['u1']);
  });

  it('should broadcast after sweeping the sockets of a dead process', async () => {
    jest.spyOn(PresenceCache.prototype, 'heartbeat').mockResolvedValue(false);
    jest.spyOn(PresenceCache.prototype, 'sweepDeadInstances').mockResolvedValue(2);
    const { io, emit } = fakeIo();

    new SocketIOUserHandler(io).listen();
    await flush();

    expect(emit).toHaveBeenCalledWith('user online', ['u1']);
  });

  it('should log a failed update instead of rejecting', async () => {
    jest.spyOn(PresenceCache.prototype, 'addConnection').mockRejectedValue(new Error('redis down'));
    const { io, emit, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();

    connect('s1', 'u1').setup();
    await flush();

    expect(emit).not.toHaveBeenCalled();
  });

  it('should relay a block only to the blocker, so the blocked user is not told', async () => {
    const { io, emit, connect } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    const socket = connect('s1', 'u1');

    socket['block user']({ blockedBy: 'u1', blockedUser: 'u2' });
    socket['unblock user']({ blockedBy: 'u1', blockedUser: 'u2' });
    socket['block user']({ blockedBy: 'u2', blockedUser: 'u3' });
    expect(io.to).toHaveBeenCalledTimes(2);
    expect(io.to).toHaveBeenNthCalledWith(1, 'user:u1');
    expect(io.to).toHaveBeenNthCalledWith(2, 'user:u1');
    expect(emit).toHaveBeenCalledWith('blocked user id', { blockedBy: 'u1', blockedUser: 'u2' });
    expect(emit).toHaveBeenCalledWith('unblocked user id', { blockedBy: 'u1', blockedUser: 'u2' });
  });

  it('should send users in a block their own online list, and the rest the shared one', async () => {
    const { io, emit, connect } = fakeIo();
    jest.spyOn(PresenceCache.prototype, 'getOnlineUsers').mockResolvedValue(['u1', 'u2', 'u3']);
    jest.spyOn(FollowerCache.prototype, 'usersInBlocks').mockResolvedValue(['u1', 'u2']);
    jest.mocked(hiddenUserIds).mockImplementation(async (id: string) => new Set(id === 'u1' ? ['u2'] : id === 'u2' ? ['u1'] : []));
    new SocketIOUserHandler(io).listen();
    await flush();
    connect('s1', 'u1').setup();
    await flush();

    expect(FollowerCache.prototype.usersInBlocks).toHaveBeenLastCalledWith(['u1', 'u2', 'u3']);
    expect(io.except).toHaveBeenLastCalledWith(['user:u1', 'user:u2']);
    expect(emit).toHaveBeenCalledWith('user online', ['u1', 'u2', 'u3']);
    expect(io.to).toHaveBeenCalledWith('user:u1');
    expect(emit).toHaveBeenCalledWith('user online', ['u1', 'u3']);
    expect(io.to).toHaveBeenCalledWith('user:u2');
    expect(emit).toHaveBeenCalledWith('user online', ['u2', 'u3']);
  });

  it('should send fresh lists to the two users of a block, if online', async () => {
    const { io, emit } = fakeIo();
    new SocketIOUserHandler(io).listen();
    await flush();
    emit.mockClear();
    jest.mocked(io.to).mockClear();
    jest.spyOn(PresenceCache.prototype, 'getOnlineUsers').mockResolvedValue(['u1', 'u2']);
    jest.mocked(hiddenUserIds).mockImplementation(async (id: string) => new Set(id === 'u1' ? ['u2'] : []));

    await sendOnlineUsersTo(['u1', 'u9']);
    expect(io.to).toHaveBeenCalledTimes(1);
    expect(io.to).toHaveBeenCalledWith('user:u1');
    expect(emit).toHaveBeenCalledWith('user online', ['u1']);
  });

  it('should remove its own sockets on shutdown', async () => {
    const { io } = fakeIo();
    new SocketIOUserHandler(io).listen();

    await stopPresence();

    expect(PresenceCache.prototype.removeInstance).toHaveBeenCalledWith(expect.any(String), true);
  });
});
