import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { UserCache } from '@service/redis/user.cache';
import { IUserDocument } from '@user/interfaces/user.interface';
import { socketIOImageObject } from '@socket/image';
import { imageQueue } from '@service/queues/image.queue';
import { IFileImageDocument } from '@image/interfaces/image.interface';
import { imageService } from '@service/db/image.service';
import { Helpers } from '@global/helpers/helpers';
import { assertOwner } from '@global/helpers/ownership';
import { emitToAudience, userAudience } from '@global/helpers/visibility';

const userCache: UserCache = new UserCache();

export class Delete {
  public async image(req: Request, res: Response): Promise<void> {
    const { imageId } = Helpers.params(req);
    assertOwner(await imageService.getImageOwner(imageId), `${req.currentUser!.userId}`, 'Image');
    // To the users who may see the owner's images.
    emitToAudience(socketIOImageObject, await userAudience(`${req.currentUser!.userId}`), 'delete image', imageId);
    imageQueue.addImageJob('removeImageFromDB', {
      imageId
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Image deleted successfully' });
  }

  public async backgroundImage(req: Request, res: Response): Promise<void> {
    const image: IFileImageDocument = await imageService.getImageByBackgroundId(Helpers.params(req).bgImageId);
    assertOwner(image?.userId, `${req.currentUser!.userId}`, 'Image');
    emitToAudience(socketIOImageObject, await userAudience(`${req.currentUser!.userId}`), 'delete image', image?._id);
    const bgImageId: Promise<IUserDocument> = userCache.updateSingleUserItemInCache(
      `${req.currentUser!.userId}`,
      'bgImageId',
      ''
    ) as Promise<IUserDocument>;
    const bgImageVersion: Promise<IUserDocument> = userCache.updateSingleUserItemInCache(
      `${req.currentUser!.userId}`,
      'bgImageVersion',
      ''
    ) as Promise<IUserDocument>;
    (await Promise.all([bgImageId, bgImageVersion])) as [IUserDocument, IUserDocument];
    imageQueue.addImageJob('removeBackgroundImageFromDB', {
      key: `${req.currentUser!.userId}`,
      imageId: `${image._id}`
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Image deleted successfully' });
  }
}
