import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { UserCache } from '@service/redis/user.cache';
import { joiValidation } from '@global/decorators/joi-validation.decorators';
import { addImageSchema } from '@image/schemes/images';
import { IMediaUploadResult, uploadImage } from '@global/helpers/media-upload';
import { mediaVersion, publicIdFromUrl } from '@global/helpers/media-url';
import { BadRequestError } from '@global/helpers/error-handler';
import { IUserDocument } from '@user/interfaces/user.interface';
import { socketIOImageObject } from '@socket/image';
import { emitToAudience, userAudience } from '@global/helpers/visibility';
import { ownUser, publicUser } from '@global/helpers/user-view';
import { userRoom } from '@socket/auth';
import { imageQueue } from '@service/queues/image.queue';
import { IBgUploadResponse } from '@image/interfaces/image.interface';
import { Helpers } from '@global/helpers/helpers';

const userCache: UserCache = new UserCache();

/**
 * Sends `update user` with the user as they see themself to their own sockets, and with the public view
 * to everyone else except users in a block with them, who may not see the profile.
 */
async function emitUserUpdate(userId: string, user: IUserDocument, payload: (user: Partial<IUserDocument>) => unknown): Promise<void> {
  if (!user) {
    return;
  }
  const audience = await userAudience(userId);
  const others = 'allExcept' in audience ? { allExcept: [...audience.allExcept, userId] } : audience;
  emitToAudience(socketIOImageObject, others, 'update user', payload(publicUser(user)));
  socketIOImageObject.to(userRoom(userId)).emit('update user', payload(ownUser(user)));
}

export class Add {
  @joiValidation(addImageSchema)
  public async profileImage(req: Request, res: Response): Promise<void> {
    const result: IMediaUploadResult = await uploadImage(req.body.image, 'profile');
    const url = result.url;
    const cachedUser: IUserDocument = (await userCache.updateSingleUserItemInCache(
      `${req.currentUser!.userId}`,
      'profilePicture',
      url
    )) as IUserDocument;
    await emitUserUpdate(`${req.currentUser!.userId}`, cachedUser, (user) => user);
    imageQueue.addImageJob('addUserProfileImageToDB', {
      key: `${req.currentUser!.userId}`,
      value: url,
      imgId: result.publicId,
      imgVersion: result.version
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Image added successfully' });
  }

  @joiValidation(addImageSchema)
  public async backgroundImage(req: Request, res: Response): Promise<void> {
    const { version, publicId }: IBgUploadResponse = await Add.prototype.backgroundUpload(req.body.image);
    const bgImageId: Promise<IUserDocument> = userCache.updateSingleUserItemInCache(
      `${req.currentUser!.userId}`,
      'bgImageId',
      publicId
    ) as Promise<IUserDocument>;
    const bgImageVersion: Promise<IUserDocument> = userCache.updateSingleUserItemInCache(
      `${req.currentUser!.userId}`,
      'bgImageVersion',
      version
    ) as Promise<IUserDocument>;
    const response: [IUserDocument, IUserDocument] = (await Promise.all([bgImageId, bgImageVersion])) as [IUserDocument, IUserDocument];
    await emitUserUpdate(`${req.currentUser!.userId}`, response[0], (user) => ({
      bgImageId: publicId,
      bgImageVersion: version,
      userId: user
    }));
    imageQueue.addImageJob('updateBGImageInDB', {
      key: `${req.currentUser!.userId}`,
      imgId: publicId,
      imgVersion: version.toString()
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Image added successfully' });
  }

  private async backgroundUpload(image: string): Promise<IBgUploadResponse> {
    if (Helpers.isDataURL(image)) {
      const { version, publicId }: IMediaUploadResult = await uploadImage(image, 'background');
      return { version, publicId };
    }
    // An image the user already uploaded, picked by its URL.
    const publicId: string | undefined = publicIdFromUrl(image);
    if (!publicId) {
      throw new BadRequestError('Invalid image URL');
    }
    return { version: mediaVersion(), publicId };
  }
}
