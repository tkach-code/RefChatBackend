import { ICommentDocument } from '@comment/interfaces/comment.interface';
import { IReactionDocument } from '@reaction/interfaces/reaction.interface';
import { Server, Socket } from 'socket.io';
import Logger from 'bunyan';
import { config } from '@root/config';
import { socketUser } from '@socket/auth';
import {
  Audience,
  canSeePost,
  emitToAudience,
  getPostAccess,
  getViewer,
  IPostAccess,
  IViewer,
  postAudience
} from '@global/helpers/visibility';

const log: Logger = config.createLogger('postSocket');

export let socketIOPostObject: Server;

export class SocketIOPostHandler {
  private io: Server;

  constructor(io: Server) {
    this.io = io;
    socketIOPostObject = io;
  }

  public listen(): void {
    this.io.on('connection', (socket: Socket) => {
      socket.on('reaction', (reaction: IReactionDocument) => {
        void this.relay(socket, 'update like', reaction);
      });

      socket.on('comment', (data: ICommentDocument) => {
        void this.relay(socket, 'update comment', data);
      });
    });
  }

  // Clients announce their own reactions and comments; the server passes them on only to users who
  // may see the post and are not in a block with the sender. Dropped if the sender may not see it.
  private async relay(socket: Socket, event: string, data: { postId?: unknown }): Promise<void> {
    try {
      const post: IPostAccess | null = await getPostAccess(`${data?.postId}`);
      if (!post) {
        return;
      }
      const sender: IViewer = await getViewer(`${socketUser(socket).userId}`);
      if (!canSeePost(sender, post)) {
        return;
      }
      const audience: Audience = await postAudience(post);
      const withoutSenderBlocks: Audience =
        'only' in audience
          ? { only: audience.only.filter((id) => !sender.hidden.has(id)) }
          : { allExcept: [...new Set([...audience.allExcept, ...sender.hidden])] };
      emitToAudience(this.io, withoutSenderBlocks, event, data);
    } catch (error) {
      log.error(error);
    }
  }
}
