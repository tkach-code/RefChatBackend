import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { Helpers } from '@global/helpers/helpers';
import { userService } from '@service/db/user.service';
import { ISearchUser } from '@user/interfaces/user.interface';
import { canSeeUser, getViewer, IViewer } from '@global/helpers/visibility';

export class Search {
  public async user(req: Request, res: Response): Promise<void> {
    const regex = new RegExp(Helpers.escapeRegex(Helpers.params(req).query), 'i');
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    const users: ISearchUser[] = (await userService.searchUsers(regex)).filter((user) => canSeeUser(viewer, `${user._id}`));
    res.status(HTTP_STATUS.OK).json({ message: 'Search results', search: users });
  }
}
