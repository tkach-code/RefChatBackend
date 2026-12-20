import { Request, Response } from 'express';
import { UserCache } from '@service/redis/user.cache';
import { IUserDocument } from '@user/interfaces/user.interface';
import { userService } from '@service/db/user.service';
import HTTP_STATUS from 'http-status-codes';
import { ownUser } from '@global/helpers/user-view';

const userCache: UserCache = new UserCache();

export class CurrentUser {
  public async read(req: Request, res: Response): Promise<void> {
    let isUser = false;
    let token = null;
    let user: Partial<IUserDocument> | null = null;
    const cachedUser: IUserDocument = (await userCache.getUserFromCache(`${req.currentUser!.userId}`)) as IUserDocument;
    const existingUser: IUserDocument = cachedUser ? cachedUser : await userService.getUserById(`${req.currentUser!.userId}`);
    if (existingUser && Object.keys(existingUser).length) {
      isUser = true;
      token = req.session?.jwt;
      user = ownUser(existingUser);
    }
    res.status(HTTP_STATUS.OK).json({ token, isUser, user });
  }
}
