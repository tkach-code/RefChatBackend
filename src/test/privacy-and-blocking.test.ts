/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { Server, Socket } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import { testViewer } from '@root/mocks/visibility.mock';
import { chatMessage } from '@root/mocks/chat.mock';
import {
  assertCanSeePost,
  getViewer,
  hiddenUserIds,
  isBlockedBetween,
  onlineViewersInBlocks,
  postAudience,
  userAudience,
  withVisibleCounts
} from '@global/helpers/visibility';
import { NotFoundError } from '@global/helpers/error-handler';
import { Add as AddFollower } from '@follower/controllers/follower-user';
import { AddUser } from '@follower/controllers/block-user';
import { Add as AddComment } from '@comment/controllers/add-comment';
import { Get as GetComments } from '@comment/controllers/get-comments';
import { Add as AddReaction } from '@reaction/controllers/add-reactions';
import { Add as AddMessage } from '@chat/controllers/add-chat-message';
import { Get as GetMessages } from '@chat/controllers/get-chat-message';
import { Get as GetProfile } from '@user/controllers/get-profile';
import { Get as GetPosts } from '@post/controllers/get-posts';
import { postService } from '@service/db/post.service';
import { userService } from '@service/db/user.service';
import { followerService } from '@service/db/follower.service';
import { UserCache } from '@service/redis/user.cache';
import { Create } from '@post/controllers/create-post';
import { Update } from '@post/controllers/update-post';
import { FollowerCache } from '@service/redis/follower.cache';
import { CommentCache } from '@service/redis/comment.cache';
import { ReactionCache } from '@service/redis/reaction.cache';
import { MessageCache } from '@service/redis/message.cache';
import { PostCache } from '@service/redis/post.cache';
import { followerQueue } from '@service/queues/follower.queue';
import { commentQueue } from '@service/queues/comment.queue';
import { reactionQueue } from '@service/queues/reaction.queue';
import { chatQueue } from '@service/queues/chat.queue';
import { postQueue } from '@service/queues/post.queue';
import * as postServer from '@socket/post';
import * as followerServer from '@socket/follower';
import * as imageServer from '@socket/image';
import { Delete as DeleteImage } from '@image/controllers/delete-image';
import { imageService } from '@service/db/image.service';
import { IMessageData } from '@chat/interfaces/chat.interface';
import { ICommentDocument } from '@comment/interfaces/comment.interface';
import { IPostDocument } from '@post/interfaces/post.interface';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/db/block-user.service');
jest.mock('@service/redis/comment.cache');
jest.mock('@service/redis/reaction.cache');
jest.mock('@service/redis/message.cache');
jest.mock('@service/redis/post.cache');
jest.mock('@service/redis/user.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

new postServer.SocketIOPostHandler(new Server());
new followerServer.SocketIOFollowerHandler(new Server());
new imageServer.SocketIOImageHandler().listen(new Server());

const ME = `${authUserPayload.userId}`;
const OTHER = '6064861bc25eaa5a5d2f9bf4';
const POST_ID = '6027f77087c9d9ccb1555268';
const BLOCKED_ID = '6064861bc25eaa5a5d2f9bf5';

const request = (fields: { body?: unknown; params?: Record<string, string> }): Request =>
  ({ body: fields.body ?? {}, params: fields.params ?? {}, currentUser: authUserPayload }) as unknown as Request;
const response = (): Response => {
  const res = {} as Response;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};
const errorOf = async (call: Promise<unknown>): Promise<{ statusCode: number; message: string }> => {
  try {
    await call;
  } catch (error: any) {
    return { statusCode: error.statusCode, message: error.serializeErrors().message };
  }
  throw new Error('expected an error');
};

describe('privacy and blocking', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('following', () => {
    it('should answer 404 to a follow across a block', async () => {
      jest.mocked(isBlockedBetween).mockResolvedValueOnce(true);
      jest.spyOn(FollowerCache.prototype, 'saveFollowerToCache');
      expect(await errorOf(AddFollower.prototype.follower(request({ params: { followerId: OTHER } }), response()))).toEqual({
        statusCode: 404,
        message: 'User not found'
      });
      expect(FollowerCache.prototype.saveFollowerToCache).not.toHaveBeenCalled();
    });

    it('should end the follows both ways when blocking', async () => {
      jest.spyOn(FollowerCache.prototype, 'removeFollowInCache').mockResolvedValue(true);
      jest.spyOn(followerQueue, 'addFollowerJob');
      const res = response();
      await AddUser.prototype.block(request({ params: { followerId: OTHER } }), res);
      expect(FollowerCache.prototype.removeFollowInCache).toHaveBeenCalledWith(ME, OTHER);
      expect(FollowerCache.prototype.removeFollowInCache).toHaveBeenCalledWith(OTHER, ME);
      expect(followerQueue.addFollowerJob).toHaveBeenCalledWith('removeFollowerFromDB', { keyOne: OTHER, keyTwo: ME });
      expect(followerQueue.addFollowerJob).toHaveBeenCalledWith('removeFollowerFromDB', { keyOne: ME, keyTwo: OTHER });
      expect(res.json).toHaveBeenCalledWith({ message: 'User blocked' });
    });

    it.each([
      ['self', ME],
      ['an invalid id', 'nope']
    ])('should refuse to block %s', async (_name, followerId) => {
      expect(await errorOf(AddUser.prototype.block(request({ params: { followerId } }), response()))).toEqual({
        statusCode: 400,
        message: 'Invalid user'
      });
    });
  });

  describe('user list', () => {
    it('should leave out the viewer and the users in a block with them before paging', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(ME, { hidden: [BLOCKED_ID] }));
      jest.spyOn(UserCache.prototype, 'getUsersFromCache').mockResolvedValue([{ _id: OTHER, username: 'Other' } as any]);
      jest.spyOn(UserCache.prototype, 'getTotalUsersInCache').mockResolvedValue(1);
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFollowerData').mockResolvedValue([]);
      const res = response();

      await GetProfile.prototype.all(request({ params: { page: '2' } }), res);

      expect(UserCache.prototype.getUsersFromCache).toHaveBeenCalledWith(12, 12, [ME, BLOCKED_ID]);
      expect(UserCache.prototype.getTotalUsersInCache).toHaveBeenCalledWith([ME, BLOCKED_ID]);
      expect((res.json as jest.Mock).mock.calls[0][0]).toMatchObject({ totalUsers: 1, users: [{ _id: OTHER }] });
    });

    it('should do the same when Mongo answers', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(ME, { hidden: [BLOCKED_ID] }));
      jest.spyOn(UserCache.prototype, 'getUsersFromCache').mockResolvedValue([]);
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(userService, 'getAllUsers').mockResolvedValue([]);
      jest.spyOn(userService, 'getTotalUsersInDB').mockResolvedValue(0);
      jest.spyOn(followerService, 'getFollowerData').mockResolvedValue([]);

      await GetProfile.prototype.all(request({ params: { page: '1' } }), response());

      expect(userService.getAllUsers).toHaveBeenCalledWith([ME, BLOCKED_ID], 0, 12);
      expect(userService.getTotalUsersInDB).toHaveBeenCalledWith([ME, BLOCKED_ID]);
    });
  });

  describe('comments and reactions', () => {
    it('should answer 404 to a comment on a post the user may not see, and save nothing', async () => {
      jest.mocked(assertCanSeePost).mockRejectedValueOnce(new NotFoundError('Post not found'));
      jest.spyOn(CommentCache.prototype, 'savePostCommentToCache');
      const body = { postId: POST_ID, comment: 'hi', profilePicture: '' };
      expect(await errorOf(AddComment.prototype.comment(request({ body }), response()))).toEqual({
        statusCode: 404,
        message: 'Post not found'
      });
      expect(CommentCache.prototype.savePostCommentToCache).not.toHaveBeenCalled();
    });

    it('should notify the post author, not the client userTo', async () => {
      jest.mocked(assertCanSeePost).mockResolvedValueOnce({ userId: OTHER, privacy: 'Public' });
      jest.spyOn(commentQueue, 'addCommentJob');
      const body = { postId: POST_ID, comment: 'hi', profilePicture: '', userTo: '6064861bc25eaa5a5d2f9bff' };
      await AddComment.prototype.comment(request({ body }), response());
      expect(commentQueue.addCommentJob).toHaveBeenCalledWith('addCommentToDB', expect.objectContaining({ userTo: OTHER }));
    });

    it('should answer 404 to a reaction on a post the user may not see', async () => {
      jest.mocked(assertCanSeePost).mockRejectedValueOnce(new NotFoundError('Post not found'));
      jest.spyOn(ReactionCache.prototype, 'savePostReactionToCache');
      jest.spyOn(reactionQueue, 'addReactionJob');
      const body = { postId: POST_ID, type: 'like', profilePicture: '' };
      expect((await errorOf(AddReaction.prototype.reaction(request({ body }), response()))).statusCode).toEqual(404);
      expect(ReactionCache.prototype.savePostReactionToCache).not.toHaveBeenCalled();
      expect(reactionQueue.addReactionJob).not.toHaveBeenCalled();
    });

    it('should leave out comments by users in a block with the viewer', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(ME, { hidden: [OTHER], hiddenUsernames: ['Blocked'] }));
      const comments = [{ username: 'Ann' }, { username: 'Blocked' }] as ICommentDocument[];
      jest.spyOn(CommentCache.prototype, 'getCommentsFromCache').mockResolvedValue(comments);
      const res = response();
      await GetComments.prototype.comments(request({ params: { postId: POST_ID } }), res);
      expect(res.json).toHaveBeenCalledWith({ message: 'Post comments', comments: [{ username: 'Ann' }] });
    });
  });

  describe('chat', () => {
    it('should answer 403 to a message across a block, and save nothing', async () => {
      jest.mocked(hiddenUserIds).mockResolvedValueOnce(new Set([OTHER]));
      jest.spyOn(MessageCache.prototype, 'addChatMessageToCache');
      jest.spyOn(chatQueue, 'addChatJob');
      const body = { ...chatMessage, receiverId: OTHER };
      expect(await errorOf(AddMessage.prototype.message(request({ body }), response()))).toEqual({
        statusCode: 403,
        message: 'You cannot message this user'
      });
      expect(MessageCache.prototype.addChatMessageToCache).not.toHaveBeenCalled();
      expect(chatQueue.addChatJob).not.toHaveBeenCalled();
    });

    it('should answer 403 to reading the messages with a user across a block', async () => {
      jest.mocked(hiddenUserIds).mockResolvedValueOnce(new Set([OTHER]));
      expect((await errorOf(GetMessages.prototype.messages(request({ params: { receiverId: OTHER } }), response()))).statusCode).toEqual(
        403
      );
    });

    it('should leave conversations with users in a block out of the list', async () => {
      jest.mocked(hiddenUserIds).mockResolvedValueOnce(new Set([OTHER]));
      const list = [
        { conversationId: 'a', senderId: ME, receiverId: OTHER },
        { conversationId: 'b', senderId: '6064861bc25eaa5a5d2f9bf7', receiverId: ME }
      ] as unknown as IMessageData[];
      jest.spyOn(MessageCache.prototype, 'getUserConversationList').mockResolvedValue(list);
      const res = response();
      await GetMessages.prototype.conversationList(request({}), res);
      expect(res.json).toHaveBeenCalledWith({ message: 'User conversation list', list: [list[1]] });
    });
  });

  it('should answer 404 for the profile of a user across a block', async () => {
    jest.mocked(getViewer).mockResolvedValueOnce(testViewer(ME, { hidden: [OTHER] }));
    expect(await errorOf(GetProfile.prototype.profileByUserId(request({ params: { userId: OTHER } }), response()))).toEqual({
      statusCode: 404,
      message: 'User not found'
    });
  });

  describe('posts', () => {
    it('should create a Public post when no privacy is given', async () => {
      jest.spyOn(PostCache.prototype, 'savePostToCache');
      jest.spyOn(postQueue, 'addPostJob');
      await Create.prototype.post(request({ body: { post: 'hello' } }), response());
      expect(jest.mocked(PostCache.prototype.savePostToCache).mock.calls[0][0].createdPost.privacy).toEqual('Public');
    });

    it('should refuse an unknown privacy', async () => {
      const failure = await errorOf(Create.prototype.post(request({ body: { post: 'hello', privacy: 'Friends' } }), response()));
      expect(failure).toEqual({ statusCode: 400, message: 'Privacy must be one of Public, Followers, Private' });
    });

    it('should send a new post only to its audience', async () => {
      jest.mocked(postAudience).mockResolvedValueOnce({ only: [ME] });
      const emit = jest.fn();
      jest.spyOn(postServer.socketIOPostObject, 'to').mockReturnValue({ emit } as never);
      jest.spyOn(postServer.socketIOPostObject, 'emit');
      await Create.prototype.post(request({ body: { post: 'hello', privacy: 'Private' } }), response());
      expect(postServer.socketIOPostObject.to).toHaveBeenCalledWith([`user:${ME}`]);
      expect(emit).toHaveBeenCalledWith('add post', expect.objectContaining({ privacy: 'Private' }));
      expect(postServer.socketIOPostObject.emit).not.toHaveBeenCalled();
    });

    it('should keep the privacy when an update leaves it out, and tell users outside the audience to drop the post', async () => {
      jest.spyOn(PostCache.prototype, 'getPostOwnerFromCache').mockResolvedValue(ME);
      jest
        .spyOn(PostCache.prototype, 'updatePostInCache')
        .mockResolvedValue({ _id: POST_ID, userId: ME, privacy: 'Followers' } as unknown as IPostDocument);
      jest.mocked(postAudience).mockResolvedValueOnce({ only: [ME] });
      const toEmit = jest.fn();
      const exceptEmit = jest.fn();
      jest.spyOn(postServer.socketIOPostObject, 'to').mockReturnValue({ emit: toEmit } as never);
      jest.spyOn(postServer.socketIOPostObject, 'except').mockReturnValue({ emit: exceptEmit } as never);

      await Update.prototype.posts(request({ body: { post: 'edited' }, params: { postId: POST_ID } }), response());
      expect(jest.mocked(PostCache.prototype.updatePostInCache).mock.calls[0][1].privacy).toBeUndefined();
      expect(toEmit).toHaveBeenCalledWith('update post', expect.objectContaining({ privacy: 'Followers' }), 'posts');
      expect(postServer.socketIOPostObject.except).toHaveBeenCalledWith([`user:${ME}`]);
      expect(exceptEmit).toHaveBeenCalledWith('delete post', POST_ID);
    });
  });

  describe('comment and reaction counts', () => {
    const post = { _id: POST_ID, userId: OTHER, privacy: 'Public', commentsCount: 3 } as unknown as IPostDocument;
    const adjusted = { ...post, commentsCount: 1 } as IPostDocument;
    const hiding = testViewer(ME, { hidden: [BLOCKED_ID], hiddenUsernames: ['Blocked'] });

    it('should return feed posts with the counts the viewer may see', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(hiding);
      jest.spyOn(PostCache.prototype, 'getFeedStart').mockResolvedValue({ after: null, skip: 0, fromPage: 0 });
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue({ posts: [post], ends: [] });
      jest.spyOn(postService, 'countFeed').mockResolvedValue(1);
      jest.mocked(withVisibleCounts).mockResolvedValueOnce([adjusted]);
      const res = response();
      await GetPosts.prototype.posts(request({ params: { page: '1' } }), res);
      expect(withVisibleCounts).toHaveBeenCalledWith(hiding, [post]);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts', posts: [adjusted], totalPosts: 1 });
    });

    it('should return profile posts with the counts the viewer may see', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(hiding);
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue({ _id: OTHER, username: 'Other' } as any);
      jest.spyOn(PostCache.prototype, 'getUserPostsFromCache').mockResolvedValue([post]);
      jest.mocked(withVisibleCounts).mockResolvedValueOnce([adjusted]);
      const res = response();
      await GetProfile.prototype.profileAndPosts(request({ params: { userId: OTHER, username: 'Other', uId: '1' } }), res);
      expect(withVisibleCounts).toHaveBeenCalledWith(hiding, [post]);
      expect((res.json as jest.Mock).mock.calls[0][0].posts).toEqual([adjusted]);
    });

    it('should send an edited post with their own counts to viewers in a block, and as stored to everyone else', async () => {
      jest.spyOn(PostCache.prototype, 'getPostOwnerFromCache').mockResolvedValue(ME);
      jest.spyOn(PostCache.prototype, 'updatePostInCache').mockResolvedValue(post);
      jest.mocked(postAudience).mockResolvedValueOnce({ allExcept: [BLOCKED_ID] });
      jest.mocked(onlineViewersInBlocks).mockResolvedValueOnce([ME]);
      jest.mocked(getViewer).mockResolvedValueOnce(hiding);
      jest.mocked(withVisibleCounts).mockResolvedValueOnce([adjusted]);
      const toEmit = jest.fn();
      const exceptEmit = jest.fn();
      jest.spyOn(postServer.socketIOPostObject, 'to').mockReturnValue({ emit: toEmit } as never);
      jest.spyOn(postServer.socketIOPostObject, 'except').mockReturnValue({ emit: exceptEmit } as never);

      await Update.prototype.posts(request({ body: { post: 'edited' }, params: { postId: POST_ID } }), response());

      expect(onlineViewersInBlocks).toHaveBeenCalledWith({ allExcept: [BLOCKED_ID] });
      expect(postServer.socketIOPostObject.except).toHaveBeenCalledWith([`user:${BLOCKED_ID}`, `user:${ME}`]);
      expect(exceptEmit).toHaveBeenCalledWith('update post', post, 'posts');
      expect(withVisibleCounts).toHaveBeenCalledWith(hiding, [post]);
      expect(postServer.socketIOPostObject.to).toHaveBeenCalledWith(`user:${ME}`);
      expect(toEmit).toHaveBeenCalledWith('update post', adjusted, 'posts');
    });
  });

  describe('live reactions and comments relayed from clients', () => {
    // relay is private: it is what the 'reaction' and 'comment' socket listeners call.
    const relay = (data: unknown): Promise<void> =>
      (new postServer.SocketIOPostHandler(postServer.socketIOPostObject) as any).relay(
        { data: { user: authUserPayload } } as unknown as Socket,
        'update like',
        data
      );

    it('should drop a relay about a post the sender may not see', async () => {
      const { getPostAccess } = jest.requireMock('@global/helpers/visibility');
      getPostAccess.mockResolvedValueOnce({ userId: OTHER, privacy: 'Private' });
      jest.spyOn(postServer.socketIOPostObject, 'emit');
      jest.spyOn(postServer.socketIOPostObject, 'except');
      await relay({ postId: POST_ID });
      expect(postServer.socketIOPostObject.emit).not.toHaveBeenCalled();
      expect(postServer.socketIOPostObject.except).not.toHaveBeenCalled();
    });

    it('should pass a public relay to everyone except users in a block with the sender', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(ME, { hidden: [OTHER] }));
      const emit = jest.fn();
      jest.spyOn(postServer.socketIOPostObject, 'except').mockReturnValue({ emit } as never);
      await relay({ postId: POST_ID, type: 'like' });
      expect(postServer.socketIOPostObject.except).toHaveBeenCalledWith([`user:${OTHER}`]);
      expect(emit).toHaveBeenCalledWith('update like', { postId: POST_ID, type: 'like' });
    });
  });

  describe('user events', () => {
    afterEach(() => {
      jest.mocked(hiddenUserIds).mockImplementation(async () => new Set<string>());
    });

    it('should send add follower only to users who may see the followed user', async () => {
      jest.mocked(userAudience).mockResolvedValueOnce({ allExcept: [BLOCKED_ID] });
      jest.spyOn(FollowerCache.prototype, 'isInListInCache').mockResolvedValue(false);
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue({ _id: OTHER, username: 'Other' } as any);
      const emit = jest.fn();
      jest.spyOn(followerServer.socketIOFollowerObject, 'except').mockReturnValue({ emit } as never);
      await AddFollower.prototype.follower(request({ params: { followerId: OTHER } }), response());
      expect(userAudience).toHaveBeenCalledWith(OTHER);
      expect(followerServer.socketIOFollowerObject.except).toHaveBeenCalledWith([`user:${BLOCKED_ID}`]);
      expect(emit).toHaveBeenCalledWith('add follower', expect.objectContaining({ username: 'Other' }));
    });

    it('should send delete image only to users who may see the owner', async () => {
      jest.mocked(userAudience).mockResolvedValueOnce({ allExcept: [BLOCKED_ID] });
      jest.spyOn(imageService, 'getImageOwner').mockResolvedValue(ME);
      const emit = jest.fn();
      jest.spyOn(imageServer.socketIOImageObject, 'except').mockReturnValue({ emit } as never);
      await DeleteImage.prototype.image(request({ params: { imageId: POST_ID } }), response());
      expect(userAudience).toHaveBeenCalledWith(ME);
      expect(emit).toHaveBeenCalledWith('delete image', POST_ID);
    });

    // relay is private: it is what the 'unfollow user' socket listener calls.
    const unfollowRelay = (data: unknown): Promise<void> =>
      (new followerServer.SocketIOFollowerHandler(followerServer.socketIOFollowerObject) as any).relay(
        { data: { user: authUserPayload } } as unknown as Socket,
        data
      );

    it('should relay an unfollow, with only the user id, to users hidden from neither user', async () => {
      jest.mocked(hiddenUserIds).mockImplementation(async (id: string) => new Set(id === ME ? [BLOCKED_ID] : [POST_ID]));
      const emit = jest.fn();
      jest.spyOn(followerServer.socketIOFollowerObject, 'except').mockReturnValue({ emit } as never);
      await unfollowRelay({ userId: OTHER, extra: 'dropped' });
      expect(followerServer.socketIOFollowerObject.except).toHaveBeenCalledWith([`user:${BLOCKED_ID}`, `user:${POST_ID}`]);
      expect(emit).toHaveBeenCalledWith('remove follower', { userId: OTHER });
    });

    it('should drop an unfollow relay that is invalid or about a user across a block', async () => {
      jest.mocked(hiddenUserIds).mockImplementation(async () => new Set([OTHER]));
      jest.spyOn(followerServer.socketIOFollowerObject, 'emit');
      jest.spyOn(followerServer.socketIOFollowerObject, 'except');
      await unfollowRelay({ userId: 'not-an-id' });
      await unfollowRelay({ userId: OTHER });
      expect(followerServer.socketIOFollowerObject.emit).not.toHaveBeenCalled();
      expect(followerServer.socketIOFollowerObject.except).not.toHaveBeenCalled();
    });
  });
});
