import { IFileImageDocument } from '@image/interfaces/image.interface';
import { imageService } from '@service/db/image.service';
import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { Helpers } from '@global/helpers/helpers';
import { postService } from '@service/db/post.service';
import { assertCanSeeUser, canSeePost, getViewer, IViewer } from '@global/helpers/visibility';

export class Get {
  public async images(req: Request, res: Response): Promise<void> {
    const { userId } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    assertCanSeeUser(viewer, userId);
    const images: IFileImageDocument[] = await imageService.getImages(userId);
    res.status(HTTP_STATUS.OK).json({ message: 'User images', images: await Get.prototype.visibleImages(viewer, userId, images) });
  }

  // Post images are in the gallery too: show one only if no post uses it (profile and background
  // images) or the viewer may see one of the posts that do.
  private async visibleImages(viewer: IViewer, userId: string, images: IFileImageDocument[]): Promise<IFileImageDocument[]> {
    if (userId === viewer.userId) {
      return images;
    }
    const posts = await postService.getPostsUsingImages(
      userId,
      images.map((image) => image.imgId).filter((imgId) => !!imgId)
    );
    return images.filter((image) => {
      const usedBy = posts.filter((post) => post.imgId === image.imgId);
      return !usedBy.length || usedBy.some((post) => canSeePost(viewer, post));
    });
  }
}
