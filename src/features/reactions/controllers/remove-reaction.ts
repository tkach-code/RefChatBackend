import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { IReactionJob } from '@reaction/interfaces/reaction.interface';
import { ReactionCache } from '@service/redis/reaction.cache';
import { reactionQueue } from '@service/queues/reaction.queue';
import { Helpers } from '@global/helpers/helpers';

const reactionCache: ReactionCache = new ReactionCache();

export class Remove {
  public async reaction(req: Request, res: Response): Promise<void> {
    // The :previousReaction and :postReactions URL segments are ignored: the server removes the user's current reaction.
    const { postId } = Helpers.params(req);
    const { version } = await reactionCache.removePostReactionFromCache(postId, `${req.currentUser!.username}`);
    const databaseReactionData: IReactionJob = {
      postId,
      username: req.currentUser!.username,
      version
    };
    reactionQueue.addReactionJob('removeReactionFromDB', databaseReactionData);
    res.status(HTTP_STATUS.OK).json({ message: 'Reaction removed from post' });
  }
}
