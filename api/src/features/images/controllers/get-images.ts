import { IFileImageDocument } from '@image/interfaces/image.interface';
import { imageService } from '@service/db/image.service';
import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { Helpers } from '@global/helpers/helpers';
import { postService } from '@service/db/post.service';
import { assertCanSeeUser, canSeePost, getPostsAccess, getViewer, IViewer } from '@global/helpers/visibility';

export class Get {
  public async images(req: Request, res: Response): Promise<void> {
    const { userId } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    assertCanSeeUser(viewer, userId);
    const images: IFileImageDocument[] = await imageService.getImages(userId);
    res.status(HTTP_STATUS.OK).json({ message: 'User images', images: await Get.prototype.visibleImages(viewer, userId, images) });
  }

  // Post images are in the gallery too. One saved with its postId is shown only to who may see that
  // post: the cache knows the post before its Mongo job has run, and a post found nowhere (deleted)
  // hides it. Other images (profile, background, post images saved before postId) are shown unless
  // a post that uses them, found in Mongo, may not be seen.
  private async visibleImages(viewer: IViewer, userId: string, images: IFileImageDocument[]): Promise<IFileImageDocument[]> {
    if (userId === viewer.userId) {
      return images;
    }
    const withPost = images.filter((image) => !!image.postId);
    const others = images.filter((image) => !image.postId);
    const [access, posts] = await Promise.all([
      getPostsAccess(withPost.map((image) => `${image.postId}`)),
      postService.getPostsUsingImages(
        userId,
        others.map((image) => image.imgId).filter((imgId) => !!imgId)
      )
    ]);
    return images.filter((image) => {
      if (image.postId) {
        const post = access.get(`${image.postId}`);
        return !!post && canSeePost(viewer, post);
      }
      const usedBy = posts.filter((post) => post.imgId === image.imgId);
      return !usedBy.length || usedBy.some((post) => canSeePost(viewer, post));
    });
  }
}
