/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import { existingUser, existingUserTwo } from '@root/mocks/user.mock';
import { newPost } from '@root/mocks/post.mock';
import { ownUser, PUBLIC_USER_FIELDS, publicUser } from '@global/helpers/user-view';
import { Get as GetProfile } from '@user/controllers/get-profile';
import { Add as AddFollower } from '@follower/controllers/follower-user';
import { Add as AddImage } from '@image/controllers/add-image';
import { CurrentUser } from '@auth/controllers/current-user';
import { Create } from '@post/controllers/create-post';
import { UserCache } from '@service/redis/user.cache';
import { FollowerCache } from '@service/redis/follower.cache';
import { PostCache } from '@service/redis/post.cache';
import { userService } from '@service/db/user.service';
import { followerService } from '@service/db/follower.service';
import { postService } from '@service/db/post.service';
import { AuthModel } from '@auth/models/auth.schema';
import { FollowerModel } from '@follower/models/follower.schema';
import * as followerServer from '@socket/follower';
import * as imageServer from '@socket/image';
import * as postServer from '@socket/post';
import * as mediaUpload from '@global/helpers/media-upload';
import { IUserDocument } from '@user/interfaces/user.interface';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/user.cache');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/redis/post.cache');
jest.mock('@global/helpers/media-upload');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

new followerServer.SocketIOFollowerHandler(new Server());
new imageServer.SocketIOImageHandler().listen(new Server());
new postServer.SocketIOPostHandler(new Server());

const ME = `${authUserPayload.userId}`;
const OTHER = `${existingUserTwo._id}`;
// Fields no other user may see.
const PRIVATE = ['email', 'blocked', 'blockedBy', 'notifications', 'authId', 'password'];

const request = (fields: { body?: unknown; params?: Record<string, string> }): Request =>
  ({ body: fields.body ?? {}, params: fields.params ?? {}, currentUser: authUserPayload, session: {} }) as unknown as Request;
const response = (): Response => {
  const res = {} as Response;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};
const body = (res: Response): any => (res.json as jest.Mock).mock.calls[0][0];
const expectPublic = (user: Record<string, unknown>): void => {
  for (const field of PRIVATE) {
    expect(user).not.toHaveProperty(field);
  }
};

