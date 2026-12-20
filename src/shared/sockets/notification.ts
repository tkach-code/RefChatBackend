import { Server } from 'socket.io';
import { Emitter } from '@socket.io/redis-emitter';
import { RedisClient } from '@service/redis/base.cache';

// Notifications are emitted by controllers and by queue jobs (the comment, reaction and follower
// services). In an API process this is the Socket.IO server. The worker process (src/worker.ts) has
// no server, so it uses a Redis emitter instead, which publishes through the Socket.IO Redis
// adapter to the API processes that hold the sockets.
let socketIONotificationObject: Server | Emitter;

export class SocketIONotificationHandler {
  public listen(io: Server): void {
    socketIONotificationObject = io;
  }
}

/** For processes without a Socket.IO server: emit notifications through Redis. */
export function useRedisEmitter(redisClient: RedisClient): void {
  socketIONotificationObject = new Emitter(redisClient);
}

export { socketIONotificationObject };
