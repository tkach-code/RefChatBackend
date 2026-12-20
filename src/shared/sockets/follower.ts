import Logger from 'bunyan';
import mongoose from 'mongoose';
import { Server, Socket } from 'socket.io';
import { config } from '@root/config';
import { IFollowers } from '@follower/interfaces/follower.interface';
import { socketUser } from '@socket/auth';
import { emitToAudience, hiddenUserIds } from '@global/helpers/visibility';

export let socketIOFollowerObject: Server;

const log: Logger = config.createLogger('followerSocket');

export class SocketIOFollowerHandler {
  private io: Server;

  constructor(io: Server) {
    this.io = io;
    socketIOFollowerObject = io;
  }

  public listen(): void {
    this.io.on('connection', (socket: Socket) => {
      socket.on('unfollow user', (data: IFollowers) => void this.relay(socket, data));
    });
  }

  // Relays a client's unfollow as `remove follower` to the users hidden from neither the sender nor the
  // unfollowed user (doc/12-privacy-and-blocking.md). Only the user id is passed on.
  private async relay(socket: Socket, data: IFollowers): Promise<void> {
    try {
      const unfollowed = `${data?.userId}`;
      if (!mongoose.isValidObjectId(unfollowed)) {
        return;
      }
      const sender: string = socketUser(socket).userId;
      const [senderHidden, unfollowedHidden] = await Promise.all([hiddenUserIds(sender), hiddenUserIds(unfollowed)]);
      if (senderHidden.has(unfollowed)) {
        return;
      }
      emitToAudience(this.io, { allExcept: [...new Set([...senderHidden, ...unfollowedHidden])] }, 'remove follower', {
        userId: unfollowed
      });
    } catch (error) {
      log.error(error, 'Relaying an unfollow failed');
    }
  }
}