describe('what users see of each other', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('views', () => {
    it('should keep only the display fields in the public view', () => {
      const user = { ...existingUser, authId: 'a1', password: 'secret' } as unknown as IUserDocument;
      const view = publicUser(user);
      expectPublic(view as Record<string, unknown>);
      expect(Object.keys(view).sort()).toEqual(PUBLIC_USER_FIELDS.filter((field) => field in user).sort());
      expect(view).toMatchObject({ _id: existingUser._id, username: existingUser.username, profilePicture: existingUser.profilePicture });
    });

    it('should leave only blockedBy and the password out of the own view', () => {
      const user = { ...existingUser, blockedBy: [OTHER], password: 'secret' } as unknown as IUserDocument;
      const view = ownUser(user);
      expect(view).not.toHaveProperty('blockedBy');
      expect(view).not.toHaveProperty('password');
      expect(view).toMatchObject({ email: existingUser.email, blocked: existingUser.blocked, notifications: existingUser.notifications });
    });
  });

  describe('profiles', () => {
    it('should show the profile of another user without private fields', async () => {
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUserTwo as unknown as IUserDocument);
      const res = response();
      await GetProfile.prototype.profileByUserId(request({ params: { userId: OTHER } }), res);
      expectPublic(body(res).user);
      expect(body(res).user.username).toBe(existingUserTwo.username);
    });

    it('should show the own profile with the email but without blockedBy', async () => {
      jest
        .spyOn(UserCache.prototype, 'getUserFromCache')
        .mockResolvedValue({ ...existingUser, blockedBy: [OTHER] } as unknown as IUserDocument);
      const res = response();
      await GetProfile.prototype.profileByUserId(request({ params: { userId: ME } }), res);
      expect(body(res).user.email).toBe(existingUser.email);
      expect(body(res).user).not.toHaveProperty('blockedBy');
    });

    it('should show the profile page of another user without private fields', async () => {
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUserTwo as unknown as IUserDocument);
      jest.spyOn(PostCache.prototype, 'getUserPostsFromCache').mockResolvedValue([]);
      jest.spyOn(postService, 'getPosts').mockResolvedValue([]);
      const res = response();
      await GetProfile.prototype.profileAndPosts(
        request({ params: { userId: OTHER, username: `${existingUserTwo.username}`, uId: `${existingUserTwo.uId}` } }),
        res
      );
      expectPublic(body(res).user);
    });

    it('should list users and suggestions without private fields', async () => {
      jest.spyOn(UserCache.prototype, 'getUsersFromCache').mockResolvedValue([existingUserTwo as unknown as IUserDocument]);
      jest.spyOn(UserCache.prototype, 'getTotalUsersInCache').mockResolvedValue(1);
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFollowerData').mockResolvedValue([]);
      jest.spyOn(UserCache.prototype, 'getRandomUsersFromCache').mockResolvedValue([existingUserTwo as unknown as IUserDocument]);

      const all = response();
      await GetProfile.prototype.all(request({ params: { page: '1' } }), all);
      expect(body(all).users).toHaveLength(1);
      expectPublic(body(all).users[0]);

      const suggestions = response();
      await GetProfile.prototype.randomUserSuggestions(request({}), suggestions);
      expect(body(suggestions).users).toHaveLength(1);
      expectPublic(body(suggestions).users[0]);
    });

    it('should not return blockedBy from the current user endpoint', async () => {
      jest
        .spyOn(UserCache.prototype, 'getUserFromCache')
        .mockResolvedValue({ ...existingUser, blockedBy: [OTHER] } as unknown as IUserDocument);
      const res = response();
      await CurrentUser.prototype.read(request({}), res);
      expect(body(res).user.email).toBe(existingUser.email);
      expect(body(res).user).not.toHaveProperty('blockedBy');
    });
  });

  describe('search and follow lists', () => {
    it('should not project the email in search results', async () => {
      const aggregate = jest.spyOn(AuthModel, 'aggregate').mockResolvedValue([] as any);
      await userService.searchUsers(/manny/i);
      const project = (aggregate.mock.calls[0][0] as any[]).find((stage) => stage.$project).$project;
      expect(project).not.toHaveProperty('email');
    });

    it('should reduce the Mongo follow lists to public profiles', async () => {
      const row = {
        _id: OTHER,
        username: existingUserTwo.username,
        uId: existingUserTwo.uId,
        avatarColor: existingUserTwo.avatarColor,
        userProfile: { ...existingUserTwo, authId: 'a1' }
      };
      jest.spyOn(FollowerModel, 'aggregate').mockResolvedValue([row] as any);
      for (const list of [await followerService.getFollowerData(OTHER as any), await followerService.getFolloweeData(OTHER as any)]) {
        expectPublic(list[0].userProfile as Record<string, unknown>);
        expect(list[0].userProfile).toMatchObject({ username: existingUserTwo.username, uId: existingUserTwo.uId });
      }
    });

    it('should send add follower with a public profile', async () => {
      jest.spyOn(FollowerCache.prototype, 'isInListInCache').mockResolvedValue(false);
      jest
        .spyOn(UserCache.prototype, 'getUserFromCache')
        .mockImplementation(async (id: string) => (id === OTHER ? existingUserTwo : existingUser) as unknown as IUserDocument);
      const emit = jest.spyOn(followerServer.socketIOFollowerObject, 'emit');
      await AddFollower.prototype.follower(request({ params: { followerId: OTHER } }), response());
      const [, data] = emit.mock.calls.find(([event]) => event === 'add follower')!;
      expectPublic((data as any).userProfile);
    });
  });

  describe('events and posts', () => {
    it('should send update user publicly to others and in full only to the user', async () => {
      jest.spyOn(mediaUpload, 'uploadImage').mockResolvedValue({ version: '1', publicId: 'p1', url: 'https://media.test/t/p1' } as any);
      jest.spyOn(UserCache.prototype, 'updateSingleUserItemInCache').mockResolvedValue({ ...existingUser } as unknown as IUserDocument);
      const toEmit = jest.fn();
      const exceptEmit = jest.fn();
      jest.spyOn(imageServer.socketIOImageObject, 'to').mockReturnValue({ emit: toEmit } as any);
      jest.spyOn(imageServer.socketIOImageObject, 'except').mockReturnValue({ emit: exceptEmit } as any);

      await AddImage.prototype.profileImage(request({ body: { image: 'data:image/png;base64,AA==' } }), response());
      expect(imageServer.socketIOImageObject.except).toHaveBeenCalledWith([`user:${ME}`]);
      expect(exceptEmit).toHaveBeenCalledWith('update user', publicUser(existingUser));
      expect(imageServer.socketIOImageObject.to).toHaveBeenCalledWith(`user:${ME}`);
      expect(toEmit).toHaveBeenCalledWith('update user', ownUser(existingUser));
    });

    it('should not store the email of the author on a new post', async () => {
      const save = jest.spyOn(PostCache.prototype, 'savePostToCache');
      await Create.prototype.post(request({ body: newPost }), response());
      expect(save.mock.calls[0][0].createdPost).not.toHaveProperty('email');
    });
  });
});
