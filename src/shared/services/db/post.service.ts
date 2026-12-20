import { IPostDocument, IGetPostsQuery } from '@post/interfaces/post.interface';
import { PostModel } from '@post/models/post.schema';
import { IUserDocument } from '@user/interfaces/user.interface';
import { UserModel } from '@user/models/user.schema';
import mongoose, { isValidObjectId, UpdateQuery } from 'mongoose';
import { CommentsModel } from '@comment/models/comment.schema';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { mediaService } from '@service/db/media.service';
import type { IViewer } from '@global/helpers/visibility';

export type FeedKind = 'all' | 'images' | 'videos';

const objectIds = (ids: Iterable<string>): mongoose.Types.ObjectId[] =>
  [...ids].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));

// canSeePost (visibility.ts) as a Mongo filter, plus the kind of feed.
function feedQuery(viewer: IViewer, kind: FeedKind): object {
  const visible = {
    userId: { $nin: objectIds(viewer.hidden) },
    $or: [
      { userId: new mongoose.Types.ObjectId(viewer.userId) },
      { privacy: 'Public' },
      { privacy: 'Followers', userId: { $in: objectIds(viewer.following) } }
    ]
  };
  const kinds: Record<FeedKind, object> = {
    all: {},
    images: { $or: [{ imgId: { $nin: ['', null] } }, { gifUrl: { $nin: ['', null] } }] },
    videos: { videoId: { $nin: ['', null] } }
  };
  return { $and: [visible, kinds[kind]] };
}

class PostService {
  public async addPostToDB(userId: string, createdPost: IPostDocument): Promise<void> {
    const post: Promise<IPostDocument> = PostModel.create(createdPost);
    const user: UpdateQuery<IUserDocument> = UserModel.updateOne({ _id: userId }, { $inc: { postsCount: 1 } });
    await Promise.all([post, user]);
  }

  public async getPosts(query: IGetPostsQuery, skip = 0, limit = 0, sort: Record<string, 1 | -1>): Promise<IPostDocument[]> {
    let postQuery: object;
    if (query?.imgId && query?.gifUrl) {
      postQuery = { $or: [{ imgId: { $ne: '' } }, { gifUrl: { $ne: '' } }] };
    } else if (query?.videoId) {
      postQuery = { $or: [{ videoId: { $ne: '' } }] };
    } else {
      postQuery = query;
    }
    const posts: IPostDocument[] = await PostModel.aggregate([{ $match: postQuery }, { $sort: sort }, { $skip: skip }, { $limit: limit }]);
    return posts;
  }

  /** The feed page a viewer may see: the Mongo side of postCache.getFeedFromCache. */
  public async getFeed(viewer: IViewer, kind: FeedKind, skip: number, limit: number): Promise<IPostDocument[]> {
    return PostModel.aggregate([{ $match: feedQuery(viewer, kind) }, { $sort: { createdAt: -1 } }, { $skip: skip }, { $limit: limit }]);
  }

  /** The author's posts that use one of these images, with what decides who sees them. */
  public async getPostsUsingImages(userId: string, imgIds: string[]): Promise<{ imgId: string; userId: string; privacy: string }[]> {
    if (!imgIds.length || !isValidObjectId(userId)) {
      return [];
    }
    const posts = await PostModel.find({ userId, imgId: { $in: imgIds } }, { imgId: 1, userId: 1, privacy: 1 })
      .lean()
      .exec();
    return posts.map((post) => ({ imgId: `${post.imgId}`, userId: `${post.userId}`, privacy: `${post.privacy}` }));
  }

  /** How many posts of the feed the viewer may see. */
  public async countFeed(viewer: IViewer, kind: FeedKind): Promise<number> {
    return PostModel.countDocuments(feedQuery(viewer, kind)).exec();
  }

  // The id of the post's author, or null when there is no such post.
  public async getPostOwner(postId: string): Promise<string | null> {
    if (!isValidObjectId(postId)) {
      return null;
    }
    const post = await PostModel.findById(postId, { userId: 1 }).lean().exec();
    return post?.userId ? `${post.userId}` : null;
  }

  // Deletes the post with its comments and reactions, then its image or video if nothing else uses it.
  // Safe to retry: postsCount is decremented only when the post was still there.
  public async deletePost(postId: string, userId: string): Promise<void> {
    const deleted = await PostModel.findOneAndDelete({ _id: postId }).lean().exec();
    const decrementPostCount: Promise<unknown> = deleted
      ? UserModel.updateOne({ _id: userId }, { $inc: { postsCount: -1 } }).exec()
      : Promise.resolve();
    await Promise.all([decrementPostCount, CommentsModel.deleteMany({ postId }).exec(), ReactionModel.deleteMany({ postId }).exec()]);
    await mediaService.deleteIfUnused(deleted?.imgId);
    await mediaService.deleteIfUnused(deleted?.videoId);
  }

  public async editPost(postId: string, updatedPost: IPostDocument): Promise<void> {
    const updatePost: UpdateQuery<IPostDocument> = PostModel.updateOne({ _id: postId }, { $set: updatedPost });
    await Promise.all([updatePost]);
  }
}

export const postService: PostService = new PostService();
