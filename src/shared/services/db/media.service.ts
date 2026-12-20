import Logger from 'bunyan';
import { config } from '@root/config';
import { PostModel } from '@post/models/post.schema';
import { ImageModel } from '@image/models/image.schema';
import { UserModel } from '@user/models/user.schema';
import { Helpers } from '@global/helpers/helpers';
import { deleteMedia, isDeletableMediaPath } from '@global/helpers/media-upload';

const log: Logger = config.createLogger('mediaService');

class MediaService {
  // A post image is also saved as a gallery Image, and a profile picture stays on the user, so a file is
  // deleted from Openinary only when no post, image or user still points to it. Call after the DB delete.
  public async deleteIfUnused(path: string | undefined | null): Promise<void> {
    if (!isDeletableMediaPath(path)) {
      return;
    }
    const pathAtEnd = { $regex: `${Helpers.escapeRegex(path)}$` };
    const [post, image, user] = await Promise.all([
      PostModel.exists({ $or: [{ imgId: path }, { videoId: path }] }).exec(),
      ImageModel.exists({ $or: [{ imgId: path }, { bgImageId: path }] }).exec(),
      UserModel.exists({ $or: [{ bgImageId: path }, { profilePicture: pathAtEnd }] }).exec()
    ]);
    if (post || image || user) {
      log.info({ path }, 'Media file still in use, not deleting it');
      return;
    }
    await deleteMedia(path);
  }
}

export const mediaService: MediaService = new MediaService();
