import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { FollowerCache } from '@service/redis/follower.cache';
import { PostCache } from '@service/redis/post.cache';
import { UserCache } from '@service/redis/user.cache';
import { IAllUsers, IUserDocument } from '@user/interfaces/user.interface';
import { userService } from '@service/db/user.service';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import { followerService } from '@service/db/follower.service';
import mongoose from 'mongoose';
import { Helpers } from '@global/helpers/helpers';
import { IPostDocument } from '@post/interfaces/post.interface';
import { postService } from '@service/db/post.service';
import { assertCanSeeUser, canSeePost, canSeeUser, getViewer, IViewer, withVisibleCounts } from '@global/helpers/visibility';
import { ownUser, publicUser, userViewFor } from '@global/helpers/user-view';

const PAGE_SIZE = 12;

interface IUserAll {
  start: number;
  end: number;
  limit: number;
  skip: number;
  userId: string;
}

const postCache: PostCache = new PostCache();
const userCache: UserCache = new UserCache();
const followerCache: FollowerCache = new FollowerCache();

export class Get {
  public async all(req: Request, res: Response): Promise<void> {
    const { skip, limit, start, end } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);
    const allUsers = await Get.prototype.allUsers({
      start,
      end,
      limit,
      skip,
      userId: `${req.currentUser!.userId}`
    });
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    // Users in a block with the viewer are left out, so a page can hold a few fewer than PAGE_SIZE.
    const users = allUsers.users.filter((user: IUserDocument) => canSeeUser(viewer, `${user._id}`)).map(publicUser);
    const followers: IFollowerData[] = (await Get.prototype.followers(`${req.currentUser!.userId}`)).filter((follower) =>
      canSeeUser(viewer, `${follower._id}`)
    );
    res.status(HTTP_STATUS.OK).json({ message: 'Get users', users, totalUsers: allUsers.totalUsers, followers });
  }

  public async profile(req: Request, res: Response): Promise<void> {
    const cachedUser: IUserDocument = (await userCache.getUserFromCache(`${req.currentUser!.userId}`)) as IUserDocument;
    const existingUser: IUserDocument = cachedUser ? cachedUser : await userService.getUserById(`${req.currentUser!.userId}`);
    res.status(HTTP_STATUS.OK).json({ message: 'Get user profile', user: ownUser(existingUser) });
  }

  public async profileByUserId(req: Request, res: Response): Promise<void> {
    const { userId } = Helpers.params(req);
    assertCanSeeUser(await getViewer(`${req.currentUser!.userId}`), userId);
    const cachedUser: IUserDocument = (await userCache.getUserFromCache(userId)) as IUserDocument;
    const existingUser: IUserDocument = cachedUser ? cachedUser : await userService.getUserById(userId);
    res.status(HTTP_STATUS.OK).json({ message: 'Get user profile by id', user: userViewFor(req.currentUser!.userId, existingUser) });
  }

  public async profileAndPosts(req: Request, res: Response): Promise<void> {
    const { userId, username, uId } = Helpers.params(req);
    const userName: string = Helpers.firstLetterUppercase(username);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    assertCanSeeUser(viewer, userId);
    const cachedUser: IUserDocument = (await userCache.getUserFromCache(userId)) as IUserDocument;
    const cachedUserPosts: IPostDocument[] = await postCache.getUserPostsFromCache(parseInt(uId, 10));

    const existingUser: IUserDocument = cachedUser ? cachedUser : await userService.getUserById(userId);
    const userPosts: IPostDocument[] = cachedUserPosts.length
      ? cachedUserPosts
      : await postService.getPosts({ username: userName }, 0, 100, { createdAt: -1 });

    // Checked per post: the posts come from uId and username, which need not match userId.
    const posts: IPostDocument[] = await withVisibleCounts(
      viewer,
      userPosts.filter((post) => canSeePost(viewer, { userId: `${post.userId}`, privacy: `${post.privacy}` }))
    );
    res
      .status(HTTP_STATUS.OK)
      .json({ message: 'Get user profile and posts', user: userViewFor(req.currentUser!.userId, existingUser), posts });
  }

  public async randomUserSuggestions(req: Request, res: Response): Promise<void> {
    let randomUsers: IUserDocument[];
    const cachedUsers: IUserDocument[] = await userCache.getRandomUsersFromCache(`${req.currentUser!.userId}`, req.currentUser!.username);
    if (cachedUsers.length) {
      randomUsers = [...cachedUsers];
    } else {
      const users: IUserDocument[] = await userService.getRandomUsers(req.currentUser!.userId);
      randomUsers = [...users];
    }
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    const users = randomUsers.filter((user) => canSeeUser(viewer, `${user._id}`)).map(publicUser);
    res.status(HTTP_STATUS.OK).json({ message: 'User suggestions', users });
  }

  private async allUsers({ start, end, limit, skip, userId }: IUserAll): Promise<IAllUsers> {
    let users;
    let type: string;
    const cachedUsers: IUserDocument[] = (await userCache.getUsersFromCache(start, end, userId)) as IUserDocument[];
    if (cachedUsers.length) {
      type = 'redis';
      users = cachedUsers;
    } else {
      type = 'mongodb';
      users = await userService.getAllUsers(userId, skip, limit);
    }
    const totalUsers: number = await Get.prototype.usersCount(type);
    return { users, totalUsers };
  }

  private async usersCount(type: string): Promise<number> {
    const totalUsers: number = type === 'redis' ? await userCache.getTotalUsersInCache() : await userService.getTotalUsersInDB();
    return totalUsers;
  }

  private async followers(userId: string): Promise<IFollowerData[]> {
    const cachedFollowers: IFollowerData[] = await followerCache.getFollowersFromCache(`followers:${userId}`);
    const result = cachedFollowers.length ? cachedFollowers : await followerService.getFollowerData(new mongoose.Types.ObjectId(userId));
    return result;
  }
}
