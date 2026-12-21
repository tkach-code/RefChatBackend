import { Request, Response } from 'express';
import { PostCache } from '@service/redis/post.cache';
import HTTP_STATUS from 'http-status-codes';
import { postQueue } from '@service/queues/post.queue';
import { socketIOPostObject } from '@socket/post';
import { Helpers } from '@global/helpers/helpers';
import { assertPostOwner } from '@post/controllers/post-owner';

const postCache: PostCache = new PostCache();

export class Delete {
  public async post(req: Request, res: Response): Promise<void> {
    await assertPostOwner(Helpers.params(req).postId, `${req.currentUser!.userId}`);
    socketIOPostObject.emit('delete post', Helpers.params(req).postId);
    await postCache.deletePostFromCache(Helpers.params(req).postId, `${req.currentUser!.userId}`);
    postQueue.addPostJob('deletePostFromDB', { keyOne: Helpers.params(req).postId, keyTwo: req.currentUser!.userId });
    res.status(HTTP_STATUS.OK).json({ message: 'Post deleted successfully' });
  }
}
