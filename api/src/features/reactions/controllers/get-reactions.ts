import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { IReactionDocument } from '@reaction/interfaces/reaction.interface';
import { ReactionCache } from '@service/redis/reaction.cache';
import { reactionService } from '@service/db/reaction.service';
import mongoose from 'mongoose';
import { Helpers } from '@global/helpers/helpers';
import { assertCanSeePost, canSeePost, getPostsAccess, getViewer, IViewer, withoutHiddenUsernames } from '@global/helpers/visibility';

const reactionCache: ReactionCache = new ReactionCache();

// As for comments: reactions on a post the user may not see answer 404, and reactions by users in a
// block with the viewer are left out (also from the count).
export class Get {
  public async reactions(req: Request, res: Response): Promise<void> {
    const { postId } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    await assertCanSeePost(viewer, postId);
    const cachedReactions: [IReactionDocument[], number] = await reactionCache.getReactionsFromCache(postId);
    const found: [IReactionDocument[], number] = cachedReactions[0].length
      ? cachedReactions
      : await reactionService.getPostReactions({ postId: new mongoose.Types.ObjectId(postId) }, { createdAt: -1 });
    const reactions: IReactionDocument[] = withoutHiddenUsernames(viewer, found[0]);
    const count: number = reactions.length === found[0].length ? found[1] : reactions.length;
    res.status(HTTP_STATUS.OK).json({ message: 'Post reactions', reactions, count });
  }

  public async singleReactionByUsername(req: Request, res: Response): Promise<void> {
    const { postId, username } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    await assertCanSeePost(viewer, postId);
    const cachedReaction: [IReactionDocument, number] | [] = await reactionCache.getSingleReactionByUsernameFromCache(postId, username);
    const found: [IReactionDocument, number] | [] = cachedReaction.length
      ? cachedReaction
      : await reactionService.getSinglePostReactionByUsername(postId, username);
    const reactions = found.length && withoutHiddenUsernames(viewer, [found[0]]).length ? found : [];
    res.status(HTTP_STATUS.OK).json({
      message: 'Single post reaction by username',
      reactions: reactions.length ? reactions[0] : {},
      count: reactions.length ? reactions[1] : 0
    });
  }

  // A user's reactions: none for a user in a block with the viewer, and only on posts the viewer may see.
  public async reactionsByUsername(req: Request, res: Response): Promise<void> {
    const { username } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    const all: IReactionDocument[] = withoutHiddenUsernames(viewer, await reactionService.getReactionsByUsername(username));
    const posts = await getPostsAccess(all.map((reaction) => `${reaction.postId}`));
    const reactions: IReactionDocument[] = all.filter((reaction) => {
      const post = posts.get(`${reaction.postId}`);
      return !!post && canSeePost(viewer, post);
    });
    res.status(HTTP_STATUS.OK).json({ message: 'All user reactions by username', reactions });
  }
}
