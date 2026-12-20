import os from 'os';
import { randomUUID } from 'crypto';
import Logger from 'bunyan';
import { Server, Socket } from 'socket.io';
import { config } from '@root/config';
import { ISocketData } from '@user/interfaces/user.interface';
import { socketUser, userRoom } from '@socket/auth';
import { PresenceCache } from '@service/redis/presence.cache';

export let socketIOUserObject: Server;

const log: Logger = config.createLogger('presence');

// Presence lives in Redis so every process sees the same online list (see presence.cache.ts).
// Each process beats every HEARTBEAT_INTERVAL_MS; a process whose heartbeat is older than
// INSTANCE_TTL_SECONDS is presumed dead and the others remove its sockets.
const HEARTBEAT_INTERVAL_MS = 10_000;
const INSTANCE_TTL_SECONDS = 30;

const instanceId = `${os.hostname()}:${process.pid}:${randomUUID()}`;
const presenceCache: PresenceCache = new PresenceCache();
// Sockets of this process that sent `setup` (socketId -> userId), to count them again if this
// process was swept or Redis lost its data.
const localSockets: Map<string, string> = new Map();
let heartbeatTimer: NodeJS.Timeout | undefined;

export class SocketIOUserHandler {
  private io: Server;
  private beating = false;

  constructor(io: Server) {
    this.io = io;
    socketIOUserObject = io;
  }

  public listen(): void {
    this.startHeartbeat();

    this.io.on('connection', (socket: Socket) => {
      const { userId } = socketUser(socket);
      socket.join(userRoom(userId));

      // The payload ({ userId }) is ignored: the user comes from the handshake token.
      socket.on('setup', () => this.addSocket(socket.id, userId));

      // Relayed only to the two users, and only when the sender is the one blocking.
      socket.on('block user', (data: ISocketData) => {
        if (`${data?.blockedBy}` === userId) {
          this.io.to([userRoom(userId), userRoom(`${data.blockedUser}`)]).emit('blocked user id', data);
        }
      });

      socket.on('unblock user', (data: ISocketData) => {
        if (`${data?.blockedBy}` === userId) {
          this.io.to([userRoom(userId), userRoom(`${data.blockedUser}`)]).emit('unblocked user id', data);
        }
      });

      socket.on('disconnect', () => this.removeSocket(socket.id));
    });
  }

  // Each change is sent to Redis synchronously, so a socket's add and remove reach Redis in order.
  private addSocket(socketId: string, userId: string): void {
    if (localSockets.has(socketId)) {
      this.update(Promise.resolve());
      return;
    }
    localSockets.set(socketId, userId);
    this.update(presenceCache.addConnection(instanceId, socketId, userId));
  }

  private removeSocket(socketId: string): void {
    if (localSockets.delete(socketId)) {
      this.update(presenceCache.removeConnection(instanceId, socketId));
    }
  }

  // Broadcasts the online list once a change is stored. Errors are only logged: an unhandled
  // rejection would shut the process down.
  private update(change: Promise<unknown>): void {
    change.then(() => broadcastOnlineUsers(this.io)).catch((error: unknown) => log.error(error, 'Presence update failed'));
  }

  private startHeartbeat(): void {
    const beat = async (): Promise<void> => {
      if (this.beating) {
        return;
      }
      this.beating = true;
      try {
        let changed = false;
        if (await presenceCache.heartbeat(instanceId, INSTANCE_TTL_SECONDS)) {
          const sockets = [...localSockets];
          await Promise.all(sockets.map(([socketId, userId]) => presenceCache.addConnection(instanceId, socketId, userId)));
          changed = sockets.length > 0;
        }
        if ((await presenceCache.sweepDeadInstances(instanceId)) > 0) {
          changed = true;
        }
        if (changed) {
          await broadcastOnlineUsers(this.io);
        }
      } catch (error) {
        log.error(error, 'Presence heartbeat failed');
      } finally {
        this.beating = false;
      }
    };
    void beat();
    heartbeatTimer = setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);
    heartbeatTimer.unref();
  }
}

async function broadcastOnlineUsers(io: Server): Promise<void> {
  io.emit('user online', await presenceCache.getOnlineUsers());
}

/** On shutdown: stops the heartbeat and takes this process's sockets out of the online list. */
export async function stopPresence(): Promise<void> {
  if (!heartbeatTimer) {
    return;
  }
  clearInterval(heartbeatTimer);
  heartbeatTimer = undefined;
  localSockets.clear();
  await presenceCache.removeInstance(instanceId, true);
  await broadcastOnlineUsers(socketIOUserObject);
}
