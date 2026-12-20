import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { ICommentDocument, ICommentNameList } from '@comment/interfaces/comment.interface';
import { CommentCache } from '@service/redis/comment.cache';
import { commentService } from '@service/db/comment.service';
import mongoose from 'mongoose';
import { Helpers } from '@global/helpers/helpers';
import { assertCanSeePost, getViewer, IViewer, withoutHiddenUsernames } from '@global/helpers/visibility';

const commentCache: CommentCache = new CommentCache();

// Comments on a post the user may not see answer 404; comments by users in a block with the
// viewer are left out.
async function postViewer(req: Request, postId: string): Promise<IViewer> {
  const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
  await assertCanSeePost(viewer, postId);
  return viewer;
}

async function postComments(postId: string): Promise<ICommentDocument[]> {
  const cachedComments: ICommentDocument[] = await commentCache.getCommentsFromCache(postId);
  return cachedComments.length
    ? cachedComments
    : await commentService.getPostComments({ postId: new mongoose.Types.ObjectId(postId) }, { createdAt: -1 });
}

export class Get {
  public async comments(req: Request, res: Response): Promise<void> {
    const { postId } = Helpers.params(req);
    const viewer: IViewer = await postViewer(req, postId);
    const comments: ICommentDocument[] = withoutHiddenUsernames(viewer, await postComments(postId));
    res.status(HTTP_STATUS.OK).json({ message: 'Post comments', comments });
  }

  public async commentsNamesFromCache(req: Request, res: Response): Promise<void> {
    const { postId } = Helpers.params(req);
    const viewer: IViewer = await postViewer(req, postId);
    let commentsNames: ICommentNameList[];
    if (viewer.hiddenUsernames.size) {
      // Count and names without the hidden users' comments, from the comments themselves.
      const comments: ICommentDocument[] = withoutHiddenUsernames(viewer, await postComments(postId));
      commentsNames = comments.length ? [{ count: comments.length, names: [...new Set(comments.map((comment) => comment.username))] }] : [];
    } else {
      const cachedCommentsNames: ICommentNameList[] = await commentCache.getCommentsNamesFromCache(postId);
      commentsNames = cachedCommentsNames.length
        ? cachedCommentsNames
        : await commentService.getPostCommentNames({ postId: new mongoose.Types.ObjectId(postId) }, { createdAt: -1 });
    }
    res.status(HTTP_STATUS.OK).json({ message: 'Post comments names', comments: commentsNames.length ? commentsNames[0] : [] });
  }

  public async singleComment(req: Request, res: Response): Promise<void> {
    const { postId, commentId } = Helpers.params(req);
    const viewer: IViewer = await postViewer(req, postId);
    const cachedComments: ICommentDocument[] = await commentCache.getSingleCommentFromCache(postId, commentId);
    const found: ICommentDocument[] = cachedComments.length
      ? cachedComments
      : await commentService.getPostComments({ _id: new mongoose.Types.ObjectId(commentId) }, { createdAt: -1 });
    const comments: ICommentDocument[] = withoutHiddenUsernames(viewer, found);
    res.status(HTTP_STATUS.OK).json({ message: 'Single comment', comments: comments.length ? comments[0] : [] });
  }
}
